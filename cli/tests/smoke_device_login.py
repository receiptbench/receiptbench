"""Mocked device-login smoke test for a clean install of receiptbench[hub].

Run from outside the repo (so the installed package is used), with no network:
    python cli/tests/smoke_device_login.py
It checks that sign-in works without httpx, that the device request asks for the three scopes, that a token
with other scopes is refused, and that the token stays in memory (hub.login is never called).
"""
import io
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from unittest import mock

from receiptbench import hub

posts = []
token_scope = ["openid profile write-discussions"]


class Resp(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def fake_urlopen(req, timeout=None):
    fields = dict(urllib.parse.parse_qsl(req.data.decode()))
    posts.append((req.full_url, fields))
    if req.full_url.endswith("/oauth/device"):
        return Resp(json.dumps({"device_code": "DEV", "user_code": "ABCD-EFGH", "verification_uri": "https://hf.co/oauth/device", "expires_in": 300}).encode())
    body = {"access_token": "SMOKE-TOKEN", "token_type": "bearer"}
    if token_scope[0] is not None:
        body["scope"] = token_scope[0]
    return Resp(json.dumps(body).encode())


class NoLoginHub:
    def __init__(self):
        self.logins = 0

    def get_token(self):
        return None

    def login(self, *a, **k):
        self.logins += 1
        raise AssertionError("hub.login must not be called")

    def HfApi(self, token=None):
        return None


def main():
    hub._SESSION_TOKEN = None
    out = io.StringIO()
    with mock.patch.object(urllib.request, "urlopen", side_effect=fake_urlopen), mock.patch("time.sleep"):
        tok = hub._device_login(hub.oauth_client_id(), out=out)
    assert tok == "SMOKE-TOKEN", "device login did not return the token"
    assert posts[0][1].get("scope") == "openid profile write-discussions", posts[0][1]
    assert "SMOKE-TOKEN" not in out.getvalue() and "DEV" not in out.getvalue().replace("ABCD-EFGH", "")

    token_scope[0] = "openid profile write-discussions write-repos"
    with mock.patch.object(urllib.request, "urlopen", side_effect=fake_urlopen), mock.patch("time.sleep"):
        try:
            hub._device_login(hub.oauth_client_id(), out=io.StringIO())
        except hub.SignInError as e:
            assert "write-repos" in str(e)
        else:
            raise AssertionError("a token with extra scopes was accepted")

    fake = NoLoginHub()
    with mock.patch.object(hub, "_hub", return_value=fake), mock.patch.object(hub, "_device_login", return_value="MEM-TOKEN"):
        hub.sign_in(interactive=False)
    assert hub._SESSION_TOKEN == "MEM-TOKEN" and fake.logins == 0
    hub._SESSION_TOKEN = None
    print("device-login smoke test passed (installed from:", hub.__file__ + ")")


if __name__ == "__main__":
    main()

