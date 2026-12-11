"""Maintainer actions on listed runs: promote, hide, unhide, delete.

Used by "receiptbench admin ..." and by .github/workflows/manage-listings.yml. Every change is one
commit on the dataset that also appends an audit line to audit.jsonl.
"""
import json
import re
from datetime import datetime, timezone

from . import hub, rows

AUDIT = "audit.jsonl"
ACTIONS = ("promote", "hide", "unhide", "delete", "set-recipe")
DATASETS = {"results-test": hub.TEST, "results": hub.PROD}
MAX_REASON = 200
ACTOR_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


class ManageError(Exception):
    pass


def validate_run_id(run_id):
    if not isinstance(run_id, str) or not (rows.UUID4.match(run_id) or rows.TEST_RUN_ID.match(run_id)):
        raise ManageError("run_id must be a uuid4, or test-* on the test dataset")
    return run_id


def clean_reason(reason):
    reason = re.sub(r"\s+", " ", str(reason or "")).strip()
    reason = "".join(c for c in reason if 32 <= ord(c) < 127)
    if not reason:
        raise ManageError("a reason is required")
    return reason[:MAX_REASON]


def resolve_dataset(name):
    if name not in DATASETS:
        raise ManageError("dataset must be results-test or results")
    return DATASETS[name]


def check_actor(actor, allowed="beastllama"):
    if not isinstance(actor, str) or not ACTOR_RE.match(actor) or actor.lower() != allowed.lower():
        raise ManageError("only " + allowed + " may manage listings")
    return actor


def _load_audit(api, dataset, revision="main"):
    if not api.file_exists(dataset, AUDIT, repo_type="dataset", revision=revision):
        return b""
    with open(api.hf_hub_download(dataset, AUDIT, repo_type="dataset", revision=revision), "rb") as f:
        return f.read()


def manage(action, run_id, dataset, actor, reason, confirm=None, api=None, dry_run=False, recipe_url=None):
    """Apply one action. Returns the audit entry dict."""
    if action not in ACTIONS:
        raise ManageError("action must be one of: " + ", ".join(ACTIONS))
    validate_run_id(run_id)
    dataset = resolve_dataset(dataset) if dataset in DATASETS else dataset
    if dataset not in (hub.PROD, hub.TEST):
        raise ManageError("dataset must be " + hub.PROD + " or " + hub.TEST)
    check_actor(actor)
    reason = clean_reason(reason)
    if action == "delete" and dataset == hub.PROD and confirm != run_id:
        raise ManageError("deleting from production needs confirm equal to the run_id")
    if rows.TEST_RUN_ID.match(run_id) and dataset == hub.PROD:
        raise ManageError("test-* run ids only exist on the test dataset")
    api = api or hub._hub().HfApi()
    hubmod = hub._hub()
    # Read main at one commit and commit against that same commit, so a concurrent change makes this fail
    # instead of silently overwriting it.
    parent = api.repo_info(dataset, repo_type="dataset", revision="main").sha
    try:
        all_rows = hub.load_rows(api, dataset, revision=parent)
    except hub.DatasetRowsError as e:
        raise ManageError(str(e)) from e
    target = [r for r in all_rows if r.get("run_id") == run_id]
    if not target:
        raise ManageError("run " + run_id + " is not in " + dataset)
    row = target[0]
    before = {"cert_level": row.get("cert_level"), "hidden": bool(row.get("hidden")), "recipe_url": row.get("recipe_url")}
    ops = []
    if action == "promote":
        if row.get("cert_level") in ("verified", "reference"):
            raise ManageError("run is already " + str(row.get("cert_level")))
        row["cert_level"] = "valid"
        row["hidden"] = False
    elif action == "hide":
        row["hidden"] = True
    elif action == "unhide":
        row["hidden"] = False
    elif action == "set-recipe":
        url = (recipe_url or "").strip()
        if url:
            if len(url) > 300 or not rows.RECIPE_URL.match(url):
                raise ManageError("recipe_url must be a valid https:// URL (max 300 chars)")
            row["recipe_url"] = url
        else:
            row.pop("recipe_url", None)
    elif action == "delete":
        all_rows = [r for r in all_rows if r.get("run_id") != run_id]
        path = "submissions/" + run_id + ".rbz"
        if api.file_exists(dataset, path, repo_type="dataset", revision=parent):
            ops.append(hubmod.CommitOperationDelete(path_in_repo=path))
    if action != "delete":
        if not row.get("hidden"):
            row.pop("hidden", None)
    ops.insert(0, hubmod.CommitOperationAdd(path_in_repo=hub.RUNS, path_or_fileobj=hub.dump_rows(all_rows)))
    entry = {
        "action": action,
        "run_id": run_id,
        "dataset": dataset,
        "actor": actor,
        "reason": reason,
        "at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "before": before,
        "after": None if action == "delete" else {"cert_level": row.get("cert_level"), "hidden": bool(row.get("hidden")), "recipe_url": row.get("recipe_url")},
    }
    audit = _load_audit(api, dataset, revision=parent)
    if audit and not audit.endswith(b"\n"):
        audit += b"\n"
    ops.append(hubmod.CommitOperationAdd(path_in_repo=AUDIT, path_or_fileobj=audit + (json.dumps(entry, sort_keys=True) + "\n").encode()))
    if not dry_run:
        api.create_commit(dataset, repo_type="dataset", operations=ops, parent_commit=parent, commit_message=action + " run " + run_id)
    return entry
