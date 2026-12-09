import io
import os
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
        self.login_kwargs = []

    def get_token(self):
        return "cached" if self.logged_in else None

    def login(self, token=None, add_to_git_credential=True):
        self.logins += 1
        self.logged_in = True
        self.login_kwargs.append({"token": token, "add_to_git_credential": add_to_git_credential})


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
        with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.dict(os.environ, {"RECEIPTBENCH_CONSENT": "publish"}):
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

    def test_submit_logged_out_without_tty_uploads_nothing_and_never_uses_generic_oauth(self):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        path = self.tmp / "a.rbz"
        make_bundle(path, Ed25519PrivateKey.generate())
        fake = FakeHub(logged_in=False)
        env = {k: v for k, v in os.environ.items() if k != hub.OAUTH_CLIENT_ID_ENV}
        env["RECEIPTBENCH_CONSENT"] = "publish"
        with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.object(hub, "_device_login", return_value=None), \
                mock.patch.dict(os.environ, env, clear=True), mock.patch.object(sys.stdin, "isatty", return_value=False):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(fake.logins, 0)
        self.assertEqual(FakeApi.calls, [])

    def test_oauth_paste_fine_grained_token_fallback(self):
        fake = FakeHub(logged_in=False)
        env = {k: v for k, v in os.environ.items() if k != hub.OAUTH_CLIENT_ID_ENV}
        with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.object(hub, "_device_login", return_value=None), \
                mock.patch.dict(os.environ, env, clear=True), redirect_stderr(io.StringIO()) as err:
            hub.sign_in(interactive=True, ask_token=lambda: "hf_fine_grained_example")
        self.assertEqual(fake.login_kwargs, [{"token": "hf_fine_grained_example", "add_to_git_credential": False}])
        self.assertIn("tokenType=fineGrained", err.getvalue())
        self.assertIn("globalPermissions=discussion.write", err.getvalue())
        self.assertNotIn("repo.write", err.getvalue())

    def test_oauth_device_flow_uses_receiptbench_client_only(self):
        fake = FakeHub(logged_in=False)
        seen = []
        with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.dict(os.environ, {hub.OAUTH_CLIENT_ID_ENV: "abcd1234-5678"}), \
                mock.patch.object(hub, "_device_login", side_effect=lambda cid, out=None: seen.append(cid) or "oauth-token"):
            hub.sign_in(interactive=False)
        self.assertEqual(seen, ["abcd1234-5678"])
        self.assertEqual(fake.login_kwargs[0]["token"], "oauth-token")
        self.assertEqual(hub.oauth_client_id.__name__, "oauth_client_id")
        with mock.patch.dict(os.environ, {hub.OAUTH_CLIENT_ID_ENV: "bad id; rm -rf"}):
            self.assertEqual(hub.oauth_client_id(), "")

    def test_oauth_default_client_id_is_built_in_and_overridable(self):
        env = {k: v for k, v in os.environ.items() if k != hub.OAUTH_CLIENT_ID_ENV}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(hub.oauth_client_id(), "10aed10b-f177-43a4-a814-510db8882133")
            fake = FakeHub(logged_in=False)
            seen = []
            with mock.patch.object(hub, "_hub", return_value=fake), \
                    mock.patch.object(hub, "_device_login", side_effect=lambda cid, out=None: seen.append(cid) or "tok"):
                hub.sign_in(interactive=False)
            self.assertEqual(seen, ["10aed10b-f177-43a4-a814-510db8882133"])
        with mock.patch.dict(os.environ, {hub.OAUTH_CLIENT_ID_ENV: "  "}):
            self.assertEqual(hub.oauth_client_id(), hub.DEFAULT_OAUTH_CLIENT_ID)
        with mock.patch.dict(os.environ, {hub.OAUTH_CLIENT_ID_ENV: "my-own-app-1234"}):
            self.assertEqual(hub.oauth_client_id(), "my-own-app-1234")

    def test_device_flow_polls_until_token_and_never_prints_it(self):
        import types
        posts = []
        class R:
            def __init__(self, code, data): self.status_code, self._d = code, data
            def json(self): return self._d
            def raise_for_status(self): pass
        answers = iter([
            R(200, {"device_code": "DEVCODE", "user_code": "ABCD-EFGH", "verification_uri": "https://hf.co/oauth/device", "expires_in": 300}),
            R(400, {"error": "authorization_pending"}),
            R(200, {"access_token": "SECRET-TOKEN", "token_type": "bearer"}),
        ])
        def fake_post(url, data=None, timeout=None):
            posts.append((url, dict(data or {})))
            return next(answers)
        buf = io.StringIO()
        fake_httpx = types.SimpleNamespace(post=fake_post, HTTPError=OSError)
        with mock.patch.dict(sys.modules, {"httpx": fake_httpx}), mock.patch("time.sleep"):
            tok = hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=buf)
        self.assertEqual(tok, "SECRET-TOKEN")
        self.assertEqual(posts[0][0], "https://huggingface.co/oauth/device")
        self.assertEqual(posts[0][1], {"client_id": hub.DEFAULT_OAUTH_CLIENT_ID})
        self.assertEqual(posts[1][1]["grant_type"], "urn:ietf:params:oauth:grant-type:device_code")
        self.assertIn("ABCD-EFGH", buf.getvalue())
        self.assertNotIn("SECRET-TOKEN", buf.getvalue())
        self.assertNotIn("DEVCODE", buf.getvalue())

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

    def test_b6_yes_without_tty_needs_consent_env(self):
        path = self._bundle()
        env = {k: v for k, v in os.environ.items() if k != "RECEIPTBENCH_CONSENT"}
        with mock.patch.object(hub, "_hub", return_value=FakeHub(logged_in=True)), mock.patch.object(sys.stdin, "isatty", return_value=False), mock.patch.dict(os.environ, env, clear=True):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])
        with mock.patch.object(hub, "_hub", return_value=FakeHub(logged_in=True)), mock.patch.object(sys.stdin, "isatty", return_value=False), mock.patch.dict(os.environ, {"RECEIPTBENCH_CONSENT": "yes"}):
            code, _ = self.run_cli("submit", str(path), "--yes")
        self.assertNotEqual(code, 0)
        self.assertEqual(FakeApi.calls, [])

    def test_preview_includes_raw_files(self):
        members = bundle.read(self._bundle())
        text = cli.describe_upload(members)
        for name in members:
            if name.startswith("raw/"):
                self.assertIn("----- " + name + " -----", text)


if __name__ == "__main__":
    unittest.main()
