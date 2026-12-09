import sys

DATASET = "receiptbench/results"
GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench#subdirectory=cli"


def _hub():
    try:
        import huggingface_hub
    except ImportError:
        sys.exit(f'Hugging Face support is missing. Run with: uvx --from "receiptbench[hub] @ {GIT_SOURCE}" receiptbench ...')
    return huggingface_hub


def sign_in():
    hub = _hub()
    if hub.get_token():
        return
    print("Sign in to Hugging Face to submit. Your browser will show a short code to approve.", file=sys.stderr)
    hub.login()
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
