import io
import os
import json
import sys
import tempfile
import unittest
import urllib.request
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
        hub._SESSION_TOKEN = None

    def tearDown(self):
        hub._SESSION_TOKEN = None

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
        self.assertIn("https://receiptbench.dev/submit?pr=7#status", out)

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
        self.assertEqual(fake.logins, 0, "the token must not be saved with hub.login()")
        self.assertEqual(hub._SESSION_TOKEN, "hf_fine_grained_example")
        self.assertIn("tokenType=fineGrained", err.getvalue())
        self.assertIn("repos=dataset:receiptbench/results&", err.getvalue())
        self.assertIn("repoPermissions=discussion.write", err.getvalue())
        self.assertNotIn("repo.write", err.getvalue())

    def test_oauth_device_flow_uses_receiptbench_client_only(self):
        fake = FakeHub(logged_in=False)
        seen = []
        with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.dict(os.environ, {hub.OAUTH_CLIENT_ID_ENV: "abcd1234-5678"}), \
                mock.patch.object(hub, "_device_login", side_effect=lambda cid, out=None: seen.append(cid) or "oauth-token"):
            hub.sign_in(interactive=False)
        self.assertEqual(seen, ["abcd1234-5678"])
        self.assertEqual(fake.logins, 0, "the token must not be saved with hub.login()")
        self.assertEqual(hub._SESSION_TOKEN, "oauth-token")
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

    def _fake_hub_http(self, answers):
        """Replaces urllib.request.urlopen with canned (status, json) answers and records the posts."""
        import io
        import urllib.error
        import urllib.request
        posts = []
        it = iter(answers)

        class Resp(io.BytesIO):
            def __init__(self, status, data):
                super().__init__(json.dumps(data).encode())
                self.status = status
            def __enter__(self): return self
            def __exit__(self, *a): return False

        def fake_urlopen(req, timeout=None):
            status, data = next(it)
            posts.append((req.full_url, dict(urllib.parse.parse_qsl(req.data.decode()))))
            if status >= 400:
                raise urllib.error.HTTPError(req.full_url, status, "err", {}, io.BytesIO(json.dumps(data).encode()))
            return Resp(status, data)
        return posts, mock.patch.object(hub._opener(), "open", side_effect=fake_urlopen)

    def test_device_flow_polls_until_token_and_never_prints_it(self):
        answers = [
            (200, {"device_code": "DEVCODE", "user_code": "ABCD-EFGH", "verification_uri": "https://hf.co/oauth/device", "expires_in": 300}),
            (400, {"error": "authorization_pending"}),
            (200, {"access_token": "SECRET-TOKEN", "token_type": "bearer", "scope": "openid profile write-discussions"}),
        ]
        posts, patch = self._fake_hub_http(answers)
        buf = io.StringIO()
        with patch, mock.patch("time.sleep"):
            tok = hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=buf)
        self.assertEqual(tok, "SECRET-TOKEN")
        self.assertEqual(posts[0][0], "https://huggingface.co/oauth/device")
        self.assertEqual(posts[0][1], {"client_id": hub.DEFAULT_OAUTH_CLIENT_ID, "scope": "openid profile write-discussions"})
        self.assertEqual(posts[1][1]["grant_type"], "urn:ietf:params:oauth:grant-type:device_code")
        self.assertIn("ABCD-EFGH", buf.getvalue())
        self.assertNotIn("SECRET-TOKEN", buf.getvalue())
        self.assertNotIn("DEVCODE", buf.getvalue())

    def test_device_flow_declined_or_expired_returns_none(self):
        for err in ("access_denied", "expired_token"):
            posts, patch = self._fake_hub_http([
                (200, {"device_code": "D", "user_code": "U", "verification_uri": "https://hf.co/oauth/device"}),
                (400, {"error": err}),
            ])
            with patch, mock.patch("time.sleep"):
                self.assertIsNone(hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=io.StringIO()))

    def test_device_flow_start_failure_says_what_failed_and_hides_codes(self):
        posts, patch = self._fake_hub_http([(400, {"error": "invalid_client", "device_code": "LEAKME"})])
        with patch:
            with self.assertRaises(hub.SignInError) as cm:
                hub._device_login("some-client-id", out=io.StringIO())
        msg = str(cm.exception)
        self.assertIn("HTTP 400", msg)
        self.assertIn("invalid_client", msg)
        self.assertNotIn("LEAKME", msg)

    def test_signin_reports_device_failure_reason_then_falls_back_to_paste(self):
        fake = FakeHub(logged_in=False)
        with mock.patch.object(hub, "_hub", return_value=fake), \
                mock.patch.object(hub, "_device_login", side_effect=hub.SignInError("Hugging Face did not start the device sign-in (HTTP 400, invalid_client)")), \
                redirect_stderr(io.StringIO()) as err:
            hub.sign_in(interactive=True, ask_token=lambda: "hf_fine_grained_example")
        self.assertIn("invalid_client", err.getvalue())
        self.assertIn("paste a token instead", err.getvalue())
        self.assertEqual(hub._SESSION_TOKEN, "hf_fine_grained_example")
        self.assertEqual(fake.logins, 0)

    def test_device_flow_does_not_import_httpx(self):
        import receiptbench.hub as h
        from pathlib import Path
        src = Path(h.__file__).read_text()
        self.assertNotIn("httpx", src)

    def test_token_with_extra_scopes_is_refused(self):
        for scope, refused in (("openid profile write-discussions", False), ("openid profile write-discussions write-repos", True),
                               ("profile manage-repos", True)):
            posts, patch = self._fake_hub_http([
                (200, {"device_code": "D", "user_code": "U", "verification_uri": "https://hf.co/oauth/device"}),
                (200, {"access_token": "TOK", "scope": scope}),
            ])
            with patch, mock.patch("time.sleep"):
                if refused:
                    with self.assertRaises(hub.SignInError) as cm:
                        hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=io.StringIO())
                    self.assertNotIn("TOK", str(cm.exception))
                else:
                    self.assertEqual(hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=io.StringIO()), "TOK")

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


class DeviceFlowHardeningTests(unittest.TestCase):
    def setUp(self):
        hub._SESSION_TOKEN = None

    def fake(self, answers):
        return SubmitTests._fake_hub_http(self, answers)

    DEV = (200, {"device_code": "D", "user_code": "U", "verification_uri": "https://hf.co/oauth/device", "interval": 5, "expires_in": 300})

    def login(self, answers, out=None):
        posts, patch = self.fake(answers)
        with patch, mock.patch("time.sleep") as sl:
            try:
                return hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=out or io.StringIO()), sl
            except hub.SignInError as e:
                return e, sl

    def test_prompt_shows_time_left_from_expires_in_and_org_choice(self):
        for expires, words in ((300, "You have 5 minutes"), (60, "You have 1 minute"), (600, "You have 10 minutes"), (45, "You have 45 seconds")):
            dev = (200, dict(self.DEV[1], expires_in=expires))
            buf = io.StringIO()
            self.login([dev, (200, {"access_token": "T", "scope": "openid profile write-discussions"})], out=buf)
            text = buf.getvalue()
            self.assertIn(words, text, expires)
            self.assertIn('pick "Do not grant access to any of your organizations", then click Authorize', text)
            self.assertIn("Authorize does nothing until that option is picked", text)
        self.assertEqual(hub._time_left(1), "You have 1 second")

    def test_opener_ignores_proxy_environment_and_redirects(self):
        handlers = hub._opener().handlers
        proxies = [h for h in handlers if isinstance(h, urllib.request.ProxyHandler)]
        self.assertEqual(proxies, [], "an empty ProxyHandler adds no proxy handler, so environment proxies are not used")
        redirects = [h for h in handlers if isinstance(h, urllib.request.HTTPRedirectHandler)]
        self.assertTrue(redirects)
        self.assertIsInstance(redirects[0], hub._NoRedirect)

    def test_scope_is_required_and_exact(self):
        ok = "openid profile write-discussions"
        cases = [
            (ok, True),
            ("write-discussions", True),
            ("openid  profile\twrite-discussions", True),
            (None, False),
            ("", False),
            (ok + " write-repos", False),
            ("openid profile write-discussions-extra", False),
            ("Openid profile write-discussions", False),
            (["openid"], False),
        ]
        for scope, good in cases:
            tok = {"access_token": "TOK"}
            if scope is not None:
                tok["scope"] = scope
            res, _ = self.login([self.DEV, (200, tok)])
            if good:
                self.assertEqual(res, "TOK", scope)
            else:
                self.assertIsInstance(res, hub.SignInError, scope)
                self.assertNotIn("TOK", str(res))

    def test_scope_error_text_is_sanitized_for_printing(self):
        res, _ = self.login([self.DEV, (200, {"access_token": "TOK", "scope": "openid evil\x1b[31m\nscope"})])
        self.assertIsInstance(res, hub.SignInError)
        self.assertNotIn("\x1b", str(res))
        self.assertNotIn("\n", str(res))

    def test_interval_is_clamped_between_5_and_60(self):
        self.assertEqual(hub._clamp_interval(1), 5)
        self.assertEqual(hub._clamp_interval(0), 5)
        self.assertEqual(hub._clamp_interval(30), 30)
        self.assertEqual(hub._clamp_interval(10**6), 60)
        self.assertEqual(hub._clamp_interval("bad"), 5)
        self.assertEqual(hub._clamp_interval(None), 5)
        dev = (200, dict(self.DEV[1], interval=1))
        _, sl = self.login([dev, (400, {"error": "authorization_pending"}), (200, {"access_token": "T", "scope": "openid"})])
        self.assertTrue(all(c.args[0] >= 5 for c in sl.call_args_list), sl.call_args_list)
        dev = (200, dict(self.DEV[1], interval=9999))
        _, sl = self.login([dev, (400, {"error": "slow_down"}), (200, {"access_token": "T", "scope": "openid"})])
        self.assertTrue(all(c.args[0] <= 60 for c in sl.call_args_list), sl.call_args_list)

    def test_polling_stops_on_unexpected_errors(self):
        for ans in ((400, {"error": "invalid_grant"}), (500, {"error": "server_error"}), (400, {}), (200, {"weird": 1})):
            res, _ = self.login([self.DEV, ans, (200, {"access_token": "LATE", "scope": "openid"})])
            self.assertIsInstance(res, hub.SignInError, ans)
        for err in ("expired_token", "access_denied"):
            res, _ = self.login([self.DEV, (400, {"error": err})])
            self.assertIsNone(res)

    def test_verification_url_must_be_hf_https_and_is_sanitized(self):
        for url, good in (("https://hf.co/oauth/device", True), ("https://huggingface.co/oauth/device", True),
                          ("http://hf.co/oauth/device", False), ("https://hf.co.evil.example/x", False),
                          ("https://evil.example/https://hf.co/", False), (None, False)):
            dev = (200, dict(self.DEV[1], verification_uri=url))
            buf = io.StringIO()
            res, _ = self.login([dev, (200, {"access_token": "T", "scope": "openid"})], out=buf)
            if good:
                self.assertEqual(res, "T", url)
            else:
                self.assertIsInstance(res, hub.SignInError, url)
                self.assertNotIn("evil", buf.getvalue())
        dev = (200, dict(self.DEV[1], verification_uri="https://hf.co/oauth/device\x1b[2J\nFAKE", user_code="AB\rCD"))
        buf = io.StringIO()
        self.login([dev, (200, {"access_token": "T", "scope": "openid"})], out=buf)
        self.assertNotIn("\x1b", buf.getvalue())
        self.assertNotIn("\nFAKE", buf.getvalue())
        self.assertNotIn("\r", buf.getvalue())

    def test_redirects_are_not_followed(self):
        import urllib.error
        handlers = [h for h in hub._opener().handlers if isinstance(h, urllib.request.HTTPRedirectHandler)]
        self.assertTrue(handlers)
        self.assertIsNone(handlers[0].redirect_request(None, None, 302, "Found", {}, "https://evil.example/"))
        # a 3xx from the device endpoint is reported as a failure, not followed
        def redirect(req, timeout=None):
            raise urllib.error.HTTPError(req.full_url, 302, "Found", {"Location": "https://evil.example/"}, io.BytesIO(b""))
        with mock.patch.object(hub._opener(), "open", side_effect=redirect):
            with self.assertRaises(hub.SignInError) as cm:
                hub._device_login(hub.DEFAULT_OAUTH_CLIENT_ID, out=io.StringIO())
        self.assertIn("HTTP 302", str(cm.exception))
