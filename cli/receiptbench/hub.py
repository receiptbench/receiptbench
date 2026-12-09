import json
import re
import os
import sys
import urllib.parse

PROD = "receiptbench/results"
TEST = "receiptbench/results-test"
DATASET = PROD
RUNS = "runs.jsonl"
# The one place to bump the CLI version people install. Must be a tag or a full commit SHA, never a branch.
CLI_REF = "cli-v0.1.0"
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


def _post_form(url, fields, timeout=30):
    """POST a form with the standard library. Returns (status, json_or_None). Network errors raise OSError."""
    import urllib.error
    import urllib.request
    if not url.startswith(OAUTH_BASE + "/"):
        raise ValueError("unexpected OAuth URL")
    req = urllib.request.Request(
        url,
        data=urllib.parse.urlencode(fields).encode("ascii"),
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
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


def _extra_scopes(scope):
    """Scopes in the token response that are not in ALLOWED_SCOPES. A missing scope field means the request was granted as asked."""
    if not isinstance(scope, str):
        return []
    return sorted({s for s in scope.split() if s not in ALLOWED_SCOPES and re.fullmatch(r"[A-Za-z0-9_.:-]{1,60}", s)})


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
    interval = int(info.get("interval") or 5)
    deadline = time.monotonic() + int(info.get("expires_in") or 900)
    print("To sign in to Hugging Face, open " + str(info.get("verification_uri_complete") or info.get("verification_uri"))
          + " and enter the code " + str(info.get("user_code")), file=out)
    print("ReceiptBench asks only for: openid, profile, write-discussions (open a pull request on the results dataset).", file=out)
    time.sleep(interval)
    while time.monotonic() < deadline:
        data = None
        try:
            status, data = _post_form(OAUTH_BASE + "/oauth/token", {
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                "device_code": info["device_code"],
                "client_id": client_id,
            })
            if status >= 500:
                data = None
        except OSError:
            data = None
        if isinstance(data, dict):
            if isinstance(data.get("access_token"), str) and data["access_token"]:
                extra = _extra_scopes(data.get("scope"))
                if extra:
                    raise SignInError("Hugging Face returned a token with scopes ReceiptBench did not ask for (" + ", ".join(extra) + "), so it was not used")
                return data["access_token"]
            err = data.get("error")
            if err == "slow_down":
                interval += 5
            elif err in ("expired_token", "access_denied"):
                return None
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


def load_rows(api, dataset, revision="main"):
    if not api.file_exists(dataset, RUNS, repo_type="dataset", revision=revision):
        return []
    path = api.hf_hub_download(dataset, RUNS, repo_type="dataset", revision=revision)
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    return rows


def dump_rows(rows):
    return "".join(json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n" for r in rows).encode()
