import json
import unittest

from receiptbench import hub, manage
from test_bot import Base, rows_of

UUID = "3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e"


class ManageTests(Base):
    def seed(self, d, run_id=UUID, level="submitted"):
        row = {"run_id": run_id, "cert_level": level, "submitter": "alice", "bundle_path": "submissions/" + run_id + ".rbz"}
        d.main["runs.jsonl"] = (json.dumps(row) + "\n").encode()
        d.main["submissions/" + run_id + ".rbz"] = b"bundle"

    def audit(self, d):
        return [json.loads(l) for l in d.main.get("audit.jsonl", b"").decode().splitlines() if l.strip()]

    def test_injection_run_ids_rejected(self):
        self.seed(self.test)
        for bad in ["$(id)", "a; rm -rf /", "`id`", "../../etc", "test-a\nx", "", "x" * 300, "3f2b8c1e-6a4d-1f7b-9c2e-1d5a7b8c9d0e"]:
            with self.assertRaises(manage.ManageError, msg=bad):
                manage.manage("hide", bad, "results-test", "beastllama", "r", api=self.api)
        self.assertEqual(self.test.commits, [])

    def test_actor_guard(self):
        self.seed(self.test)
        for actor in ["alice", "", "beastllama2", "BEASTLLAMA x", None]:
            with self.assertRaises(manage.ManageError):
                manage.manage("hide", UUID, "results-test", actor, "r", api=self.api)

    def test_bad_dataset_and_action(self):
        self.seed(self.test)
        with self.assertRaises(manage.ManageError):
            manage.manage("hide", UUID, "other/ds", "beastllama", "r", api=self.api)
        with self.assertRaises(manage.ManageError):
            manage.manage("drop", UUID, "results-test", "beastllama", "r", api=self.api)

    def test_reason_required_and_capped_ascii(self):
        with self.assertRaises(manage.ManageError):
            manage.clean_reason("  ")
        r = manage.clean_reason("a\nb\u202e" + "x" * 400)
        self.assertLessEqual(len(r), 200)
        self.assertTrue(r.isascii())

    def test_hide_unhide_promote_audit(self):
        self.seed(self.test)
        manage.manage("hide", UUID, "results-test", "beastllama", "spam", api=self.api)
        self.assertTrue(rows_of(self.test)[0]["hidden"])
        manage.manage("unhide", UUID, "results-test", "beastllama", "ok", api=self.api)
        self.assertNotIn("hidden", rows_of(self.test)[0])
        manage.manage("promote", UUID, "results-test", "beastllama", "reviewed", api=self.api)
        self.assertEqual(rows_of(self.test)[0]["cert_level"], "valid")
        a = self.audit(self.test)
        self.assertEqual([e["action"] for e in a], ["hide", "unhide", "promote"])
        self.assertEqual(a[0]["actor"], "beastllama")
        self.assertEqual(a[0]["reason"], "spam")
        self.assertTrue(a[0]["at"].endswith("+00:00"))

    def test_prod_delete_needs_confirm(self):
        self.seed(self.prod)
        with self.assertRaises(manage.ManageError):
            manage.manage("delete", UUID, "results", "beastllama", "dup", api=self.api)
        with self.assertRaises(manage.ManageError):
            manage.manage("delete", UUID, "results", "beastllama", "dup", confirm="wrong", api=self.api)
        manage.manage("delete", UUID, "results", "beastllama", "dup", confirm=UUID, api=self.api)
        self.assertEqual(rows_of(self.prod), [])
        self.assertNotIn("submissions/" + UUID + ".rbz", self.prod.main)
        self.assertEqual(self.audit(self.prod)[0]["after"], None)

    def test_test_id_rejected_on_prod(self):
        self.seed(self.prod, "test-abc")
        with self.assertRaises(manage.ManageError):
            manage.manage("hide", "test-abc", "results", "beastllama", "r", api=self.api)

    def test_dry_run_writes_nothing(self):
        self.seed(self.test)
        manage.manage("hide", UUID, "results-test", "beastllama", "r", api=self.api, dry_run=True)
        self.assertEqual(self.test.commits, [])

    def test_manage_refuses_to_rewrite_a_malformed_index(self):
        self.seed(self.test)
        self.test.main[hub.RUNS] += b'{"truncated"\n'
        with self.assertRaisesRegex(manage.ManageError, r"runs.jsonl line 2 is not valid UTF-8 JSON"):
            manage.manage("delete", UUID, "results-test", "beastllama", "dup", api=self.api)
        self.assertEqual(self.test.commits, [])
        self.assertIn("submissions/" + UUID + ".rbz", self.test.main)

    def test_manage_commit_uses_parent_commit_and_fails_on_concurrent_change(self):
        self.seed(self.test)
        seen = []
        orig = self.api.create_commit

        def spy(repo, **kw):
            seen.append(kw.get("parent_commit"))
            return orig(repo, **kw)
        self.api.create_commit = spy
        manage.manage("hide", UUID, "results-test", "beastllama", "spam", api=self.api)
        self.assertEqual(seen, ["main@0"])

        # someone else commits between our read and our write: the commit must fail, not overwrite
        def racing_load(api, dataset, revision="main"):
            rows = orig_load(api, dataset, revision=revision)
            self.test.history.append(dict(self.test.main))
            return rows
        orig_load = hub.load_rows
        hub.load_rows = racing_load
        try:
            with self.assertRaises(RuntimeError):
                manage.manage("unhide", UUID, "results-test", "beastllama", "ok", api=self.api)
        finally:
            hub.load_rows = orig_load
