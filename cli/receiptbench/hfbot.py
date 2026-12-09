import json
import os
import sys
import tempfile

from . import bundle
from .validate import validate_members

DATASET = os.environ.get("RECEIPTBENCH_DATASET", "receiptbench/results")
MARK = "<!-- receiptbench-bot "


def comment(report, name):
    lines = [f"{MARK}{name} -->", f"**ReceiptBench bot: {report.level}** for `{name}`", ""]
    for c in report.checks:
        lines.append(("- [x] " if c["ok"] else "- [ ] ") + c["label"] + (f" ({c['note']})" if c["note"] and not c["ok"] else ""))
    return "\n".join(lines)


def main():
    try:
        from huggingface_hub import HfApi, hf_hub_download
        from huggingface_hub.utils import RepositoryNotFoundError
    except ImportError:
        sys.exit("pip install huggingface_hub")
    api = HfApi()
    try:
        prs = list(api.get_repo_discussions(DATASET, repo_type="dataset", discussion_type="pull_request", discussion_status="open"))
    except RepositoryNotFoundError:
        print(f"{DATASET} does not exist yet, nothing to check")
        return
    for pr in prs:
        details = api.get_discussion_details(DATASET, pr.num, repo_type="dataset")
        seen = {e.content.split(MARK, 1)[1].split(" -->")[0] for e in details.events if getattr(e, "content", None) and MARK in e.content}
        rev = f"refs/pr/{pr.num}"
        for name in api.list_repo_files(DATASET, repo_type="dataset", revision=rev):
            if not (name.startswith("submissions/") and name.endswith(".rbz")) or name in seen:
                continue
            with tempfile.TemporaryDirectory() as tmp:
                path = hf_hub_download(DATASET, name, repo_type="dataset", revision=rev, local_dir=tmp)
                try:
                    report, _ = validate_members(bundle.read(path))
                except Exception as e:
                    print(json.dumps({"pr": pr.num, "file": name, "error": str(e)}))
                    continue
            api.comment_discussion(DATASET, pr.num, comment(report, name), repo_type="dataset")
            print(json.dumps({"pr": pr.num, "file": name, "level": report.level}))


if __name__ == "__main__":
    main()
