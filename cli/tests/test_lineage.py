"""Signed checkpoint observations, public evidence and the trust boundary between them."""
import json
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from receiptbench import bundle, capture, cli, hfbot, lineage, rows, validate
from test_bot import Base, rows_of
from test_bundle import make_bundle


REPO = "org/model"
REV = "a" * 40
BASE = "example/DeepSeek-R1-0528"
OTHER = "example/DeepSeek-R1-0529"
WEIGHTS = {"source": "hf-api", "sha": REV, "available": True, "base_models": [BASE],
           "files": {"model.safetensors": "b" * 64}}


def project(result):
    return rows.build_row(result, "submissions/test.rbz", "a" * 64, 1, "alice", "2026-12-09T00:00:00Z")


class LineageTests(unittest.TestCase):
    def test_release_boundaries(self):
        for repo, release in (
            ("q/DeepSeek-V4.1-Flash-1017-EXL3-3bpw", "1017"),
            ("q/deepseek_v4.1_flash_1214_fp8", "1214"),
            ("q/GLM-4-9B-0414-GGUF", "0414"),
            ("q/Qwen3-30B-A3B-Thinking-2507-FP8", "2507"),
            ("q/Mistral-Small-3.2-24B-Instruct-2506", "2506"),
        ):
            with self.subTest(repo=repo):
                claim = lineage.resolve(repo, REV)
                self.assertEqual((claim["status"], claim["release"]), ("detected", release))
        for repo in ("org/model-1024", "org/GLM-4-9B-1024-ctx", "org/DeepSeek-R1-0230",
                     "foo-1214/DeepSeek-V4.1-Flash-EXL3-1017", "org/Qwen3-Instruct-2513",
                     "org/DeepSeek-R1-05280", "org/DeepSeek-R1-0528-tokens", "local-model"):
            with self.subTest(repo=repo):
                self.assertEqual(lineage.resolve(repo, REV)["status"], "unknown")
        self.assertEqual(lineage.resolve(BASE, REV, alias=True)["status"], "unknown")

    def test_pinned_alias_and_circular_card_cannot_confer_a_release(self):
        for parents in ([], [BASE]):
            claim = lineage.resolve(BASE, REV, {**WEIGHTS, "base_models": parents}, alias=True)
            self.assertEqual(claim["status"], "unknown")
        claim = lineage.resolve(OTHER, REV, WEIGHTS, alias=True, local_bases=[BASE])
        self.assertEqual(claim["status"], "unknown")
        claim = lineage.resolve(REPO, REV, {**WEIGHTS, "base_models": [REPO, BASE]}, snapshot="matched")
        self.assertEqual(claim["status"], "unknown")
        self.assertIn("conflict", claim["evidence"])

    def test_only_exact_revision_qualifies_for_recipe(self):
        repo = "Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw"
        revision = "c5534b90602b4090980a1c3ded1eb3b4d99a38d5"
        claim = lineage.resolve(repo, revision)
        self.assertEqual((claim["status"], claim["release"]), ("verified", "pre-1017"))
        self.assertEqual(lineage.resolve(repo, REV)["status"], "unknown")
        self.assertEqual(lineage.resolve(REPO, revision)["status"], "unknown")
        self.assertEqual(lineage.resolve(repo, revision, local_bases=[BASE])["status"], "unknown")

    def test_independent_sources_and_no_repeated_suffix(self):
        for kw in ({"local_bases": [BASE]}, {"weights": WEIGHTS}):
            claim = lineage.resolve(REPO, REV, **kw)
            self.assertEqual((claim["status"], claim["base_model"], claim["release"]), ("detected", BASE, "0528"))
            self.assertEqual(lineage.summary(claim).count("0528"), 1)
        for kw in ({"snapshot": "matched"}, {"local_bases": [BASE]}):
            claim = lineage.resolve(REPO, REV, WEIGHTS, **kw, choose=Mock(side_effect=AssertionError))
            self.assertEqual(claim["status"], "verified")
            self.assertNotIn("hub_verified", claim["evidence"])
        self.assertEqual(lineage.resolve(REPO, REV, local_bases=[REPO])["status"], "unknown")
        for change in ({"available": False}, {"source": "other"}, {"sha": "f" * 40}, {"files": {}}):
            claim = lineage.resolve(REPO, REV, {**WEIGHTS, **change}, local_bases=[BASE])
            self.assertEqual(claim["status"], "detected")
            self.assertNotIn("hf_base_model", claim["evidence"])

    def test_unversioned_parent_cannot_verify_derivatives_release(self):
        unknown = {**WEIGHTS, "base_models": ["example/DeepSeek-R1"]}
        claim = lineage.resolve("q/DeepSeek-R1-0528-FP8", REV, unknown, snapshot="matched")
        self.assertEqual((claim["status"], claim["release"]), ("detected", "0528"))

    def test_conflict_is_never_automatic_or_verified(self):
        args = dict(repo=REPO, revision=REV, weights=WEIGHTS, local_bases=[OTHER], snapshot="matched")
        claim = lineage.resolve(**args)
        self.assertEqual((claim["status"], claim["base_model"], claim["release"]), ("unknown", None, None))
        self.assertIn("conflict", claim["evidence"])
        for answer, status in (("", "unknown"), ("invalid", "unknown"), ("2", "detected"), (EOFError, "unknown")):
            with patch("builtins.input", side_effect=[answer]) as ask:
                claim = lineage.resolve(**args, choose=cli._choose_base)
                ask.assert_called_once()
            self.assertEqual(claim["status"], status)
            if status == "detected":
                self.assertEqual(claim["base_model"], BASE)
                self.assertIn("user_confirmed", claim["evidence"])
        claim = lineage.resolve(REPO, REV, WEIGHTS, snapshot="mismatch", choose=Mock(side_effect=AssertionError))
        self.assertEqual(claim["status"], "unknown")
        with self.assertRaises(ValueError):
            lineage.resolve(**args, confirmed_base="unseen/Model")

    def test_offline_projection_never_grants_a_hub_check(self):
        claim = lineage.resolve(REPO, REV, WEIGHTS, snapshot="matched")
        signed = dict(model_repo=REPO, model_revision=REV, provenance={"weights": WEIGHTS}, model_lineage=claim)
        for change, status in (({"sha": "1" * 40}, "detected"), ({"private": True}, "detected"),
                               ({"id": "wrong/model"}, "detected"), ({"card_data": None}, "detected"),
                               ({"card_data": {"base_model": OTHER}}, "unknown"), ({}, "verified")):
            info = dict(id=REPO, sha=REV, private=False, card_data={"base_model": BASE})
            row = {**signed, "model_lineage": lineage.checked(signed)}
            self.assertEqual(row["model_lineage"]["status"], "detected")
            self.assertNotIn("observations", row["model_lineage"])
            lineage.corroborate(row, SimpleNamespace(**{**info, **change}))
            view = row["model_lineage"]
            self.assertEqual(view["status"], status)
            self.assertEqual("hub_verified" in view["evidence"], status == "verified")
            if status == "unknown":
                self.assertIsNone(view["release"])
                self.assertIsNone(view["base_model"])
        self.assertNotIn("hub_verified", claim["evidence"])

    def test_hostile_or_unsupported_metadata_never_leaks(self):
        for value in (None, 9, {}, [], [[BASE]], [BASE] * 9, [BASE, "local"], "https://host/repo",
                      "C:/model", "../model", "127.0.0.1/model", "owner.local/repo", "x/hf_" + "y" * 16,
                      "example/model\n", "acct/..", "a/b/c", "org/evil#name"):
            with self.subTest(value=value):
                self.assertEqual(lineage.card_bases({"cardData": {"base_model": value}}), [])

    def test_observations_follow_the_selected_snapshot_only(self):
        with patch.object(cli, "cmd_run") as run:
            cli.main(["run", "--engine", "vllm", "--base-url", "http://localhost:8077", "--model-repo", REPO,
                      "--cooling", "stock", "--quant", "FP8", "--revision", REV])
        args = run.call_args.args[0]
        for url, single, rev, expected in (
            ("http://localhost:8077", True, REV, "matched"),
            ("http://localhost:8077", False, REV, "matched"),
            ("http://localhost:8077", True, "b" * 40, "mismatch"),
            ("https://example.org", True, REV, "matched"),
        ):
            args.base_url = url
            info = dict(model_ids=[REPO], model_repo=REPO, model_revision=rev, single_model=single)
            with patch.object(capture, "inspect_openai_endpoint", return_value=info), \
                    patch.object(capture, "inspect_local_processes", return_value={}) as inspect, \
                    patch.object(capture, "cached_lineage_bases", return_value=[BASE]) as read:
                cli._fill_run_args(args, interactive=False)
            self.assertEqual(args._lineage["snapshot"], expected)
            self.assertEqual(inspect.called, single and "localhost" in url)
            self.assertEqual(read.called, "localhost" in url and rev == REV)
            if read.called:
                read.assert_called_once_with(REPO, REV)

    def test_pinned_card_must_agree_with_signed_weight_evidence(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "sample.rbz"
            key = Ed25519PrivateKey.generate()
            claim = lineage.resolve(REPO, REV, WEIGHTS, snapshot="matched")
            prov = make_bundle(target, key)["provenance"]
            prov["weights"] = WEIGHTS
            for content in (None, b"not json", json.dumps({**WEIGHTS, "base_models": [OTHER]}).encode()):
                evidence = {"provenance/weights.json": content} if content else {}
                make_bundle(target, key, model_lineage=claim, provenance=prov, evidence=evidence)
                report, _ = validate.validate_members(bundle.read(target))
                self.assertEqual(report.level, "rejected")
                self.assertTrue(report.checks[0]["ok"])

    def test_forged_or_malformed_claim_rejected_even_with_a_valid_signature(self):
        good = lineage.resolve(REPO, REV)
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "sample.rbz"
            key = Ed25519PrivateKey.generate()
            for bad in (None, [], {}, {**good, "release": "1214"}, {**good, "status": "verified"},
                        {**good, "evidence": ["hub_verified"]}, {**good, "extra": "hidden"},
                        {**good, "observations": {**good["observations"], "local_bases": [{}]}},
                        {**good, "observations": {**good["observations"], "confirmed_base": BASE}}):
                with self.subTest(bad=bad):
                    result = make_bundle(target, key, model_lineage=bad)
                    report, _ = validate.validate_members(bundle.read(target))
                    self.assertEqual(report.level, "rejected")
                    self.assertTrue(report.checks[0]["ok"])
                    with self.assertRaises(rows.RowError):
                        project(result)
            old = make_bundle(target, key)
            self.assertNotIn("model_lineage", project(old))
            self.assertEqual(validate.validate_members(bundle.read(target))[0].level, "valid")


class LineageBotTests(Base):
    def test_published_row_uses_the_bots_single_pinned_lookup(self):
        target = self.tmp / "model.rbz"
        run_id = str(uuid.uuid4())
        key = Ed25519PrivateKey.generate()
        prov = make_bundle(target, key)["provenance"]
        prov["weights"] = WEIGHTS
        make_bundle(target, key, run_id=run_id, provenance=prov,
                    model_lineage=lineage.resolve(REPO, REV, WEIGHTS, local_bases=[BASE]),
                    evidence={"provenance/weights.json": json.dumps(WEIGHTS).encode()})
        self.prod.prs[42] = {"status": "open", "author": "alice",
                             "files": {f"submissions/{run_id}.rbz": target.read_bytes()}}
        info = SimpleNamespace(id=REPO, sha=REV, private=False, card_data=SimpleNamespace(base_model=BASE))
        self.api.model_info = Mock(return_value=info)
        self.run_bot(self.prod)
        self.api.model_info.assert_called_once_with(REPO, revision=REV)
        row, = rows_of(self.prod)
        claim = row["model_lineage"]
        self.assertEqual(row["cert_level"], "valid")
        self.assertEqual((claim["status"], claim["release"]), ("verified", "0528"))
        self.assertIn("hub_verified", claim["evidence"])
        self.assertNotIn("observations", claim)
