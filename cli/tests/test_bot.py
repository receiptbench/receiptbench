import hashlib
import io
import json
import tarfile
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from types import SimpleNamespace

from receiptbench import bundle, cli, hfbot, hub
from receiptbench.fixture import make_fixture
from receiptbench.validate import validate_members

BOT = "receiptbench-bot"


class FakeDataset:
    def __init__(self, repo):
        self.repo = repo
        self.main = {}
        self.prs = {}
        self.comments = []
        self.commits = []
        self.merged = []
        self.closed = []
        self.history = []


class FakeApi:
    """In-memory stand-in for the HfApi calls the bot and admin tools use."""

    def __init__(self, *datasets):
        self.ds = {d.repo: d for d in datasets}
        self.tmp = Path(tempfile.mkdtemp())

    def whoami(self):
        return {"name": BOT}

    def _files(self, repo, revision):
        """Snapshot semantics like real HF: a PR ref is the main snapshot at PR creation plus the PR's files."""
        d = self.ds[repo]
        if revision in (None, "main"):
            return d.main
        if isinstance(revision, str) and revision.startswith("main@"):
            i = int(revision.split("@")[1])
            return d.main if i >= len(d.history) else d.history[i]
        num = None
        if revision.startswith("refs/pr/"):
            num = int(revision.split("/")[-1])
        else:
            for n in d.prs:
                if self._head(repo, n) == revision:
                    num = n
        if num is None:
            raise KeyError(revision)
        p = d.prs[num]
        return {**p.get("base", {}), **p["files"]}

    def _head(self, repo, num):
        p = self.ds[repo].prs[num]
        h = hashlib.sha1(json.dumps(sorted((k, hashlib.sha1(v).hexdigest()) for k, v in p["files"].items())).encode()).hexdigest()
        return h

    def repo_info(self, repo, repo_type=None, revision=None):
        d = self.ds[repo]
        if revision in (None, "main"):
            return SimpleNamespace(sha="main@" + str(len(d.history)))
        return SimpleNamespace(sha=self._head(repo, int(revision.split("/")[-1])))

    def list_repo_tree(self, repo, repo_type=None, revision=None, recursive=False):
        return [SimpleNamespace(path=k, size=len(v), blob_id=hashlib.sha1(v).hexdigest()) for k, v in self._files(repo, revision).items()]

    def get_repo_discussions(self, repo, **kw):
        return [SimpleNamespace(num=n, author=p["author"]) for n, p in self.ds[repo].prs.items() if p["status"] == "open"]

    def get_discussion_details(self, repo, num, **kw):
        return SimpleNamespace(events=[SimpleNamespace(content=c, author=a) for (n, a, c) in self.ds[repo].comments if n == num])

    def list_repo_files(self, repo, repo_type=None, revision=None):
        return list(self._files(repo, revision))

    def file_exists(self, repo, name, repo_type=None, revision=None):
        return name in self._files(repo, revision)

    def hf_hub_download(self, repo, name, repo_type=None, revision=None, local_dir=None):
        out = Path(local_dir or tempfile.mkdtemp()) / name.replace("/", "_")
        out.write_bytes(self._files(repo, revision)[name])
        return str(out)

    def comment_discussion(self, repo, num, body, repo_type=None):
        self.ds[repo].comments.append((num, BOT, body))

    def merge_pull_request(self, repo, num, repo_type=None, comment=None):
        d = self.ds[repo]
        d.main.update(d.prs[num]["files"])
        d.prs[num]["status"] = "merged"
        d.merged.append(num)

    def change_discussion_status(self, repo, num, status, repo_type=None, comment=None):
        self.ds[repo].prs[num]["status"] = status
        self.ds[repo].closed.append(num)

    def create_commit(self, repo, repo_type=None, operations=(), commit_message="", parent_commit=None):
        d = self.ds[repo]
        if parent_commit is not None and parent_commit != "main@" + str(len(d.history)):
            raise RuntimeError("409 parent commit is not the current head")
        d.history.append(dict(d.main))
        for op in operations:
            if op.kind == "add":
                d.main[op.path_in_repo] = op.data
            else:
                d.main.pop(op.path_in_repo, None)
        d.commits.append(commit_message)


class Op:
    def __init__(self, kind, path_in_repo, data=None):
        self.kind, self.path_in_repo, self.data = kind, path_in_repo, data


class FakeHubModule:
    def __init__(self, api):
        self.api = api

    def HfApi(self):
        return self.api

    def CommitOperationAdd(self, path_in_repo, path_or_fileobj):
        return Op("add", path_in_repo, path_or_fileobj)

    def CommitOperationDelete(self, path_in_repo):
        return Op("delete", path_in_repo)


def rows_of(d):
    return [json.loads(l) for l in d.main.get("runs.jsonl", b"").decode().splitlines() if l.strip()]


def retar(members):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for n, v in members.items():
            info = tarfile.TarInfo(n)
            info.size = len(v)
            tar.addfile(info, io.BytesIO(v))
    return buf.getvalue()


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.test = FakeDataset(hub.TEST)
        self.prod = FakeDataset(hub.PROD)
        self.test.main["runs.jsonl"] = b""
        self.prod.main["runs.jsonl"] = b""
        self.api = FakeApi(self.test, self.prod)
        self.fake = FakeHubModule(self.api)
        self.orig = hub._hub
        hub._hub = lambda: self.fake
        self.log = []
        self.registry = {}

    def tearDown(self):
        hub._hub = self.orig

    def bundle_bytes(self, run_id="test-abc", submitter="alice", key=None, tamper=False):
        path = self.tmp / (run_id + ".rbz")
        make_fixture(path, run_id=run_id, submitter=submitter, key=key)
        if not tamper:
            return path.read_bytes()
        members = bundle.read(path)
        r = json.loads(members["result.json"])
        r["metrics"]["c1_draftable_toks"] = 9999
        members["result.json"] = json.dumps(r).encode()
        return retar(members)

    def add_pr(self, d, num, run_id="test-abc", name=None, author="alice", **kw):
        d.prs[num] = {"status": "open", "author": author, "base": dict(d.main), "files": {name or "submissions/" + run_id + ".rbz": self.bundle_bytes(run_id, **kw)}}

    def run_bot(self, d):
        return hfbot.process_dataset(self.api, d.repo, log=self.log.append, registry=self.registry)

    def bodies(self, d):
        return [c for _, _, c in d.comments]


class BotTests(Base):
    def test_fixture_is_valid(self):
        path = self.tmp / "f.rbz"
        make_fixture(path, run_id="test-1")
        rep, result = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

    def test_committed_fixture_is_valid(self):
        path = Path(__file__).resolve().parents[1] / "fixtures" / "test-run.rbz"
        rep, result = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "valid")
        self.assertEqual(result["model_repo"], "receiptbench/test-fixture")

    def test_valid_pr_is_appended_then_merged_and_commented(self):
        self.add_pr(self.test, 1)
        self.run_bot(self.test)
        rows = rows_of(self.test)
        self.assertEqual([r["run_id"] for r in rows], ["test-abc"])
        self.assertEqual(rows[0]["cert_level"], "submitted")
        self.assertEqual(rows[0]["submitter"], "alice")
        self.assertNotIn("provenance", rows[0])
        self.assertIn(1, self.test.closed)
        self.assertIn("submissions/test-abc.rbz", self.test.main)
        self.assertTrue(any("accepted as Submitted" in c for c in self.bodies(self.test)))
        self.assertIn("alice", json.loads(self.test.main["keys.json"]))

    def test_idempotent_second_run(self):
        self.add_pr(self.test, 1)
        self.run_bot(self.test)
        self.test.prs[2] = {"status": "open", "author": "alice", "base": dict(self.test.main), "files": {"submissions/test-abc.rbz": b"other"}}
        self.run_bot(self.test)
        self.assertEqual(len(rows_of(self.test)), 1)

    def test_rerun_after_failed_merge_does_not_duplicate(self):
        self.add_pr(self.test, 1)
        orig = self.api.change_discussion_status
        self.api.change_discussion_status = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("close failed"))
        self.run_bot(self.test)
        self.api.change_discussion_status = orig
        self.run_bot(self.test)
        self.assertEqual(len(rows_of(self.test)), 1)
        self.assertIn(1, self.test.closed)
        self.assertEqual(sum("accepted" in c for c in self.bodies(self.test)), 1)

    def test_tampered_bundle_is_commented_not_merged_once(self):
        self.add_pr(self.test, 1, tamper=True)
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.merged, [])
        self.run_bot(self.test)
        self.assertEqual(len(self.test.comments), 1)

    def test_swapped_file_is_checked_again(self):
        self.add_pr(self.test, 1, tamper=True)
        self.run_bot(self.test)
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.add_pr(self.test, 2)
        self.run_bot(self.test)
        self.assertIn(2, self.test.closed)
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["test-abc"])

    def test_forged_marker_from_someone_else_is_ignored(self):
        self.add_pr(self.test, 1, tamper=True)
        data = self.test.prs[1]["files"]["submissions/test-abc.rbz"]
        sha = hashlib.sha256(data).hexdigest()
        head = self.api._head(self.test.repo, 1)
        self.test.comments.append((1, "mallory", hfbot.marker(hashlib.sha1(b"blob " + str(len(data)).encode() + data).hexdigest(), head, "rejected")))
        self.run_bot(self.test)
        self.assertEqual(sum(1 for _, a, _ in self.test.comments if a == BOT), 1)
        self.assertEqual(self.test.merged, [])

    def test_trusted_markers_need_bot_author(self):
        details = SimpleNamespace(events=[
            SimpleNamespace(author="mallory", content=hfbot.marker("a" * 40, "b" * 40, "rejected")),
            SimpleNamespace(author=BOT, content=hfbot.marker("c" * 40, "d" * 40, "accepted")),
        ])
        self.assertEqual(hfbot.trusted_markers(details, BOT), {("c" * 40, "d" * 40, "accepted")})

    def test_submitter_must_be_pr_author(self):
        self.add_pr(self.test, 1, submitter="alice", author="mallory")
        self.run_bot(self.test)
        self.assertEqual(self.test.merged, [])
        self.assertTrue(any("submitter must be the pull request author" in c for c in self.bodies(self.test)))

    def test_registry_key_mismatch_is_refused(self):
        self.registry = {"alice": {"someotherkey"}}
        self.add_pr(self.test, 1)
        self.run_bot(self.test)
        self.assertEqual(self.test.merged, [])
        self.assertTrue(any("key registry" in c for c in self.bodies(self.test)))

    def test_tofu_key_is_enforced_next_time(self):
        self.add_pr(self.test, 1, run_id="test-1")
        self.run_bot(self.test)
        self.add_pr(self.test, 2, run_id="test-2")
        self.run_bot(self.test)
        self.assertIn(1, self.test.closed)

    def test_pr_touching_other_files_is_refused(self):
        # N2: the bot never merges, so other files in the pull request are never applied to main.
        self.add_pr(self.test, 1)
        self.test.prs[1]["files"]["runs.jsonl"] = b'{"run_id": "fake"}\n'
        self.test.prs[1]["files"]["README.md"] = b"spam"
        self.run_bot(self.test)
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["test-abc"])
        self.assertNotIn("README.md", self.test.main)
        self.assertEqual(self.test.merged, [])

    def test_too_many_files_refused(self):
        files = {}
        for i in range(hfbot.MAX_FILES + 1):
            files["submissions/test-%d.rbz" % i] = self.bundle_bytes("test-%d" % i)
        self.test.prs[1] = {"status": "open", "author": "alice", "files": files}
        self.run_bot(self.test)
        self.assertEqual(self.test.merged, [])

    def test_wrong_file_name_is_refused(self):
        self.add_pr(self.test, 1, name="submissions/other.rbz")
        self.run_bot(self.test)
        self.assertEqual(self.test.merged, [])

    def test_fixture_refused_on_prod(self):
        self.add_pr(self.prod, 1)
        self.run_bot(self.prod)
        self.assertEqual(rows_of(self.prod), [])
        self.assertEqual(self.prod.merged, [])
        self.assertTrue(any("test fixtures only" in c for c in self.bodies(self.prod)))

    def test_dry_run_writes_nothing(self):
        self.add_pr(self.test, 1)
        hfbot.process_dataset(self.api, self.test.repo, dry_run=True, log=self.log.append, registry={})
        self.assertEqual(rows_of(self.test), [])
        self.assertEqual(self.test.comments, [])

    def test_markdown_is_escaped(self):
        out = hfbot.md("x](http://evil) <img src=x> **b**\n# h")
        self.assertNotIn("<img", out)
        self.assertNotIn("](", out)
        self.assertNotIn("\n", out)
        self.assertLessEqual(len(hfbot.md("a" * 999)), 200)


class AdminTests(Base):
    def setUp(self):
        super().setUp()
        row = {"run_id": "test-1", "cert_level": "submitted"}
        for d in (self.test, self.prod):
            d.main["runs.jsonl"] = hub.dump_rows([row, {"run_id": "keep"}])
            d.main["submissions/test-1.rbz"] = b"x"

    def run_cli(self, *argv):
        out = io.StringIO()
        with redirect_stdout(out), redirect_stderr(io.StringIO()):
            try:
                cli.main(list(argv))
                return 0, out.getvalue()
            except SystemExit as e:
                return e.code, out.getvalue()

    def test_delete_test_removes_row_and_bundle(self):
        code, out = self.run_cli("admin", "delete-test", "test-1")
        self.assertEqual(code, 0)
        self.assertEqual([r["run_id"] for r in rows_of(self.test)], ["keep"])
        self.assertNotIn("submissions/test-1.rbz", self.test.main)

    def test_delete_test_refuses_non_test_dataset(self):
        code, _ = self.run_cli("admin", "delete-test", "test-1", "--dataset", hub.PROD)
        self.assertNotEqual(code, 0)
        self.assertEqual(len(rows_of(self.prod)), 2)

    def test_delete_run_refuses_prod_without_flag(self):
        code, _ = self.run_cli("admin", "delete-run", "test-1", "--dataset", hub.PROD)
        self.assertNotEqual(code, 0)
        self.assertEqual(len(rows_of(self.prod)), 2)
        code, _ = self.run_cli("admin", "delete-run", "test-1", "--dataset", hub.PROD, "--yes-prod")
        self.assertEqual(code, 0)
        self.assertEqual(len(rows_of(self.prod)), 1)

    def test_delete_closes_open_pr(self):
        self.test.prs[5] = {"status": "open", "author": "a", "files": {"submissions/test-1.rbz": b"x"}}
        self.run_cli("admin", "delete-test", "test-1")
        self.assertEqual(self.test.closed, [5])

    def test_make_fixture(self):
        out = self.tmp / "f.rbz"
        code, text = self.run_cli("admin", "make-fixture", "--out", str(out), "--run-id", "test-x", "--submitter", "alice", "--key", str(self.tmp / "k.pem"))
        self.assertEqual(code, 0)
        self.assertIn("test-x", text)
        self.assertTrue(out.exists())


if __name__ == "__main__":
    unittest.main()
