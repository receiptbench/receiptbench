"""Submission bot.

For every open pull request on a results dataset:
  1. read the pull request head commit and refuse it unless it only adds submissions/<run_id>.rbz files
     (at most MAX_FILES, each at most MAX_BYTES),
  2. download each bundle at that exact commit and validate it,
  3. require the bundle submitter to be the pull request author, and the signing key to match the
     key registry (repo registry/keys.json, else trust on first use recorded in the dataset keys.json),
  4. if everything passes, append one row per bundle to runs.jsonl on main with cert_level "submitted",
     then merge the pull request if its head has not moved,
  5. comment the result.

Idempotent: a run_id already in runs.jsonl is not appended again. A result comment carries a marker
with the bundle sha256 and the pull request head commit, and only markers posted by the bot account
count, so a swapped file or a forged marker is checked again.
"""
import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from . import bundle, hub
from .fixture import is_fixture
from .util import sha256_bytes
from .validate import validate_members

MARK = "<!-- receiptbench-bot "
DROP = ("provenance", "retokenized", "dry_run")
MAX_FILES = 5
MAX_BYTES = 50 * 1024 * 1024
KEYS = "keys.json"
SUBMISSION = re.compile(r"^submissions/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.rbz$")


def _now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def md(s, limit=200):
    """Make untrusted text safe inside markdown: one line, escaped, capped."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()[:limit]
    s = s.replace("<", "&lt;").replace(">", "&gt;")
    return re.sub(r"([\\`*_\[\]()#|!~{}+\-.])", r"\\\1", s)


def marker(sha, head):
    return MARK + "sha256:" + sha + " head:" + head + " -->"


def comment(report, name, outcome, sha="", head=""):
    level = report.level if report else "rejected"
    lines = [marker(sha, head), "**ReceiptBench bot: " + md(outcome) + "** for " + md(name) + " (checks: " + md(level) + ")", ""]
    for c in (report.checks if report else []):
        note = (" (" + md(c["note"]) + ")") if c["note"] and not c["ok"] else ""
        lines.append(("- [x] " if c["ok"] else "- [ ] ") + md(c["label"]) + note)
    return "\n".join(lines)


def row_from(result, name, sha, pr_num, author):
    row = {k: v for k, v in result.items() if k not in DROP}
    row["submitter"] = author
    row["cert_level"] = "submitted"
    row["bundle_path"] = name
    row["bundle_sha256"] = sha
    row["pr"] = pr_num
    row["accepted_at"] = _now()
    return row


def _name(x):
    if isinstance(x, str):
        return x
    return getattr(x, "name", None) or ""


def trusted_markers(details, bot):
    """Markers in comments written by the bot account only."""
    out = set()
    for e in getattr(details, "events", []) or []:
        if _name(getattr(e, "author", None)).lower() != bot.lower():
            continue
        content = getattr(e, "content", None) or ""
        for m in re.finditer(re.escape(MARK) + r"sha256:([0-9a-f]{64}) head:([0-9a-f]+) -->", content):
            out.add((m.group(1), m.group(2)))
    return out


def load_registry(path=None):
    """Maintainer-pinned keys from the repo: {"users": {"hf-username": ["key-id", ...]}}."""
    p = Path(path or os.environ.get("RECEIPTBENCH_KEYS") or "registry/keys.json")
    try:
        data = json.loads(p.read_text())
    except (OSError, ValueError):
        return {}
    return {u.lower(): set(k) for u, k in (data.get("users") or {}).items()}


def load_tofu(api, dataset):
    if not api.file_exists(dataset, KEYS, repo_type="dataset"):
        return {}
    try:
        with open(api.hf_hub_download(dataset, KEYS, repo_type="dataset"), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return {u.lower(): list(k) for u, k in data.items()}


def key_check(user, key, pinned, tofu):
    """Returns (ok, note, first_use)."""
    u = user.lower()
    known = pinned.get(u) or set(tofu.get(u, []))
    if known:
        return (key in known, "" if key in known else "signing key " + key[:12] + " is not registered to " + user, False)
    return True, "first key seen for " + user + ", recorded (trust on first use)", True


def tree(api, dataset, revision):
    return {f.path: f for f in api.list_repo_tree(dataset, repo_type="dataset", revision=revision, recursive=True) if getattr(f, "size", None) is not None}


def process_dataset(api, dataset, dry_run=False, log=print, registry=None):
    hubmod = hub._hub()
    try:
        prs = list(api.get_repo_discussions(dataset, repo_type="dataset", discussion_type="pull_request", discussion_status="open"))
    except Exception as e:
        log(json.dumps({"dataset": dataset, "error": "cannot list pull requests: " + type(e).__name__}))
        return []
    bot = api.whoami().get("name", "")
    pinned = load_registry() if registry is None else registry
    tofu = load_tofu(api, dataset)
    rows = hub.load_rows(api, dataset)
    known = {r.get("run_id") for r in rows}
    main_tree = tree(api, dataset, "main")
    actions = []
    for pr in prs:
        rev = "refs/pr/" + str(pr.num)
        head = api.repo_info(dataset, repo_type="dataset", revision=rev).sha
        details = api.get_discussion_details(dataset, pr.num, repo_type="dataset")
        seen = trusted_markers(details, bot)
        author = _name(getattr(pr, "author", None))
        pr_tree = tree(api, dataset, head)
        changed = sorted(p for p, f in pr_tree.items() if p not in main_tree or getattr(main_tree[p], "blob_id", None) != getattr(f, "blob_id", None))
        removed = sorted(p for p in main_tree if p not in pr_tree)
        names = [p for p in changed if SUBMISSION.match(p)]
        problems = []
        if not changed:
            continue
        if removed or len(names) != len(changed):
            problems.append("a submission may only add files named submissions/<run_id>.rbz")
        if len(names) > MAX_FILES:
            problems.append("at most " + str(MAX_FILES) + " bundles per pull request")
        big = [p for p in names if pr_tree[p].size > MAX_BYTES]
        if big:
            problems.append("bundles must be under " + str(MAX_BYTES // (1024 * 1024)) + " MB")
        comments, new_rows, new_keys, ok = [], [], {}, not problems
        if problems:
            comments.append(("", comment(None, "pull request #" + str(pr.num), "not accepted, " + "; ".join(problems), "0" * 64, head)))
        else:
            for name in names:
                report, result, sha = None, None, "0" * 64
                with tempfile.TemporaryDirectory() as tmp:
                    try:
                        path = api.hf_hub_download(dataset, name, repo_type="dataset", revision=head, local_dir=tmp)
                        with open(path, "rb") as fh:
                            sha = sha256_bytes(fh.read())
                        report, result = validate_members(bundle.read(path))
                    except Exception as e:
                        log(json.dumps({"dataset": dataset, "pr": pr.num, "file": name, "error": type(e).__name__}))
                outcome = None
                if not report or report.level != "valid" or not result:
                    outcome = "not accepted, fix the failed checks and push again"
                elif name != "submissions/" + str(result.get("run_id")) + ".rbz":
                    outcome = "not accepted, the file must be named submissions/<run_id>.rbz"
                elif is_fixture(result) and not hub.is_test_dataset(dataset):
                    outcome = "not accepted, test fixtures only go to the test dataset"
                elif (result.get("submitter") or "").strip().lower() != author.lower() or not author:
                    outcome = "not accepted, the bundle submitter must be the pull request author"
                if outcome is None:
                    kok, knote, first = key_check(author, result.get("signer_key_id") or "", pinned, {**tofu, **new_keys})
                    report.add("integrity", "Signing key registered to the submitter", kok, knote)
                    if not kok:
                        outcome = "not accepted, the signing key does not match the key registry"
                    elif first:
                        new_keys.setdefault(author.lower(), []).append(result["signer_key_id"])
                if outcome:
                    ok = False
                    comments.append(((sha, head), comment(report, name, outcome, sha, head)))
                else:
                    if result["run_id"] not in known:
                        new_rows.append(row_from(result, name, sha, pr.num, author))
                    comments.append(((sha, head), comment(report, name, "accepted as Submitted", sha, head)))
        action = {"dataset": dataset, "pr": pr.num, "files": names, "accepted": ok, "new_rows": [r["run_id"] for r in new_rows]}
        actions.append(action)
        log(json.dumps(action))
        if dry_run:
            continue
        if ok and api.repo_info(dataset, repo_type="dataset", revision=rev).sha != head:
            log(json.dumps({"dataset": dataset, "pr": pr.num, "skipped": "head moved during checks"}))
            continue
        if ok and (new_rows or new_keys):
            ops = []
            if new_rows:
                rows = rows + new_rows
                ops.append(hubmod.CommitOperationAdd(path_in_repo=hub.RUNS, path_or_fileobj=hub.dump_rows(rows)))
            if new_keys:
                for u, ks in new_keys.items():
                    tofu[u] = sorted(set(tofu.get(u, [])) | set(ks))
                ops.append(hubmod.CommitOperationAdd(path_in_repo=KEYS, path_or_fileobj=(json.dumps(tofu, indent=2, sort_keys=True) + "\n").encode()))
            api.create_commit(dataset, repo_type="dataset", operations=ops, commit_message="Add " + str(len(new_rows)) + " submitted run(s) from PR #" + str(pr.num))
            known.update(r["run_id"] for r in new_rows)
        for key, body in comments:
            if key == "" or key not in seen:
                if key == "" and ("0" * 64, head) in seen:
                    continue
                api.comment_discussion(dataset, pr.num, body, repo_type="dataset")
        if ok:
            api.merge_pull_request(dataset, pr.num, repo_type="dataset", comment="Merged by the ReceiptBench bot. The run now shows on the site as Submitted.")
            main_tree = tree(api, dataset, "main")
    return actions


def main(argv=None):
    p = argparse.ArgumentParser(prog="receiptbench-bot")
    p.add_argument("--dataset", action="append", help="dataset id, repeatable (default: both results datasets)")
    p.add_argument("--dry-run", action="store_true", help="print what would happen, write nothing")
    args = p.parse_args(argv)
    datasets = args.dataset or (os.environ.get("RECEIPTBENCH_DATASETS") or hub.PROD + " " + hub.TEST).split()
    api = hub._hub().HfApi()
    for d in datasets:
        process_dataset(api, d, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
