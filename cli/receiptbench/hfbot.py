"""Submission bot.

For every open pull request on a results dataset, oldest first:
  1. enforce limits: at most MAX_PRS_PER_RUN pull requests per run, at most MAX_OPEN_PER_AUTHOR open
     pull requests per author (newer extras are closed), skip a pull request after MAX_ERRORS
     consecutive errors on the same head,
  2. look only at submissions/<run_id>.rbz files changed by the pull request and present in its head.
     Other paths in the pull request are never applied, because the bot never
     merges the pull request: it commits the verified bundle bytes and an allowlisted row to main
     itself, then closes the pull request,
  3. before downloading, check the trusted bot marker against the file's blob id and the head, so a
     pull request that was already decided is not downloaded again,
  4. validate the bundle, require the submitter to be the pull request author, a uuid4 run_id (test-*
     only on the test dataset), a signing key that matches the key registry (repo registry/keys.json,
     else trust on first use recorded in the dataset keys.json), that the run_id and path are not
     already on main, that the raw data is not copied from an existing row, and that the declared
     model repo and revision exist on the Hub,
  5. commit to main with parent_commit = the main commit that was read, so a concurrent change makes
     the commit fail instead of racing. Retry against a new snapshot on a conflict. The same commit
     publishes the signed bundle, ranks its row as Harness-valid, and records the first-use key,
  6. comment the outcome and close the pull request. If feedback fails, reconcile it from the published row.

Errors on one pull request are logged and the next one is processed. The process exits non-zero at
the end if any pull request errored.
"""
import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import bundle, evidence, hub, lineage, metrics, rows
from .fixture import is_fixture
from .util import sha256_bytes
from .validate import validate_members

MARK = "<!-- receiptbench-bot "
STATE = "<!-- receiptbench-state "
MAX_FILES = 1
MAX_BYTES = 50 * 1024 * 1024
MAX_PRS_PER_RUN = 20
MAX_OPEN_PER_AUTHOR = 2
MAX_ERRORS = 3
MAX_COMMIT_ATTEMPTS = 3
QUEUE_WARNING = timedelta(hours=1)
MAX_FUTURE = timedelta(days=1)
KEYS = "keys.json"
OBJECT_ID = re.compile(r"[0-9a-f]{40}(?:[0-9a-f]{24})?")
MD_SPECIAL = "([\\\\" + chr(96) + "*_\\[\\]()#|!~{}+\\-.])"


def _now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def md(s, limit=200):
    """Make untrusted text safe inside markdown: one line, escaped, capped."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()[:limit]
    s = s.replace("<", "&lt;").replace(">", "&gt;")
    return re.sub(MD_SPECIAL, r"\\\1", s)


def marker(blob, head, decision):
    return MARK + "blob:" + blob + " head:" + head + " decision:" + decision + " -->"


def comment(report, name, outcome, blob="", head="", decision="rejected", receipt_url=None):
    level = report.level if report else decision
    lines = [marker(blob, head, decision), "**ReceiptBench bot: " + md(outcome) + "** for " + md(name) + " (checks: " + md(level) + ")", ""]
    if receipt_url:
        lines.extend(["[Open your receipt](" + receipt_url + ")", ""])
    for c in (report.checks if report else []):
        show_note = bool(c["note"]) and (not c["ok"] or "flagged over 5%" in str(c["note"]))
        note = (" (" + md(c["note"]) + ")") if show_note else ""
        lines.append(("- [x] " if c["ok"] else "- [ ] ") + md(c["label"]) + note)
    return "\n".join(lines)


def _name(x):
    if isinstance(x, str):
        return x
    return getattr(x, "name", None) or ""


def _bot_comments(details, bot):
    for e in getattr(details, "events", []) or []:
        if _name(getattr(e, "author", None)).lower() == bot.lower() and bot:
            yield getattr(e, "content", None) or ""


def trusted_markers(details, bot):
    """(blob, head, decision) markers in comments written by the bot account only."""
    out = set()
    for content in _bot_comments(details, bot):
        for m in re.finditer(re.escape(MARK) + r"blob:([0-9a-f]{40,64}) head:([0-9a-f]+) decision:(accepted|rejected) -->", content):
            out.add((m.group(1), m.group(2), m.group(3)))
    return out


def error_count(details, bot, head):
    """Consecutive errors recorded by the bot for this head (latest state comment wins)."""
    n = 0
    for content in _bot_comments(details, bot):
        for m in re.finditer(re.escape(STATE) + r"errors:(\d+) head:([0-9a-f]+) -->", content):
            n = int(m.group(1)) if m.group(2) == head else 0
    return n


def state_comment(n, head):
    return STATE + "errors:" + str(n) + " head:" + head + " -->\nReceiptBench bot: internal error while processing this pull request (" + str(n) + " in a row)."


class KeysError(Exception):
    """A keys file exists but cannot be read. Fail closed."""


class WriteConflict(Exception):
    """A concurrent write invalidated the dataset snapshot."""


def load_registry(path=None):
    """Maintainer-pinned keys from the repo: {"users": {"hf-username": ["key-id", ...]}}. Missing file: {}. Invalid: KeysError."""
    p = Path(path or os.environ.get("RECEIPTBENCH_KEYS") or "registry/keys.json")
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text())
        users = data.get("users") or {}
        if not isinstance(users, dict):
            raise ValueError("users must be an object")
        return {u.lower(): set(k) for u, k in users.items()}
    except (OSError, ValueError, AttributeError, TypeError) as e:
        raise KeysError("registry " + str(p) + " is unreadable: " + type(e).__name__)


def load_tofu(api, dataset, revision="main"):
    """Trust-on-first-use keys from the dataset. Missing file: {}. Invalid: KeysError (fail closed, N8)."""
    if not api.file_exists(dataset, KEYS, repo_type="dataset", revision=revision):
        return {}
    path = api.hf_hub_download(dataset, KEYS, repo_type="dataset", revision=revision)
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            raise ValueError("keys.json must be an object")
        out = {}
        for u, k in data.items():
            if not isinstance(k, list) or not all(isinstance(x, str) for x in k):
                raise ValueError("keys.json values must be lists of key ids")
            out[u.lower()] = list(k)
        return out
    except (OSError, ValueError) as e:
        raise KeysError("dataset keys.json is unreadable: " + type(e).__name__)


def key_check(user, key, pinned, tofu):
    """Returns (ok, note, first_use)."""
    u = user.lower()
    known = pinned.get(u) or set(tofu.get(u, []))
    if known:
        return (key in known, "" if key in known else "signing key " + key[:12] + " is not registered to " + user, False)
    return True, "first key seen for " + user + ", recorded (trust on first use)", True


def tree(api, dataset, revision):
    return {f.path: f for f in api.list_repo_tree(dataset, repo_type="dataset", revision=revision, recursive=True) if getattr(f, "size", None) is not None}


def blob_of(entry):
    """Content id of a tree entry: the LFS sha256 when the file is in LFS, else the git blob id."""
    lfs = getattr(entry, "lfs", None)
    if lfs is not None:
        sha = lfs.get("sha256") if isinstance(lfs, dict) else getattr(lfs, "sha256", None)
        if sha:
            return sha
    return getattr(entry, "blob_id", "") or ""


def main_sha(api, dataset):
    return api.repo_info(dataset, repo_type="dataset", revision="main").sha


def hub_model_exists(api, repo, revision):
    """Return the pinned model info, or False for an inaccessible model. Other errors propagate."""
    try:
        return api.model_info(repo, revision=revision)
    except Exception as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        if status in (401, 403, 404) or type(e).__name__ in ("RepositoryNotFoundError", "RevisionNotFoundError", "EntryNotFoundError", "GatedRepoError"):
            return False
        raise


def _future(iso):
    try:
        t = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return False
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return t > datetime.now(timezone.utc) + MAX_FUTURE


def _csv_hashes(h):
    """Byte hashes and parsed-row hashes of the raw CSV files (keys ending in .csv, including "parsed:...csv")."""
    return {v for k, v in (h or {}).items() if isinstance(k, str) and k.endswith(".csv") and isinstance(v, str)}


def _http_status(e):
    return getattr(getattr(e, "response", None), "status_code", None) or getattr(e, "code", None)


def is_transient_error(e):
    """True for errors that say nothing about the bundle: network trouble, timeouts, HTTP 429 and 5xx.

    Hugging Face's HTTP errors (HfHubHTTPError) are OSError subclasses, so an HTTP status decides first.
    """
    status = _http_status(e)
    if isinstance(status, int):
        return status == 429 or status >= 500
    if isinstance(e, (OSError, TimeoutError)):
        return True
    mod = type(e).__module__ or ""
    return mod.split(".")[0] in ("httpx", "httpx2", "httpcore", "requests", "urllib3")


def _evaluate(api, dataset, pr, head, author, names, pr_tree, main_tree, rows_main, pinned, tofu, new_keys, model_exists):
    """Validate the candidate bundles of one pull request.

    Parse and validation errors reject and close the pull request. Transient errors (network, timeout, HTTP 429
    and 5xx) are re-raised to process_dataset, which stops the run with an error exit without recording a strike
    or closing anything, so the next scheduled run retries and a hiccup on the Hub never rejects a legitimate submission.
    """
    try:
        return _evaluate_bundles(api, dataset, pr, head, author, names, pr_tree, main_tree, rows_main, pinned, tofu, new_keys, model_exists)
    except Exception as e:
        if is_transient_error(e) or _http_status(e) in (401, 403):
            raise
        outcome = "not accepted, the bundle could not be checked (" + type(e).__name__ + ")"
        return False, [(("", head), comment(None, "pull request #" + str(pr.num), outcome, "", head, "rejected"))], []


def _evaluate_bundles(api, dataset, pr, head, author, names, pr_tree, main_tree, rows_main, pinned, tofu, new_keys, model_exists):
    """Validate the candidate bundles of one pull request. Returns (ok, comments, accepted list)."""
    test_ds = hub.is_test_dataset(dataset)
    known_ids = {r.get("run_id") for r in rows_main}
    existing_csv = set()
    for r in rows_main:
        existing_csv |= _csv_hashes(r.get("raw_sha256"))
    comments, accepted, ok = [], [], True
    for name in names:
        entry = pr_tree[name]
        blob = blob_of(entry)
        report, result, members, sha, data = None, None, None, "", b""
        outcome = None
        if entry.size > MAX_BYTES:
            outcome = "not accepted, bundles must be under " + str(MAX_BYTES // (1024 * 1024)) + " MB"
        else:
            with tempfile.TemporaryDirectory() as tmp:
                path = api.hf_hub_download(dataset, name, repo_type="dataset", revision=head, local_dir=tmp)
                data = Path(path).read_bytes()
                sha = sha256_bytes(data)
                try:
                    members = bundle.read(path)
                except Exception as e:
                    outcome = "not accepted, the bundle could not be read (" + md(str(e), 120) + ")"
            if outcome is None:
                report, result = validate_members(members)
        if outcome is None and (not report or report.level != "valid" or not result):
            outcome = "not accepted, fix the failed checks and push again"
        if outcome is None:
            try:
                rows.check_result_size(members)
            except rows.RowError as e:
                outcome = "not accepted, " + str(e)
        run_id = result.get("run_id") if isinstance(result, dict) else None
        if outcome is None and is_fixture(result) and not test_ds:
            outcome = "not accepted, test fixtures only go to the test dataset"
        if outcome is None and name != "submissions/" + str(run_id) + ".rbz":
            outcome = "not accepted, the file must be named submissions/<run_id>.rbz"
        if outcome is None and not rows.run_id_ok(run_id, test_ds):
            outcome = "not accepted, run_id must be a uuid4" + (" (or test-* on the test dataset)" if test_ds else "")
        if outcome is None and (name in main_tree or run_id in known_ids):
            outcome = "not accepted, this run_id is already on the dataset; a submission can never replace an existing run"
        if outcome is None and ((result.get("submitter") or "").strip().lower() != author.lower() or not author):
            outcome = "not accepted, the bundle submitter must be the pull request author"
        row = None
        if outcome is None:
            try:
                row = rows.build_row(result, name, sha, pr.num, author, _now())
            except rows.RowError as e:
                outcome = "not accepted, " + str(e)
        if outcome is None and _future(row["submitted_at"]):
            outcome = "not accepted, submitted_at is in the future"
        if outcome is None:
            rh = rows.raw_hashes(members)
            if not (is_fixture(result) and test_ds) and _csv_hashes(rh) & existing_csv:
                outcome = "not accepted, the raw benchmark data is identical to a run already on the dataset"
            row["raw_sha256"] = rh
            # Independently reconstruct thermal/heat-soak summary from signed raw CSVs + clock snapshots.
            csv_rows = []
            for n, v in sorted(members.items()):
                if n.startswith("raw/") and n.endswith(".csv"):
                    try:
                        csv_rows.extend(metrics.parse_csv(v.decode("utf-8-sig")))
                    except Exception:
                        pass
            detail = evidence.project(members, csv_rows)
            if detail:
                row["evidence"] = detail
            if csv_rows:
                try:
                    cb = json.loads(members["provenance/clocks_before.json"]) if "provenance/clocks_before.json" in members else None
                except Exception:
                    cb = None
                try:
                    ca = json.loads(members["provenance/clocks_after.json"]) if "provenance/clocks_after.json" in members else None
                except Exception:
                    ca = None
                thermal_clean = rows.sanitize_thermal(metrics.summarize_thermal(csv_rows, cb, ca))
                if thermal_clean is not None:
                    row["thermal"] = thermal_clean
            try:
                manifest_fmt = json.loads(members[bundle.MANIFEST]).get("format")
            except Exception:
                manifest_fmt = None
            rows.attach_bundle2_fields(row, members, result, manifest_fmt, csv_rows)
        if outcome is None:
            kok, knote, first = key_check(author, result.get("signer_key_id") or "", pinned, {**tofu, **new_keys})
            report.add("integrity", "Signing key registered to the submitter", kok, knote)
            if not kok:
                outcome = "not accepted, the signing key does not match the key registry"
            elif first:
                new_keys.setdefault(author.lower(), []).append(result["signer_key_id"])
        if outcome is None and not (is_fixture(result) and test_ds):
            info = model_exists(api, row["model_repo"], row["model_revision"])
            exists = bool(info)
            report.add("rank", "Declared model repo and revision exist on the Hub", exists)
            if not exists:
                outcome = "not accepted, the declared model repo and revision do not exist on the Hub"
            else:
                lineage.corroborate(row, info)
        if outcome:
            ok = False
            comments.append(((blob, head), comment(report, name, outcome, blob, head, "rejected")))
        else:
            row["cert_level"] = report.level
            row["submission_head"] = head
            row["submission_blob"] = blob
            accepted.append({"name": name, "data": data, "row": row, "blob": blob})
            comments.append(((blob, head), _published_comment(report, dataset, row, blob, head)))
    return ok, comments, accepted


def _published_comment(report, dataset, row, blob, head):
    name = row["bundle_path"]
    run_id = row["run_id"]
    if row.get("hidden"):
        outcome, url = "the dataset contains this receipt, which is hidden from public rankings", None
    elif dataset == hub.PROD:
        outcome = ("published to the leaderboard as Harness-valid" if row.get("cert_level") in ("valid", "verified", "reference")
                   else "accepted into the dataset as Submitted")
        url = "https://receiptbench.dev/run/" + run_id
    else:
        outcome = "published on the " + dataset + " dataset"
        url = "https://huggingface.co/datasets/" + dataset + "/blob/main/" + name
    return comment(report, name, outcome, blob, head, "accepted", receipt_url=url)


def _report_queue(dataset, prs, closed, feedback_pending, stats, dry_run, log):
    still_open = [p for p in prs if p.num not in closed]
    pending = [p for p in still_open if p.num not in feedback_pending]
    oldest = min((p.created_at for p in pending if isinstance(getattr(p, "created_at", None), datetime)), default=None)
    age = datetime.now(timezone.utc) - oldest if oldest else None
    tracked = {
        "dataset": dataset, "dry_run": dry_run, "open_at_start": len(prs),
        "still_open": len(still_open), "awaiting_publication": len(pending), "feedback_pending": len(feedback_pending),
        "published": stats["published"], "previously_published": stats["previously_published"], "errors": stats["errors"],
    }
    if age is not None:
        tracked["oldest_open_minutes"] = max(0, int(age.total_seconds() // 60))
        if age >= QUEUE_WARNING and not dry_run:
            log(f"::warning::{dataset} has a submission open for {tracked['oldest_open_minutes']} minutes.")
    log(json.dumps(tracked))
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        mode = " (dry run)" if dry_run else ""
        oldest_line = f"- Oldest pending submission: {tracked['oldest_open_minutes']} minutes\n" if age is not None else ""
        with open(summary_path, "a", encoding="utf-8") as f:
            f.write(f"### `{dataset}`{mode}\n\n- Open at start: {len(prs)}\n- Still open: {len(still_open)}\n"
                    f"- Awaiting publication: {len(pending)}\n- Published this pass: {stats['published']}\n"
                    f"- Previously published: {stats['previously_published']}\n"
                    f"- Published with feedback pending: {len(feedback_pending)}\n"
                    f"- Processing errors: {stats['errors']}\n{oldest_line}\n")


def process_dataset(api, dataset, dry_run=False, log=print, registry=None, model_exists=None):
    hubmod = hub._hub()
    model_exists = model_exists or hub_model_exists
    stats = {"errors": 0, "published": 0, "previously_published": 0}
    try:
        prs = list(api.get_repo_discussions(dataset, repo_type="dataset", discussion_type="pull_request", discussion_status="open"))
        bot = api.whoami().get("name", "")
        pinned = load_registry() if registry is None else registry
    except Exception as e:
        log(json.dumps({"dataset": dataset, "error": "cannot start: " + type(e).__name__ + ": " + str(e)[:200]}))
        return [{"dataset": dataset, "errors": 1}]
    prs.sort(key=lambda p: p.num)
    closed, feedback_pending = set(), set()
    per_author, kept = {}, []
    for pr in prs:
        a = _name(getattr(pr, "author", None)).lower()
        per_author[a] = per_author.get(a, 0) + 1
        if a and per_author[a] > MAX_OPEN_PER_AUTHOR:
            log(json.dumps({"dataset": dataset, "pr": pr.num, "closed": "more than " + str(MAX_OPEN_PER_AUTHOR) + " open pull requests from this author"}))
            if not dry_run:
                try:
                    api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                                 comment="Closed by the ReceiptBench bot: at most " + str(MAX_OPEN_PER_AUTHOR) + " open submission pull requests per author, with one bundle per PR. Close or correct your older PRs, then try again.")
                    closed.add(pr.num)
                except Exception as e:
                    stats["errors"] += 1
                    log(json.dumps({"dataset": dataset, "pr": pr.num, "error": type(e).__name__}))
            continue
        kept.append(pr)
    actions = []
    evaluated = 0
    deferred = 0
    served = set()
    attempted = 0
    for pr in kept:
        if evaluated >= MAX_PRS_PER_RUN:
            deferred += 1
            continue
        author = _name(getattr(pr, "author", None)).lower()
        if author and author in served:
            # At most one pull request per author per pass (oldest first), so one author cannot fill the 20 slots.
            deferred += 1
            log(json.dumps({"dataset": dataset, "pr": pr.num, "deferred": "another pull request from this author was handled in this pass"}))
            continue
        try:
            action = _process_pr(api, hubmod, dataset, pr, bot, pinned, dry_run, log, model_exists)
            actions.append(action)
            if action.get("closed"):
                closed.add(pr.num)
            if action.get("feedback_pending"):
                feedback_pending.add(pr.num)
                stats["errors"] += 1
            stats["published"] += bool(action.get("published"))
            stats["previously_published"] += bool(action.get("previously_published"))
            attempted += 1
            if action.get("evaluated"):
                if author:
                    served.add(author)
                evaluated += 1
        except Exception as e:
            stats["errors"] += 1
            log(json.dumps({"dataset": dataset, "pr": pr.num, "error": type(e).__name__ + ": " + str(e)[:200]}))
            if isinstance(e, (KeysError, hub.DatasetRowsError)):
                attempted += 1
                log(json.dumps({"dataset": dataset, "pr": pr.num, "deferred": "dataset data invalid; strike count unchanged"}))
                break
            if isinstance(e, (WriteConflict, hub.DiscussionDiffError)):
                attempted += 1
                log(json.dumps({"dataset": dataset, "pr": pr.num, "deferred": "dataset changed or PR diff unavailable; strike count unchanged"}))
                continue
            if _http_status(e) in (401, 403):
                log(json.dumps({"dataset": dataset, "pr": pr.num, "deferred": "bot lacks dataset access; strike count unchanged"}))
                break
            if is_transient_error(e):
                # A Hub or network hiccup says nothing about the bundle: no strike, no close. Defer this pull request
                # (it stays open for the next scheduled run) and carry on with the rest of the pass.
                stats["transient"] = stats.get("transient", 0) + 1
                log(json.dumps({"dataset": dataset, "pr": pr.num, "deferred": "transient Hub error; pull request left open, strike count unchanged"}))
                continue
            attempted += 1
            if not dry_run:
                if _record_error(api, dataset, pr, bot, log):
                    closed.add(pr.num)
    if deferred:
        log(json.dumps({"dataset": dataset, "deferred": deferred}))
    _report_queue(dataset, prs, closed, feedback_pending, stats, dry_run, log)
    if stats["errors"]:
        t = stats.get("transient", 0)
        summary = {"dataset": dataset, "errors": stats["errors"], "transient": t}
        # Every pull request this dataset actually tried hit a transient error: the Hub is likely down, so stop early.
        if t and attempted == 0:
            summary["all_transient"] = 1
        actions.append(summary)
    return actions


def _record_error(api, dataset, pr, bot, log):
    """Count one more error for this pull request head; close it once it reaches MAX_ERRORS."""
    try:
        head = api.repo_info(dataset, repo_type="dataset", revision="refs/pr/" + str(pr.num)).sha
        details = api.get_discussion_details(dataset, pr.num, repo_type="dataset")
        n = error_count(details, bot, head) + 1
        api.comment_discussion(dataset, pr.num, state_comment(n, head), repo_type="dataset")
        if n >= MAX_ERRORS:
            api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                         comment="Closed by the ReceiptBench bot after " + str(n) + " internal errors in a row while processing this pull request. This does not mean your bundle was rejected; ask a maintainer to reopen it.")
            log(json.dumps({"dataset": dataset, "pr": pr.num, "closed": "errored " + str(n) + " times"}))
            return True
    except Exception:
        pass
    return False


def _process_pr(api, hubmod, dataset, pr, bot, pinned, dry_run, log, model_exists):
    for attempt in range(1, MAX_COMMIT_ATTEMPTS + 1):
        try:
            return _process_pr_snapshot(api, hubmod, dataset, pr, bot, pinned, dry_run, log, model_exists)
        except WriteConflict:
            if attempt == MAX_COMMIT_ATTEMPTS:
                raise
            log(json.dumps({"dataset": dataset, "pr": pr.num, "retry": "dataset main changed", "attempt": attempt + 1}))


def _finish_publication(api, dataset, pr, head, seen, comments, action, log):
    action = dict(action)
    try:
        current_head = api.repo_info(dataset, repo_type="dataset", revision="refs/pr/" + str(pr.num)).sha
        moved = current_head != head
        suffix = "\n\nThis receipt is for the validated revision. Open a fresh submission PR for your latest changes." if moved else ""
        for (blob, comment_head), body in comments:
            if (blob, comment_head, "accepted") not in seen:
                api.comment_discussion(dataset, pr.num, body + suffix, repo_type="dataset")
        api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                     comment="Closed by the ReceiptBench bot after publication. See the result above.")
        action["closed"] = True
    except Exception as e:
        action.update(feedback_pending=True, feedback_error=type(e).__name__)
    log(json.dumps(action))
    return action


def _process_pr_snapshot(api, hubmod, dataset, pr, bot, pinned, dry_run, log, model_exists):
    rev = "refs/pr/" + str(pr.num)
    head = api.repo_info(dataset, repo_type="dataset", revision=rev).sha
    details = api.get_discussion_details(dataset, pr.num, repo_type="dataset")
    if details.status != "open":
        return {"dataset": dataset, "pr": pr.num, "skipped": "PR is no longer open", "evaluated": False, "closed": True}
    author = _name(getattr(pr, "author", None))
    seen = trusted_markers(details, bot)
    m_sha = main_sha(api, dataset)
    main_tree = tree(api, dataset, m_sha)
    pr_tree = tree(api, dataset, head)
    rows_main = hub.load_rows(api, dataset, revision=m_sha)
    for row in rows_main:
        if row.get("pr") != pr.num or _name(row.get("submitter")).lower() != author.lower():
            continue
        name, run_id = row.get("bundle_path"), row.get("run_id")
        if not rows.run_id_ok(run_id, hub.is_test_dataset(dataset)) or name != f"submissions/{run_id}.rbz":
            continue
        if name not in main_tree:
            continue
        published_head, blob = row.get("submission_head"), row.get("submission_blob")
        if not all(isinstance(oid, str) and OBJECT_ID.fullmatch(oid) for oid in (published_head, blob)):
            # Older rows don't have the accepted head and blob. Recover only when the PR still has those bundle bytes.
            blob = blob_of(pr_tree.get(name))
            if not blob or blob != blob_of(main_tree[name]):
                continue
            published_head = head
        comments = [((blob, published_head), _published_comment(None, dataset, row, blob, published_head))]
        action = {"dataset": dataset, "pr": pr.num, "previously_published": True, "evaluated": False}
        if dry_run:
            return action
        return _finish_publication(api, dataset, pr, published_head, seen, comments, action, log)
    if any(decision == "accepted" for _, _, decision in seen):
        if not dry_run:
            api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                         comment="Closed by the ReceiptBench bot. This pull request previously published a receipt. See the earlier result.")
        return {"dataset": dataset, "pr": pr.num, "previously_published": True, "evaluated": False, "closed": not dry_run}
    errs = error_count(details, bot, head)
    if errs >= MAX_ERRORS:
        log(json.dumps({"dataset": dataset, "pr": pr.num, "closed": "errored " + str(errs) + " times on this head"}))
        if not dry_run:
            api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                         comment="Closed by the ReceiptBench bot after " + str(errs) + " internal errors in a row while processing this version. This does not mean your bundle was rejected; ask a maintainer to reopen it.")
        return {"dataset": dataset, "pr": pr.num, "skipped": "too many errors", "evaluated": False, "closed": not dry_run}
    changed = hub.changed_submission_paths(api, dataset, pr.num, details)
    if api.repo_info(dataset, repo_type="dataset", revision=rev).sha != head:
        return {"dataset": dataset, "pr": pr.num, "skipped": "head moved during diff retrieval", "evaluated": False}
    names = sorted(changed & pr_tree.keys())
    if not names:
        if not dry_run:
            api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                         comment="Closed by the ReceiptBench bot: this pull request does not add or update a receipt bundle. Submit one .rbz under submissions/ in a new pull request.")
        return {"dataset": dataset, "pr": pr.num, "skipped": "no changed bundle", "evaluated": False, "closed": not dry_run}
    decided = [(blob_of(pr_tree[n]), head) for n in names]
    if all((b, h, "rejected") in seen for b, h in decided):
        log(json.dumps({"dataset": dataset, "pr": pr.num, "skipped": "already rejected at this head"}))
        if not dry_run:
            api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                         comment="Closed by the ReceiptBench bot: already rejected. Open a new pull request with a fixed bundle.")
        return {"dataset": dataset, "pr": pr.num, "skipped": "already rejected", "evaluated": False, "closed": not dry_run}
    problems = []
    if len(names) > MAX_FILES:
        problems.append("one bundle per pull request")
    tofu = load_tofu(api, dataset, revision=m_sha)
    new_keys = {}
    if problems:
        ok, accepted = False, []
        comments = [(("", head), comment(None, "pull request #" + str(pr.num), "not accepted, " + "; ".join(problems), "", head, "rejected"))]
    else:
        ok, comments, accepted = _evaluate(api, dataset, pr, head, author, names, pr_tree, main_tree, rows_main, pinned, tofu, new_keys, model_exists)
    action = {"dataset": dataset, "pr": pr.num, "files": names, "accepted": ok, "evaluated": True, "new_rows": [a["row"]["run_id"] for a in accepted]}
    if dry_run:
        log(json.dumps({**action, "dry_run": True}))
        return action
    if api.get_discussion_details(dataset, pr.num, repo_type="dataset").status != "open":
        action = {"dataset": dataset, "pr": pr.num, "evaluated": True, "skipped": "PR closed during checks", "closed": True}
        log(json.dumps(action))
        return action
    if api.repo_info(dataset, repo_type="dataset", revision=rev).sha != head:
        action = {"dataset": dataset, "pr": pr.num, "evaluated": True, "skipped": "head moved during checks"}
        log(json.dumps(action))
        return action
    if ok and accepted:
        ops = []
        for a in accepted:
            if a["name"] in main_tree:
                raise RuntimeError("refusing to overwrite " + a["name"])
            ops.append(hubmod.CommitOperationAdd(path_in_repo=a["name"], path_or_fileobj=a["data"]))
        ops.append(hubmod.CommitOperationAdd(path_in_repo=hub.RUNS, path_or_fileobj=hub.dump_rows(rows_main + [a["row"] for a in accepted])))
        if new_keys:
            for u, ks in new_keys.items():
                tofu[u] = sorted(set(tofu.get(u, [])) | set(ks))
            ops.append(hubmod.CommitOperationAdd(path_in_repo=KEYS, path_or_fileobj=(json.dumps(tofu, indent=2, sort_keys=True) + "\n").encode()))
        try:
            api.create_commit(dataset, repo_type="dataset", operations=ops, parent_commit=m_sha,
                              commit_message="Publish Harness-valid run from PR #" + str(pr.num))
        except Exception as e:
            if _http_status(e) in (409, 412):
                raise WriteConflict("dataset main changed during publication") from e
            raise
        return _finish_publication(api, dataset, pr, head, seen, comments, {**action, "published": True}, log)
    for key, body in comments:
        if (key[0], key[1], "rejected") not in seen:
            api.comment_discussion(dataset, pr.num, body, repo_type="dataset")
    api.change_discussion_status(dataset, pr.num, "closed", repo_type="dataset",
                                 comment="Closed by the ReceiptBench bot: not accepted. Open a new pull request with a fixed bundle.")
    action["closed"] = True
    log(json.dumps(action))
    return action


DATASET_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")


def main(argv=None):
    p = argparse.ArgumentParser(prog="receiptbench-bot")
    p.add_argument("--dataset", action="append", help="dataset id, repeatable (default: both results datasets)")
    p.add_argument("--dry-run", action="store_true", help="print what would happen, write nothing")
    args = p.parse_args(argv)
    datasets = args.dataset or [d for d in (os.environ.get("RECEIPTBENCH_DATASETS") or hub.PROD + " " + hub.TEST).split() if d]
    bad = [d for d in datasets if not DATASET_RE.match(d)]
    if bad:
        sys.exit("invalid dataset id")
    api = hub._hub().HfApi()
    errors = 0
    for d in datasets:
        stop = False
        for a in process_dataset(api, d, dry_run=args.dry_run):
            errors += a.get("errors", 0)
            stop = stop or bool(a.get("all_transient"))
        if stop:
            break
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
