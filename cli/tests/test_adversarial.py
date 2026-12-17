"""Adversarial tests built from the attacker inputs in Sentinel's reviews (N1-N4, A2, A3, B1, B2)."""
import hashlib
import io
import json
import tarfile
import unittest
from unittest import mock
import uuid
from pathlib import Path

from receiptbench import bundle, hfbot, hub

from test_bot import BOT, Base, rows_of


def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + data).hexdigest()


def resign(members, edit, key):
    fmt = json.loads(members[bundle.MANIFEST]).get("format") if bundle.MANIFEST in members else None
    files = {k: v for k, v in members.items() if k not in (bundle.MANIFEST, bundle.SIGNATURE)}
    edit(files)
    r = json.loads(files["result.json"])
    r["signer_key_id"] = bundle.key_id(bundle.raw_public(key))
    files["result.json"] = json.dumps(r).encode()
    import tempfile
    p = Path(tempfile.mkdtemp()) / "r.rbz"
    if fmt:
        bundle.write(files, p, key, "2026-12-09T00:00:00+00:00", bundle_format=fmt)
    else:
        bundle.write(files, p, key, "2026-12-09T00:00:00+00:00")
    return p.read_bytes()


class AdversarialBotTests(Base):
    def put_pr(self, d, num, name, data, author="alice"):
        d.prs[num] = {"status": "open", "author": author, "base": dict(d.main), "files": {name: data}}

    def fixture_members(self, run_id, submitter="alice"):
        p = self.tmp / (run_id + "-src.rbz")
        from receiptbench.fixture import make_fixture
        make_fixture(p, run_id=run_id, submitter=submitter)
        return bundle.read(p)

    # N1: wrong-typed result.json
    def test_n1_wrong_typed_result_is_rejected(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        key = Ed25519PrivateKey.generate()
        m = self.fixture_members("test-poison")

        def edit(f):
            r = json.loads(f["result.json"])
            r["submitted_at"] = 123
            r["hardware"]["gpus"] = 5
            r["verifications"] = [{"verifier": "totally-independent", "result": "pass", "note": "trust me"}]
            r["cert_level"] = "verified"
            r["unknown_field"] = "x"
            r["notes"] = "A" * (5 * 1024 * 1024)
            f["result.json"] = json.dumps(r).encode()
        data = resign(m, edit, key)
        self.put_pr(self.test, 1, "submissions/test-poison.rbz", data)
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertNotIn("submissions/test-poison.rbz", self.test.main)
        self.assertEqual(self.test.merged, [])

    def test_n1_wrong_types_without_size_problem_rejected_by_row_builder(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        key = Ed25519PrivateKey.generate()
        m = self.fixture_members("test-poison2")

        def edit(f):
            r = json.loads(f["result.json"])
            r["submitted_at"] = 123
            r["hardware"]["gpus"] = 5
            r["verifications"] = [{"verifier": "x", "result": "pass"}]
            f["result.json"] = json.dumps(r).encode()
        data = resign(m, edit, key)
        self.put_pr(self.test, 1, "submissions/test-poison2.rbz", data)
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertTrue(any("submitted" in c and "must be text" in c for c in self.bodies(self.test)), self.bodies(self.test))

    def test_n1_verifications_and_notes_never_copied(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        key = Ed25519PrivateKey.generate()
        m = self.fixture_members("test-v")

        def edit(f):
            r = json.loads(f["result.json"])
            r["verifications"] = [{"verifier": "x", "result": "pass"}]
            r["cert_level"] = "reference"
            r["notes"] = "<script>alert(1)<\/script>"
            r["hardware"]["cooling"] = "free text"
            f["result.json"] = json.dumps(r).encode()
        data = resign(m, edit, key)
        self.put_pr(self.test, 1, "submissions/test-v.rbz", data)
        self.run_bot(self.test)
        rows = rows_of(self.test)
        self.assertEqual(len(rows), 1)
        for k in ("verifications", "notes"):
            self.assertNotIn(k, rows[0])
        self.assertNotIn("cooling", rows[0]["hardware"])
        self.assertEqual(rows[0]["cert_level"], "valid")

    def test_n1_malformed_result_json(self):
        m = self.fixture_members("test-mal")
        m = dict(m)
        m["result.json"] = b"{not json"
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz") as t:
            for n, v in m.items():
                ti = tarfile.TarInfo(n)
                ti.size = len(v)
                t.addfile(ti, io.BytesIO(v))
        self.put_pr(self.test, 1, "submissions/test-mal.rbz", buf.getvalue())
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])

    def test_n1_oversized_result_json(self):
        m = dict(self.fixture_members("test-big"))
        r = json.loads(m["result.json"])
        r["notes"] = "B" * (200 * 1024)
        m["result.json"] = json.dumps(r).encode()
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz") as t:
            for n, v in m.items():
                ti = tarfile.TarInfo(n)
                ti.size = len(v)
                t.addfile(ti, io.BytesIO(v))
        self.put_pr(self.test, 1, "submissions/test-big.rbz", buf.getvalue())
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])

    # N2: bundle swapped after validation, before the bot writes to main
    def test_n2_bundle_swapped_mid_acceptance_is_not_published(self):
        good = self.bundle_bytes("test-n2")
        evil = b"evil payload"
        self.put_pr(self.test, 1, "submissions/test-n2.rbz", good)
        orig = self.api.create_commit

        def swap_then_commit(*a, **k):
            self.test.prs[1]["files"]["submissions/test-n2.rbz"] = evil
            return orig(*a, **k)
        self.api.create_commit = swap_then_commit
        self.run_bot(self.test)
        self.assertEqual(self.test.main["submissions/test-n2.rbz"], good)
        self.assertEqual(self.test.merged, [])

    # N3: two concurrent PRs, each a snapshot of main before the other was accepted
    def test_n3_two_concurrent_prs_both_accepted(self):
        self.add_pr(self.test, 1, run_id="test-c1", author="alice")
        self.add_pr(self.test, 2, run_id="test-c2", author="bob", submitter="bob")
        self.run_bot(self.test)
        self.assertEqual(sorted(r["run_id"] for r in rows_of(self.test)), ["test-c1", "test-c2"])
        self.assertIn("submissions/test-c1.rbz", self.test.main)
        self.assertIn("submissions/test-c2.rbz", self.test.main)
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertEqual(self.test.prs[2]["status"], "closed")

    # A2: overwrite of an existing run
    def test_a2_existing_run_id_cannot_be_replaced(self):
        self.add_pr(self.test, 1, run_id="test-victim", author="alice")
        self.run_bot(self.test)
        victim = self.test.main["submissions/test-victim.rbz"]
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        m = bundle.read(self._write(victim))
        evil = resign(m, lambda f: None, Ed25519PrivateKey.generate())
        self.assertNotEqual(evil, victim)
        self.put_pr(self.test, 2, "submissions/test-victim.rbz", evil, author="mallory")
        self.run_bot(self.test)
        self.assertEqual(self.test.main["submissions/test-victim.rbz"], victim)
        self.assertEqual([r["submitter"] for r in rows_of(self.test)], ["alice"])

    def _write(self, data):
        p = self.tmp / ("w%d.rbz" % id(data))
        p.write_bytes(data)
        return p

    def test_a2_non_uuid_run_id_rejected_on_prod(self):
        self.add_pr(self.prod, 1, run_id="my-cool-run")
        self.run_bot(self.prod)
        self.assertEqual(rows_of(self.prod), [])

    # A3: one bad PR does not wedge the bot
    def test_a3_error_on_one_pr_does_not_block_next(self):
        self.add_pr(self.test, 1, run_id="test-a", author="alice")
        self.add_pr(self.test, 2, run_id="test-b", author="bob", submitter="bob")
        orig = self.api.create_commit

        def boom(repo, **kw):
            if "PR #1" in kw.get("commit_message", ""):
                raise RuntimeError("429 rate limited")
            return orig(repo, **kw)
        self.api.create_commit = boom
        actions = self.run_bot(self.test)
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["test-b"])
        self.assertTrue(any(a.get("errors") for a in actions))

    def test_a3_skip_after_three_errors(self):
        self.add_pr(self.test, 1, run_id="test-a")
        head = self.api._head(self.test.repo, 1)
        for _ in range(3):
            self.test.comments.append((1, BOT, hfbot.state_comment(3, head)))
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertTrue(any("errored 3 times" in l for l in self.log))

    def test_a3_max_prs_per_run(self):
        for i in range(25):
            self.add_pr(self.test, i + 1, run_id="test-m%d" % i, author="author%d" % i)
        self.run_bot(self.test)
        processed = [json.loads(l) for l in self.log if '"pr"' in l and '"accepted"' in l]
        self.assertEqual(len(processed), hfbot.MAX_PRS_PER_RUN)
        self.assertEqual([p["pr"] for p in processed], list(range(1, 21)))

    def test_a4_third_open_pr_of_same_author_closed(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        key = Ed25519PrivateKey.generate()
        for i in range(3):
            self.add_pr(self.test, i + 1, run_id="test-p%d" % i, author="spammer", submitter="spammer", key=key)
        self.run_bot(self.test)
        self.assertEqual(self.test.prs[3]["status"], "closed")
        # at most one pull request per author per pass: the oldest is handled now, the second on the next pass
        self.assertEqual(len(rows_of(self.test)), 1)
        self.assertEqual(self.test.prs[2]["status"], "open")
        self.run_bot(self.test)
        self.assertEqual(len(rows_of(self.test)), 2)

    # B1: copied raw data under a new name
    def test_b1_copied_raw_data_rejected(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        rid1, rid2 = str(uuid.uuid4()), str(uuid.uuid4())
        from test_bundle import make_bundle
        p1 = self.tmp / "o.rbz"
        make_bundle(p1, Ed25519PrivateKey.generate(), submitter="alice", run_id=rid1, software={"engine": "vllm", "engine_version": "0.1", "spec_decoding": "none", "launch_args": []}, submitted_at="2026-12-09T00:00:00+00:00", harness_version="0.1.0", quant="FP8")
        self.put_pr(self.prod, 1, "submissions/" + rid1 + ".rbz", p1.read_bytes(), author="alice")
        self.run_bot_models_exist(self.prod)
        self.assertEqual(len(rows_of(self.prod)), 1, self.log)
        m = bundle.read(p1)

        def edit(f):
            r = json.loads(f["result.json"])
            r["submitter"] = "mallory"
            r["run_id"] = rid2
            f["result.json"] = json.dumps(r).encode()
        copied = resign(m, edit, Ed25519PrivateKey.generate())
        self.put_pr(self.prod, 2, "submissions/" + rid2 + ".rbz", copied, author="mallory")
        self.run_bot_models_exist(self.prod)
        self.assertEqual([r["submitter"] for r in rows_of(self.prod)], ["alice"])
        self.assertTrue(any("identical to a run already" in c for c in self.bodies(self.prod)))

    def run_bot_models_exist(self, d):
        return hfbot.process_dataset(self.api, d.repo, log=self.log.append, registry=self.registry, model_exists=lambda *a: True)

    def test_a4_missing_model_rejected(self):
        from test_bundle import make_bundle
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        rid = str(uuid.uuid4())
        p1 = self.tmp / "o.rbz"
        make_bundle(p1, Ed25519PrivateKey.generate(), submitter="alice", run_id=rid, software={"engine": "vllm"}, submitted_at="2026-12-09T00:00:00+00:00", harness_version="0.1.0", quant="FP8")
        self.put_pr(self.prod, 1, "submissions/" + rid + ".rbz", p1.read_bytes(), author="alice")
        hfbot.process_dataset(self.api, self.prod.repo, log=self.log.append, registry={}, model_exists=lambda *a: False)
        self.assertEqual(rows_of(self.prod), [])
        self.assertTrue(any("do not exist on the Hub" in c for c in self.bodies(self.prod)))

    # N8: unparseable keys.json fails closed
    def test_n8_bad_keys_fails_closed(self):
        self.test.main["keys.json"] = b"{not json"
        self.add_pr(self.test, 1)
        actions = self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.main["keys.json"], b"{not json")
        self.assertTrue(any(a.get("errors") for a in actions))


if __name__ == "__main__":
    unittest.main()


class SentinelReauditTests(Base):
    put_pr = AdversarialBotTests.put_pr
    fixture_members = AdversarialBotTests.fixture_members

    def signed_with_result(self, run_id, result_bytes=None, edit=None):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        import tempfile
        m = self.fixture_members(run_id)
        files = {k: v for k, v in m.items() if k not in (bundle.MANIFEST, bundle.SIGNATURE)}
        if result_bytes is not None:
            files["result.json"] = result_bytes
        if edit:
            edit(files)
        p = Path(tempfile.mkdtemp()) / "r.rbz"
        bundle.write(files, p, Ed25519PrivateKey.generate(), "2026-12-09T00:00:00+00:00")
        return p.read_bytes()

    def test_result_json_that_is_a_list_is_rejected_and_pr_closed(self):
        self.put_pr(self.test, 1, "submissions/test-list.rbz", self.signed_with_result("test-list", b"[]"))
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertTrue(any("not accepted" in c for c in self.bodies(self.test)))

    def test_list_valued_sections_do_not_crash(self):
        from receiptbench.validate import validate_members
        for field in ("hardware", "harnesses", "metrics", "provenance", "retokenized"):
            def edit(f, field=field):
                r = json.loads(f["result.json"])
                r[field] = ["x"]
                f["result.json"] = json.dumps(r).encode()
            data = self.signed_with_result("test-lv", edit=edit)
            p = self.tmp / (field + ".rbz")
            p.write_bytes(data)
            rep, result = validate_members(bundle.read(p))  # must not raise
            self.assertIsInstance(result, dict)

    def test_unexpected_exception_in_evaluate_rejects_and_closes(self):
        self.add_pr(self.test, 1)
        with mock.patch.object(hfbot, "_evaluate_bundles", side_effect=RuntimeError("boom")):
            self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertTrue(any("could not be checked" in c and "RuntimeError" in c for c in self.bodies(self.test)), self.bodies(self.test))
        self.assertEqual(self.test.prs[1]["status"], "closed")

    def test_pr_is_closed_after_three_errors(self):
        self.add_pr(self.test, 1)
        orig = self.api.create_commit

        def boom(repo, **kw):
            raise RuntimeError("429")
        self.api.create_commit = boom
        for _ in range(3):
            self.run_bot(self.test)
        self.api.create_commit = orig
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertEqual(rows_of(self.test), [])

    def test_twenty_erroring_prs_do_not_block_a_legit_one(self):
        for i in range(20):
            self.add_pr(self.test, i + 1, run_id="test-bad%d" % i, author="bad%d" % i)
        self.add_pr(self.test, 21, run_id="test-good", author="alice")
        orig = self.api.repo_info

        def flaky(repo, repo_type=None, revision=None):
            if isinstance(revision, str) and revision.startswith("refs/pr/") and int(revision.split("/")[-1]) <= 20:
                raise RuntimeError("boom")
            return orig(repo, repo_type=repo_type, revision=revision)
        self.api.repo_info = flaky
        self.run_bot(self.test)
        self.api.repo_info = orig
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["test-good"])
        self.assertEqual(self.test.prs[21]["status"], "closed")

    def test_twenty_malformed_prs_plus_one_legit_publishes_the_legit_one(self):
        for i in range(20):
            self.put_pr(self.test, i + 1, "submissions/test-bad%d.rbz" % i, b"not a bundle", author="bad%d" % i)
        self.add_pr(self.test, 21, run_id="test-good", author="alice")
        self.run_bot(self.test)
        # malformed bundles are evaluated (and rejected), so they use up the per-run budget of 20
        for i in range(20):
            self.assertEqual(self.test.prs[i + 1]["status"], "closed")
        self.run_bot(self.test)
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["test-good"])

    def test_dedupe_uses_parsed_csv_rows_not_raw_bytes(self):
        from receiptbench import rows
        base = b"workload,concurrency,repeat,aggregate_tok_s\r\ndraftable,1,1,100\r\n"
        reformatted = b"concurrency,workload,repeat,aggregate_tok_s\n1,draftable,1,100\n\n"
        changed = b"workload,concurrency,repeat,aggregate_tok_s\ndraftable,1,1,101\n"
        h1 = rows.raw_hashes({"raw/a.csv": base})
        h2 = rows.raw_hashes({"raw/a.csv": reformatted})
        h3 = rows.raw_hashes({"raw/a.csv": changed})
        self.assertNotEqual(h1["raw/a.csv"], h2["raw/a.csv"])
        self.assertEqual(h1["parsed:raw/a.csv"], h2["parsed:raw/a.csv"])
        self.assertNotEqual(h1["parsed:raw/a.csv"], h3["parsed:raw/a.csv"])
        self.assertTrue(hfbot._csv_hashes(h1) & hfbot._csv_hashes(h2))


class _FakeResponse:
    def __init__(self, status):
        self.status_code = status


class _FakeHTTPError(OSError):
    """Stand-in for huggingface_hub's HfHubHTTPError, which is an OSError subclass."""

    def __init__(self, status):
        super().__init__("HTTP " + str(status))
        self.response = _FakeResponse(status)


import test_bundle as _tb
_orig_fixture_csv = _tb.fixture_csv


class TransientErrorTests(SentinelReauditTests):
    def legit_prod_pr(self):
        from test_bundle import make_bundle
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        rid = str(uuid.uuid4())
        p = self.tmp / "legit.rbz"
        make_bundle(p, Ed25519PrivateKey.generate(), submitter="alice", run_id=rid, software={"engine": "vllm"}, submitted_at="2026-12-09T00:00:00+00:00", harness_version="0.1.0", quant="FP8")
        self.put_pr(self.prod, 1, "submissions/" + rid + ".rbz", p.read_bytes(), author="alice")
        return rid

    def run_prod(self, model_exists=lambda *a: True):
        return hfbot.process_dataset(self.api, self.prod.repo, log=self.log.append, registry={}, model_exists=model_exists)

    def assert_open_and_unpublished(self):
        self.assertEqual(self.prod.prs[1]["status"], "open")
        self.assertEqual(rows_of(self.prod), [])
        self.assertFalse(any("not accepted" in c for c in self.bodies(self.prod)), self.bodies(self.prod))

    def test_connection_error_on_download_leaves_pr_open_then_retry_publishes(self):
        rid = self.legit_prod_pr()
        orig = self.api.hf_hub_download

        def down(*a, **k):
            raise ConnectionError("connection reset")
        self.api.hf_hub_download = down
        self.run_prod()
        self.assert_open_and_unpublished()
        self.api.hf_hub_download = orig
        self.run_prod()
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [rid])

    def test_timeout_on_model_info_leaves_pr_open_then_retry_publishes(self):
        rid = self.legit_prod_pr()

        def slow(*a):
            raise TimeoutError("timed out")
        self.run_prod(model_exists=slow)
        self.assert_open_and_unpublished()
        self.run_prod()
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [rid])

    def _assert_http_retry(self, status):
        rid = self.legit_prod_pr()

        def bad(*a):
            raise _FakeHTTPError(status)
        self.run_prod(model_exists=bad)
        self.assert_open_and_unpublished()
        self.run_prod()
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [rid], status)

    def test_retry_http_500(self):
        self._assert_http_retry(500)

    def test_retry_http_502(self):
        self._assert_http_retry(502)

    def test_retry_http_503(self):
        self._assert_http_retry(503)

    def test_retry_http_429(self):
        self._assert_http_retry(429)

    def test_repeated_transient_errors_never_strike_or_close_the_pr(self):
        rid = self.legit_prod_pr()

        def down(*a, **k):
            raise ConnectionError("down")
        orig = self.api.hf_hub_download
        self.api.hf_hub_download = down
        for _ in range(4):
            actions = self.run_prod()
            self.assertTrue(any(a.get("errors") for a in actions), actions)
            self.assertTrue(any(a.get("transient") for a in actions), actions)
        self.api.hf_hub_download = orig
        self.assert_open_and_unpublished()
        self.assertFalse(any("errors:" in c for c in self.bodies(self.prod)), self.bodies(self.prod))
        self.run_prod()
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [rid])

    def test_transient_error_stops_the_pass_and_leaves_later_prs_untouched(self):
        from test_bundle import make_bundle
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        for num, who in ((1, "alice"), (2, "bob")):
            rid = str(uuid.uuid4())
            p = self.tmp / (who + ".rbz")
            make_bundle(p, Ed25519PrivateKey.generate(), submitter=who, run_id=rid, software={"engine": "vllm"}, submitted_at="2026-12-09T00:00:00+00:00", harness_version="0.1.0", quant="FP8")
            self.put_pr(self.prod, num, "submissions/" + rid + ".rbz", p.read_bytes(), author=who)

        def down(*a, **k):
            raise ConnectionError("down")
        self.api.hf_hub_download = down
        self.run_prod()
        self.assertEqual(self.prod.prs[1]["status"], "open")
        self.assertEqual(self.prod.prs[2]["status"], "open")
        self.assertEqual(rows_of(self.prod), [])
        self.assertEqual(len([c for c in self.bodies(self.prod) if "errors:" in c]), 0)

    def two_legit_prs(self, d):
        import test_bundle
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        ids = {}
        for num, who in ((1, "alice"), (2, "bob")):
            rid = str(uuid.uuid4())
            p = self.tmp / (d.repo.replace("/", "_") + who + ".rbz")
            # give each bundle its own raw CSV values, otherwise the second is rejected as a duplicate of the first
            def shifted_csv(workload, scale, **kwargs):
                return _orig_fixture_csv(workload, scale + 10 * num + (0 if d.repo == hub.PROD else 100), **kwargs)

            with mock.patch.object(test_bundle, "fixture_csv", shifted_csv):
                test_bundle.make_bundle(p, Ed25519PrivateKey.generate(), submitter=who, run_id=rid, software={"engine": "vllm"}, submitted_at="2026-12-09T00:00:00+00:00", harness_version="0.1.0", quant="FP8")
            self.put_pr(d, num, "submissions/" + rid + ".rbz", p.read_bytes(), author=who)
            ids[num] = rid
        return ids

    def fail_download_for(self, run_ids):
        """Make downloading the bundle of each given run id raise a transient error."""
        orig = self.api.hf_hub_download
        names = {"submissions/" + r + ".rbz" for r in run_ids}

        def dl(repo, name, *a, **k):
            if name in names:
                raise ConnectionError("down")
            return orig(repo, name, *a, **k)
        self.api.hf_hub_download = dl

    def run_main(self):
        # Base.setUp already points hub._hub at the fake hub module; patching it with a Mock would break CommitOperationAdd
        with mock.patch.object(hfbot, "hub_model_exists", lambda *a: True), mock.patch.object(hfbot, "load_registry", lambda *a: {}):
            with self.assertRaises(SystemExit) as cm:
                hfbot.main([])
        return cm.exception.code

    def test_one_transient_pr_is_deferred_and_the_legit_pr_publishes(self):
        ids = self.two_legit_prs(self.prod)
        self.fail_download_for({ids[1]})
        actions = self.run_prod()
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [ids[2]])
        self.assertEqual(self.prod.prs[1]["status"], "open")
        self.assertFalse(any("errors:" in c for c in self.bodies(self.prod)), self.bodies(self.prod))
        self.assertTrue(any(a.get("transient") for a in actions), actions)
        self.assertFalse(any(a.get("all_transient") for a in actions), actions)

    def test_transient_pr_does_not_skip_the_second_dataset(self):
        ids = self.two_legit_prs(self.prod)
        self.two_legit_prs(self.test)
        self.fail_download_for({ids[1]})
        code = self.run_main()
        self.assertEqual(code, 1)
        self.assertEqual([r["run_id"] for r in rows_of(self.prod)], [ids[2]])
        self.assertEqual(len(rows_of(self.test)), 2, "the test dataset is still processed")

    def test_all_transient_aborts_early_with_exit_1(self):
        prod_ids = self.two_legit_prs(self.prod)
        self.two_legit_prs(self.test)
        self.fail_download_for({prod_ids[1], prod_ids[2]})
        seen = []
        orig = self.api.get_repo_discussions

        def listed(dataset, **k):
            seen.append(dataset)
            return orig(dataset, **k)
        self.api.get_repo_discussions = listed
        code = self.run_main()
        self.assertEqual(code, 1)
        self.assertNotIn(self.test.repo, seen, "every prod pull request was transient, so the second dataset is skipped")
        self.assertEqual(rows_of(self.prod), [])
        self.assertEqual(self.prod.prs[1]["status"], "open")
        self.assertEqual(self.prod.prs[2]["status"], "open")

    def test_bot_main_exits_nonzero_on_transient_error(self):
        self.legit_prod_pr()

        def down(*a, **k):
            raise ConnectionError("down")
        self.api.hf_hub_download = down
        # Base.setUp already points hub._hub at the fake hub module; patching it with a Mock would break CommitOperationAdd
        with mock.patch.object(hfbot, "hub_model_exists", lambda *a: True), mock.patch.object(hfbot, "load_registry", lambda *a: {}):
            with self.assertRaises(SystemExit) as cm:
                hfbot.main(["--dataset", self.prod.repo])
        self.assertEqual(cm.exception.code, 1)
        self.assertEqual(self.prod.prs[1]["status"], "open")

    def test_malformed_bundle_is_still_rejected_and_closed(self):
        self.put_pr(self.test, 1, "submissions/test-junk.rbz", b"not a bundle at all")
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertTrue(any("not accepted" in c for c in self.bodies(self.test)))

    def test_transient_classifier(self):
        self.assertTrue(hfbot.is_transient_error(ConnectionError()))
        self.assertTrue(hfbot.is_transient_error(TimeoutError()))
        self.assertTrue(hfbot.is_transient_error(_FakeHTTPError(503)))
        self.assertTrue(hfbot.is_transient_error(_FakeHTTPError(429)))
        self.assertFalse(hfbot.is_transient_error(_FakeHTTPError(404)))
        self.assertFalse(hfbot.is_transient_error(ValueError()))
        self.assertFalse(hfbot.is_transient_error(RuntimeError()))

    def test_one_pr_per_author_per_pass(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        key = Ed25519PrivateKey.generate()
        self.add_pr(self.test, 1, run_id="test-a1", author="alice", submitter="alice", key=key)
        self.add_pr(self.test, 2, run_id="test-a2", author="alice", submitter="alice", key=key)
        self.add_pr(self.test, 3, run_id="test-b1", author="bob", submitter="bob")
        self.run_bot(self.test)
        self.assertEqual(sorted(r["run_id"] for r in rows_of(self.test)), ["test-a1", "test-b1"])
        self.assertEqual(self.test.prs[2]["status"], "open")
        self.run_bot(self.test)
        self.assertEqual(sorted(r["run_id"] for r in rows_of(self.test)), ["test-a1", "test-a2", "test-b1"])

    def test_parsed_hash_ignores_row_order(self):
        from receiptbench import rows
        a = b"w,c\ndraftable,1\nadversarial,2\n"
        b = b"w,c\nadversarial,2\ndraftable,1\n"
        c = b"w,c\nadversarial,2\ndraftable,9\n"
        ha, hb, hc = (rows.raw_hashes({"raw/x.csv": v})["parsed:raw/x.csv"] for v in (a, b, c))
        self.assertEqual(ha, hb)
        self.assertNotEqual(ha, hc)
