import json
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


def sign_in():
    hub = _hub()
    if hub.get_token():
        name = whoami()
        print(f"Using your saved Hugging Face sign-in: {name or 'unknown account'}. Run 'hf auth logout' first to use another account.", file=sys.stderr)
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
