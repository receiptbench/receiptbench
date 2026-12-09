import json
import re
import os
import sys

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
FINE_GRAINED_TOKEN_URL = (
    "https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=receiptbench-submit"
    "&globalPermissions=discussion.write"
)


def oauth_client_id():
    """The OAuth client id: the environment override if set (and well formed, else none), otherwise the built-in one."""
    raw = os.environ.get(OAUTH_CLIENT_ID_ENV)
    if raw is None or not raw.strip():
        return DEFAULT_OAUTH_CLIENT_ID
    cid = raw.strip()
    return cid if re.fullmatch(r"[A-Za-z0-9-]{8,64}", cid) else ""


def _device_login(client_id, out=None):
    """OAuth device-code flow (RFC 8628) with the ReceiptBench OAuth app. Returns an access token or None."""
    import time
    import httpx
    out = out or sys.stderr
    base = "https://huggingface.co"
    r = httpx.post(base + "/oauth/device", data={"client_id": client_id}, timeout=30)
    r.raise_for_status()
    info = r.json()
    interval = int(info.get("interval") or 5)
    deadline = time.monotonic() + int(info.get("expires_in") or 900)
    print("To sign in to Hugging Face, open " + str(info.get("verification_uri_complete") or info.get("verification_uri"))
          + " and enter the code " + str(info.get("user_code")), file=out)
    print("ReceiptBench asks only for: openid, profile, write-discussions (open a pull request on the results dataset).", file=out)
    while time.monotonic() < deadline:
        data = None
        try:
            resp = httpx.post(base + "/oauth/token", data={
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                "device_code": info["device_code"],
                "client_id": client_id,
            }, timeout=30)
            if resp.status_code < 500:
                data = resp.json()
        except (httpx.HTTPError, ValueError):
            pass
        if isinstance(data, dict):
            if data.get("access_token"):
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
    hub = _hub()
    if hub.get_token():
        name = whoami()
        print(f"Using your saved Hugging Face sign-in: {name or 'unknown account'}. Run 'hf auth logout' first to use another account.", file=sys.stderr)
        return
    interactive = sys.stdin.isatty() if interactive is None else interactive
    client_id = oauth_client_id()
    token = None
    if client_id:
        try:
            token = _device_login(client_id)
        except Exception as e:
            print(f"Hugging Face sign-in failed ({type(e).__name__}).", file=sys.stderr)
    if not token:
        if not interactive:
            sys.exit("Not signed in to Hugging Face and there is no terminal to sign in. Nothing was uploaded.")
        print("Create a fine-grained token that can only open discussions and pull requests:", file=sys.stderr)
        print("  " + FINE_GRAINED_TOKEN_URL, file=sys.stderr)
        print("Leave everything off except 'Interact with discussions / open pull requests on behalf of the user', then paste the token.", file=sys.stderr)
        token = (ask_token or (lambda: getpass.getpass("Hugging Face fine-grained token (hidden): ")))().strip()
    if not token:
        sys.exit("Hugging Face sign-in did not finish. Nothing was uploaded.")
    hub.login(token=token, add_to_git_credential=False)
    if not hub.get_token():
        sys.exit("Hugging Face sign-in did not finish. Nothing was uploaded.")


def whoami():
    hub = _hub()
    try:
        return hub.HfApi().whoami().get("name", "")
    except Exception:
        return ""


def open_submission_pr(path, run_id, message, dataset=DATASET):
    hub = _hub()
    commit = hub.HfApi().upload_file(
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
