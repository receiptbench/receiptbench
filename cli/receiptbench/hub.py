import json
import re
import os
import sys
import urllib.parse
import urllib.request

from . import __version__

PROD = "receiptbench/results"
TEST = "receiptbench/results-test"
DATASET = PROD
RUNS = "runs.jsonl"
BUNDLE_DIFF_HEADER = re.compile(r"^diff --git [^\r\n]+ b/(submissions/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.rbz)\r?$", re.MULTILINE)
# A packaged CLI must suggest its own tag even while the website promotes an earlier release.
CLI_REF = "cli-v" + __version__
GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench@" + CLI_REF + "#subdirectory=cli"


def is_test_dataset(dataset):
    return dataset == TEST or dataset.endswith("-test")


def _hub():
    try:
        import huggingface_hub
    except ImportError:
        sys.exit(f'Hugging Face support is missing. Run with: uvx --from "receiptbench[hub] @ {GIT_SOURCE}" receiptbench ...')
    return huggingface_hub


# ReceiptBench's own Hugging Face OAuth app (public client, no secret, device-code flow, scopes openid profile
# write-discussions). Its client id is public. submit never uses the generic "Hugging Face CLI" OAuth client,
# whose consent screen asks for broad account access. Set RECEIPTBENCH_HF_OAUTH_CLIENT_ID to use another app.
DEFAULT_OAUTH_CLIENT_ID = "10aed10b-f177-43a4-a814-510db8882133"
OAUTH_CLIENT_ID_ENV = "RECEIPTBENCH_HF_OAUTH_CLIENT_ID"
# Prefills a fine-grained token limited to the two results datasets, with only "discussion.write" (open pull requests).
FINE_GRAINED_TOKEN_URL = (
    "https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=receiptbench-submit"
    "&repos=dataset:receiptbench/results&repos=dataset:receiptbench/results-test&repoPermissions=discussion.write"
)
OAUTH_SCOPES = "openid profile write-discussions"
ALLOWED_SCOPES = frozenset(OAUTH_SCOPES.split())

# The token obtained in this process. It is kept in memory only and passed explicitly to every Hub call;
# nothing is written to disk or to the git credential store.
_SESSION_TOKEN = None


def oauth_client_id():
    """The OAuth client id: the environment override if set (and well formed, else none), otherwise the built-in one."""
    raw = os.environ.get(OAUTH_CLIENT_ID_ENV)
    if raw is None or not raw.strip():
        return DEFAULT_OAUTH_CLIENT_ID
    cid = raw.strip()
    return cid if re.fullmatch(r"[A-Za-z0-9-]{8,64}", cid) else ""


OAUTH_BASE = "https://huggingface.co"


class SignInError(Exception):
    """A device-flow sign-in failed for a reason worth telling the user. The message never contains a token or code."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow redirects: a 3xx on the OAuth endpoints is an error, not a new destination."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER = None


def _opener():
    global _OPENER
    if _OPENER is None:
        _OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)
    return _OPENER


def _post_form(url, fields, timeout=30):
    """POST a form with the standard library, without following redirects. Returns (status, json_or_None).

    Network errors raise OSError. A 3xx response comes back as its status (urllib raises HTTPError for it).
    """
    import urllib.error
    if not url.startswith(OAUTH_BASE + "/"):
        raise ValueError("unexpected OAuth URL")
    req = urllib.request.Request(
        url,
        data=urllib.parse.urlencode(fields).encode("ascii"),
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        with _opener().open(req, timeout=timeout) as resp:
            status, body = resp.status, resp.read(64 * 1024)
    except urllib.error.HTTPError as e:
        try:
            body = e.read(64 * 1024)
        except OSError:
            body = b""
        status = e.code
    try:
        data = json.loads(body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        data = None
    return status, data if isinstance(data, dict) else None


def _printable(s):
    """Drop control characters (and anything that is not printable) from untrusted text before printing it."""
    return "".join(c for c in str(s) if c.isprintable())


def _scope_problem(scope):
    """None if the token response's scope field is present and lists only allowed scopes, else a printable reason.

    Strict: the field is required, it is split on whitespace, and every scope must be exactly one of
    {openid, profile, write-discussions}. Only the printed text is sanitized.
    """
    if not isinstance(scope, str) or not scope.split():
        return "the token response has no scope field"
    extra = sorted({s for s in scope.split() if s not in ALLOWED_SCOPES})
    if extra:
        return "Hugging Face returned a token with scopes ReceiptBench did not ask for (" + ", ".join(_printable(x)[:60] for x in extra[:5]) + ")"
    return None


def current_token():
    """The in-memory token from this process's sign-in, else a token the user already saved with the Hugging Face CLI (read only)."""
    if _SESSION_TOKEN:
        return _SESSION_TOKEN
    try:
        return _hub().get_token()
    except Exception:
        return None


def api():
    """An HfApi that uses the in-memory token when there is one."""
    hub = _hub()
    return hub.HfApi(token=_SESSION_TOKEN) if _SESSION_TOKEN else hub.HfApi()


VERIFICATION_PREFIXES = ("https://huggingface.co/", "https://hf.co/")
MIN_POLL_INTERVAL = 5
MAX_POLL_INTERVAL = 60


def _positive_int(v, default):
    try:
        n = int(v)
    except (TypeError, ValueError):
        return default
    return n if n > 0 else default


def _time_left(seconds):
    """Human wording for the device code lifetime from the server's expires_in."""
    if seconds < 60:
        return "You have " + str(seconds) + (" second" if seconds == 1 else " seconds")
    minutes = seconds // 60
    return "You have " + str(minutes) + (" minute" if minutes == 1 else " minutes")


def _clamp_interval(v):
    """Polling interval in seconds, kept between 5 and 60."""
    return max(MIN_POLL_INTERVAL, min(MAX_POLL_INTERVAL, _positive_int(v, MIN_POLL_INTERVAL)))


def _device_login(client_id, out=None):
    """OAuth device-code flow (RFC 8628) with the ReceiptBench OAuth app, using only the standard library.

    Returns an access token, or None if the user declined or the code expired. Raises SignInError when the
    request itself fails (network, HTTP error, unexpected response).
    """
    import time
    out = out or sys.stderr
    try:
        status, info = _post_form(OAUTH_BASE + "/oauth/device", {"client_id": client_id, "scope": OAUTH_SCOPES})
    except OSError as e:
        reason = getattr(e, "reason", None)
        raise SignInError("could not reach huggingface.co to start sign-in (" + type(reason or e).__name__ + ")") from None
    if status != 200 or not info or not info.get("device_code") or not info.get("user_code"):
        detail = ""
        if info and isinstance(info.get("error"), str) and re.fullmatch(r"[a-z_]{1,40}", info["error"]):
            detail = ", " + info["error"]
        raise SignInError(f"Hugging Face did not start the device sign-in (HTTP {status}{detail})")
    interval = _clamp_interval(info.get("interval"))
    expires_in = _positive_int(info.get("expires_in"), 900)
    deadline = time.monotonic() + expires_in
    verify = info.get("verification_uri_complete") or info.get("verification_uri")
    if not isinstance(verify, str) or not verify.startswith(VERIFICATION_PREFIXES):
        raise SignInError("Hugging Face returned an unexpected verification address, so sign-in was stopped")
    user_code = info.get("user_code")
    if not isinstance(user_code, str):
        raise SignInError("Hugging Face returned no sign-in code")
    print("To sign in to Hugging Face, open " + _printable(verify) + " and enter the code " + _printable(user_code), file=out)
    print("ReceiptBench asks only for: openid, profile, write-discussions (open a pull request on the results dataset).", file=out)
    print("On the Hugging Face screen, pick \"Do not grant access to any of your organizations\", then click Authorize. "
          "Authorize does nothing until that option is picked. " + _time_left(expires_in) + ".", file=out)
    time.sleep(interval)
    while time.monotonic() < deadline:
        try:
            status, data = _post_form(OAUTH_BASE + "/oauth/token", {
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                "device_code": info["device_code"],
                "client_id": client_id,
            })
        except OSError as e:
            reason = getattr(e, "reason", None)
            raise SignInError("could not reach huggingface.co while waiting for sign-in (" + type(reason or e).__name__ + ")") from None
        if not isinstance(data, dict):
            raise SignInError(f"Hugging Face sent an unreadable answer while waiting for sign-in (HTTP {status})")
        if isinstance(data.get("access_token"), str) and data["access_token"]:
            problem = _scope_problem(data.get("scope"))
            if problem:
                raise SignInError(problem + ", so the token was not used")
            return data["access_token"]
        err = data.get("error")
        if err == "authorization_pending":
            pass
        elif err == "slow_down":
            interval = _clamp_interval(interval + 5)
        else:
            # expired_token, access_denied, invalid_grant, ...: stop, do not keep polling.
            if isinstance(err, str) and err in ("expired_token", "access_denied"):
                return None
            shown = _printable(err)[:40] if isinstance(err, str) else "no error code"
            raise SignInError(f"Hugging Face refused the sign-in (HTTP {status}, {shown})")
        time.sleep(interval)
    return None

def sign_in(interactive=None, ask_token=None):
    """Sign in with least privilege.

    1. A saved Hugging Face token is reused (the account name is printed).
    2. The ReceiptBench OAuth app device-code flow (built-in client id, RECEIPTBENCH_HF_OAUTH_CLIENT_ID overrides it).
    3. Otherwise ask the user to paste a fine-grained token limited to the results datasets.
    The generic Hugging Face CLI OAuth client (broad scopes) is never used.
    """
    import getpass
    global _SESSION_TOKEN
    if current_token():
        name = whoami()
        print(f"Using your saved Hugging Face sign-in: {name or 'unknown account'}. Run 'hf auth logout' first to use another account.", file=sys.stderr)
        return
    interactive = sys.stdin.isatty() if interactive is None else interactive
    client_id = oauth_client_id()
    token = None
    if client_id:
        try:
            token = _device_login(client_id)
        except SignInError as e:
            print("Hugging Face browser sign-in failed: " + str(e) + ". You can paste a token instead.", file=sys.stderr)
        except Exception as e:
            print("Hugging Face browser sign-in failed (" + type(e).__name__ + "). You can paste a token instead.", file=sys.stderr)
    if not token:
        if not interactive:
            sys.exit("Not signed in to Hugging Face and there is no terminal to sign in. Nothing was uploaded.")
        print("Create a fine-grained token that can only open discussions and pull requests:", file=sys.stderr)
        print("  " + FINE_GRAINED_TOKEN_URL, file=sys.stderr)
        print("Leave everything off except 'Interact with discussions / open pull requests on behalf of the user', then paste the token.", file=sys.stderr)
        token = (ask_token or (lambda: getpass.getpass("Hugging Face fine-grained token (hidden): ")))().strip()
    if not token:
        sys.exit("Hugging Face sign-in did not finish. Nothing was uploaded.")
    _SESSION_TOKEN = token


def whoami():
    try:
        return api().whoami().get("name", "")
    except Exception:
        return ""


def open_submission_pr(path, run_id, message, dataset=DATASET):
    commit = api().upload_file(
        path_or_fileobj=str(path),
        path_in_repo=f"submissions/{run_id}.rbz",
        repo_id=dataset,
        repo_type="dataset",
        create_pr=True,
        commit_message=message,
    )
    return getattr(commit, "pr_url", None) or str(commit)


class DatasetRowsError(Exception):
    """The dataset index cannot safely be rewritten."""


class DiscussionDiffError(Exception):
    """The changed paths on a pull request could not be confirmed."""


def _discussion_files_diff(api, dataset, num):
    from huggingface_hub.utils import build_hf_headers, get_session, hf_raise_for_status

    # Older SDKs request an inline diff, but the Hub can return only a diff URL.
    # Build the canonical URL on the configured Hub so auth stays on that origin.
    repo = urllib.parse.quote(dataset, safe="/")
    url = f"{api.endpoint.rstrip('/')}/datasets/{repo}/discussions/{num}/files.diff"
    headers = build_hf_headers(token=api.token)
    response = get_session().get(url, headers=headers, timeout=15, follow_redirects=False)
    hf_raise_for_status(response)
    if response.headers.get("content-type", "").split(";", 1)[0] != "text/plain":
        raise DiscussionDiffError(f"PR #{num}: the Hub did not return a text diff")
    return response.text


def changed_submission_paths(api, dataset, num, details):
    """Return receipt paths changed by the PR itself. Callers must check that its head was stable."""
    diff = details.diff
    if diff is None:
        try:
            diff = _discussion_files_diff(api, dataset, num)
        except Exception as e:
            raise DiscussionDiffError(f"PR #{num}: unable to read the changed files ({type(e).__name__})") from e
    if not isinstance(diff, str) or (diff.strip() and not diff.startswith("diff --git ")):
        raise DiscussionDiffError(f"PR #{num}: unrecognized file diff")
    return set(BUNDLE_DIFF_HEADER.findall(diff))


def _invalid_json_constant(value):
    raise ValueError(f"{value} is not a JSON number")


def load_rows(api, dataset, revision="main"):
    if not api.file_exists(dataset, RUNS, repo_type="dataset", revision=revision):
        return []
    path = api.hf_hub_download(dataset, RUNS, repo_type="dataset", revision=revision)
    rows = []
    with open(path, "rb") as f:
        for n, line in enumerate(f, start=1):
            line = line.strip()
            if line:
                try:
                    row = json.loads(line.decode("utf-8"), parse_constant=_invalid_json_constant)
                except (ValueError, RecursionError) as e:
                    raise DatasetRowsError(f"{dataset}/{RUNS} line {n} is not valid UTF-8 JSON") from e
                if not isinstance(row, dict):
                    raise DatasetRowsError(f"{dataset}/{RUNS} line {n} must be a JSON object")
                rows.append(row)
    return rows


def dump_rows(rows):
    return "".join(json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n" for r in rows).encode()
