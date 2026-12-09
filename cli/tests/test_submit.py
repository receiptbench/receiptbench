import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

from receiptbench import bundle, cli, hub

from test_bundle import make_bundle


class FakeCommit:
    pr_url = "https://huggingface.co/datasets/receiptbench/results/discussions/7"


class FakeApi:
    calls = []

    def upload_file(self, **kwargs):
        FakeApi.calls.append(kwargs)
        return FakeCommit()

    def whoami(self):
        return {"name": "alice"}


class FakeHub:
    HfApi = FakeApi

    def __init__(self, logged_in):
        self.logged_in = logged_in
        self.logins = 0

    def get_token(self):
        return "cached" if self.logged_in else None

    def login(self):
        self.logins += 1
        self.logged_in = True


class SubmitTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        FakeApi.calls = []

    def run_cli(self, *argv):
        out = io.StringIO()
        with redirect_stdout(out), redirect_stderr(io.StringIO()):
            try:
                cli.main(list(argv))
                code = 0
            except SystemExit as e:
                code = e.code
        return code, out.getvalue()

    def test_submit_opens_pr_with_cached_login(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "a.rbz"
        make_bundle(path, Ed25519PrivateKey.generate())
        fake = FakeHub(logged_in=True)
        with mock.patch.object(hub, "_hub", return_value=fake):
            code, out = self.run_cli("submit", str(path), "--yes")
        self.assertEqual(code, 0)
        self.assertEqual(fake.logins, 0)
        self.assertEqual(len(FakeApi.calls), 1)
        call = FakeApi.calls[0]
        self.assertTrue(call["create_pr"])
        self.assertEqual(call["repo_id"], "receiptbench/results")
        self.assertEqual(call["repo_type"], "dataset")
        self.assertTrue(call["path_in_repo"].startswith("submissions/"))
        self.assertIn("discussions/7", out)

    def test_submit_signs_in_when_logged_out(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "a.rbz"
        make_bundle(path, Ed25519PrivateKey.generate())
        fake = FakeHub(logged_in=False)
        with mock.patch.object(hub, "_hub", return_value=fake):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertEqual(code, 0)
        self.assertEqual(fake.logins, 1)
        self.assertEqual(len(FakeApi.calls), 1)

    def test_tampered_bundle_is_not_uploaded(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "a.rbz"
        make_bundle(path, Ed25519PrivateKey.generate())
        members = bundle.read(path)
        r = json.loads(members["result.json"])
        r["submitter"] = "mallory"
        members["result.json"] = json.dumps(r).encode()
        import tarfile
        with tarfile.open(path, "w:gz") as t:
            for name, data in members.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                t.addfile(info, io.BytesIO(data))
        fake = FakeHub(logged_in=True)
        with mock.patch.object(hub, "_hub", return_value=fake):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])

    def test_dry_run_bundle_is_not_uploaded(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "a.rbz"
        make_bundle(path, Ed25519PrivateKey.generate(), dry_run=True)
        fake = FakeHub(logged_in=True)
        with mock.patch.object(hub, "_hub", return_value=fake):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])

    def test_check_never_signs_in_or_uploads(self):
        key = bundle.keygen(self.tmp / "k")
        b = self.tmp / "b.rbz"
        make_bundle(b, key)
        fake = FakeHub(logged_in=False)
        with mock.patch.object(hub, "_hub", return_value=fake):
            code, out = self.run_cli("submit", str(b), "--check")
        self.assertEqual(code, 0)
        self.assertIn("Check only", out)
        self.assertEqual(FakeApi.calls, [])
        self.assertEqual(fake.logins, 0)


    def _bundle(self, submitter=None):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "b.rbz"
        make_bundle(path, Ed25519PrivateKey.generate())
        if submitter is not None:
            members = bundle.read(path)
            r = json.loads(members["result.json"])
            r["submitter"] = submitter
            members["result.json"] = json.dumps(r).encode()
            path = self.tmp / "c.rbz"
            import tarfile
            with tarfile.open(path, "w:gz") as tar:
                for k, v in members.items():
                    info = tarfile.TarInfo(k)
                    info.size = len(v)
                    tar.addfile(info, io.BytesIO(v))
        return path

    def test_no_terminal_and_no_yes_uploads_nothing(self):
        path = self._bundle()
        with mock.patch.object(hub, "_hub", return_value=FakeHub(logged_in=True)), mock.patch.object(sys.stdin, "isatty", return_value=False):
            code, out = self.run_cli("submit", str(path))
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])
        self.assertIn("result.json", out)

    def test_preview_shows_exact_upload_and_no_declines(self):
        path = self._bundle()
        members = bundle.read(path)
        with self.assertRaises(SystemExit):
            with redirect_stdout(io.StringIO()) as out:
                cli.confirm_upload(members, hub.TEST, ask=lambda q: "n", interactive=True)
        text = out.getvalue()
        for name in members:
            self.assertIn(name, text)
        self.assertIn(members["result.json"].decode(), text)
        with redirect_stdout(io.StringIO()):
            cli.confirm_upload(members, hub.TEST, ask=lambda q: "y", interactive=True)

    def test_submitter_must_match_signed_in_user(self):
        path = self._bundle(submitter="mallory")
        with mock.patch.object(hub, "_hub", return_value=FakeHub(logged_in=True)):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])

    def test_run_submit_refuses_free_text_submitter(self):
        with mock.patch.object(hub, "_hub", return_value=FakeHub(logged_in=True)):
            code, _ = self.run_cli("run", "--base-url", "http://127.0.0.1:9", "--model-repo", "x/y", "--revision", "0" * 40, "--engine", "vllm", "--quant", "fp8", "--submit", "--submitter", "mallory", "--yes")
        self.assertIn("does not match", str(code))
        self.assertEqual(FakeApi.calls, [])


if __name__ == "__main__":
    unittest.main()
