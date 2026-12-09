import argparse
import json
import sys
import tempfile
import uuid
from pathlib import Path
from urllib.parse import urlparse

from . import __version__, bundle, capture, harness, hub, retok
from .metrics import summarize, parse_csv
from .pins import HARDWARE_CLASSES, HARNESS_VERSION, HARNESSES, SPEC_VERSION
from .util import sha256_bytes
from .validate import check_dataset_rows, compare, validate_members

DATASET = "receiptbench/results"


def cmd_keygen(args):
    key = bundle.keygen(args.key)
    print(bundle.key_id(bundle.raw_public(key)))


def _tool_eval_score(path):
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return None
    for k in ("final_score", "score", "overall_score"):
        if isinstance(data.get(k), (int, float)):
            return float(data[k])
    return None


def cmd_run(args):
    key = bundle.keygen(args.key)
    signer = bundle.key_id(bundle.raw_public(key))
    hw_class = args.hardware_class or capture.detect_hardware_class(args.nodes)
    if hw_class and hw_class not in HARDWARE_CLASSES:
        sys.exit(f"unknown --hardware-class {hw_class}. Pick one of: {', '.join(HARDWARE_CLASSES)}")
    port = urlparse(args.base_url).port
    started = capture.now()
    print("Fetching pinned harnesses", file=sys.stderr)
    paths, harnesses = {}, {}
    for name in HARNESSES:
        paths[name], harnesses[name] = harness.fetch(name)
    prov = {"clocks_before": capture.clocks(), "idle": capture.idle_proof(port), "link_state": capture.link_state()}
    files = {}
    tool_eval = {}
    retokenized = {"available": False, "reason": "dry run", "match": None}
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        if not args.dry_run:
            for csv_path in harness.run_sparklab(paths["sparklab"], args, out):
                files[f"raw/{csv_path.name}"] = csv_path.read_bytes()
            for mode, p in harness.run_tool_eval(paths["tool-eval-bench"], args, out).items():
                files[f"raw/tool-eval-{mode}.json"] = p.read_bytes()
                tool_eval[mode] = _tool_eval_score(p)
            retokenized = retok.recount(args.base_url, args.served_model or args.model_repo, args.model_repo, args.revision)
    prov["clocks_after"] = capture.clocks()
    prov["kernel_errors"] = capture.kernel_errors()
    prov["container"] = capture.container_digest(args.container)
    prov["weights"] = capture.hf_weight_hashes(args.model_repo, args.revision)
    prov["raw_csv_sha256"] = {n: sha256_bytes(v) for n, v in files.items() if n.endswith(".csv")}
    rows = [r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())]
    s = summarize(rows)
    gpus = capture.gpus()
    sysinfo = capture.system()
    digest = (prov["container"].get("repo_digests") or [prov["container"].get("image_id")])[0] if prov["container"].get("available") else None
    result = {
        "run_id": str(uuid.uuid4()),
        "submitter": args.submitter,
        "submitted_at": started,
        "spec_version": SPEC_VERSION,
        "harness_version": HARNESS_VERSION,
        "cli_version": __version__,
        "dry_run": bool(args.dry_run),
        "signer_key_id": signer,
        "harnesses": harnesses,
        "model_repo": args.model_repo,
        "model_revision": args.revision,
        "quant": args.quant,
        "context_window": args.context_window,
        "draft_model_repo": args.draft_model_repo,
        "draft_model_revision": args.draft_model_revision,
        "hardware": {
            "hardware_class": hw_class,
            "parallelism": args.parallelism,
            "interconnect": args.interconnect,
            "cable": args.cable,
            "cooling": args.cooling,
            "ambient_c": args.ambient_c,
            "kernel": sysinfo["kernel"],
            "driver_cuda": " / ".join(filter(None, [gpus[0]["driver"] if gpus else None, capture.cuda_version()])) or None,
            "clock_cap_mhz": args.clock_cap_mhz,
            "power_limit_w": gpus[0]["power_limit_w"] if gpus else None,
            "gpus": [g["name"] for g in gpus],
            "system": sysinfo,
        },
        "software": {
            "engine": args.engine,
            "engine_version": args.engine_version,
            "stack_hash": sha256_bytes((digest or json.dumps([args.engine, args.engine_version, args.launch_args])).encode()),
            "launch_args": args.launch_args,
            "spec_decoding": args.spec_decoding,
            "token_source": "api_usage",
        },
        "metrics": {
            **{k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "repeats", "error_count")},
            "quality_score": tool_eval.get("no_think"),
            "tool_eval_hard_score": tool_eval or None,
        },
        "repeat_values": s["repeat_values"],
        "retokenized": retokenized,
        "provenance": prov,
        "notes": args.notes,
    }
    files["result.json"] = json.dumps(result, indent=2).encode()
    for name, value in prov.items():
        files[f"provenance/{name}.json"] = json.dumps(value, indent=2).encode()
    if args.submit and not args.dry_run and not result["submitter"]:
        hub.sign_in()
        result["submitter"] = hub.whoami()
        files["result.json"] = json.dumps(result, indent=2).encode()
    out_path = Path(args.out or f"receiptbench-{result['run_id'][:8]}.rbz")
    bundle.write(files, out_path, key, started)
    print(out_path)
    rep, _ = validate_members(bundle.read(out_path))
    _print_report(rep)
    if args.submit:
        submit_bundle(out_path, args.dataset)


def _print_report(rep, as_json=False):
    if as_json:
        print(json.dumps(rep.as_dict(), indent=2))
        return
    for c in rep.checks:
        mark = "PASS" if c["ok"] else "FAIL"
        print(f"  {mark}  [{c['kind']}] {c['label']}" + (f"  ({c['note']})" if c["note"] and not c["ok"] else ""))
    print(f"level: {rep.level}")


def cmd_validate(args):
    try:
        members = bundle.read(args.bundle)
    except Exception as e:
        print(f"  FAIL  [integrity] Bundle readable  ({e})")
        print("level: rejected")
        sys.exit(1)
    keys = set(Path(args.keys).read_text().split()) if args.keys else None
    rep, _ = validate_members(members, keys)
    _print_report(rep, args.json)
    if rep.level == "rejected":
        sys.exit(1)
    if rep.level != "valid" and not args.integrity_only:
        sys.exit(2)


def cmd_verify(args):
    loaded = []
    for b in (args.original, args.rerun):
        rep, result = validate_members(bundle.read(b))
        if result is None or not rep.ok("integrity"):
            _print_report(rep)
            sys.exit(1)
        loaded.append(result)
    rep = compare(*loaded)
    _print_report(rep, args.json)
    sys.exit(0 if rep.ok("integrity") and rep.ok("rank") else 1)


def cmd_check_dataset(args):
    rows = [json.loads(line) for line in Path(args.jsonl).read_text().splitlines() if line.strip()]
    problems = check_dataset_rows(rows)
    for p in problems:
        print(f"  FAIL  {p}")
    print(f"{len(rows)} rows, {len(problems)} problems")
    sys.exit(1 if problems else 0)


def submit_bundle(path, dataset=hub.DATASET, check_only=False):
    members = bundle.read(path)
    rep, result = validate_members(members)
    if rep.level == "rejected":
        _print_report(rep)
        sys.exit("The bundle failed integrity checks, so it was not submitted.")
    if result.get("dry_run"):
        sys.exit("Dry-run bundles are not submitted.")
    if check_only:
        _print_report(rep)
        print(f"Check only: nothing was uploaded and no sign-in was requested.")
        print(f"Would open a pull request on dataset {dataset}, adding submissions/{result['run_id']}.rbz")
        return
    hub.sign_in()
    url = hub.open_submission_pr(path, result["run_id"], f"Submit {result['model_repo']} on {result['hardware']['hardware_class']}", dataset)
    print(f"Submitted as a pull request: {url}")


def cmd_submit(args):
    submit_bundle(Path(args.bundle), args.dataset, check_only=args.check)


def main(argv=None):
    p = argparse.ArgumentParser(prog="receiptbench", description="Comparable numbers. Actual receipts.")
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd", required=True)

    k = sub.add_parser("keygen", help="create your ed25519 signing key")
    k.add_argument("--key")
    k.set_defaults(fn=cmd_keygen)

    r = sub.add_parser("run", help="run the certification harnesses and write one signed bundle")
    r.add_argument("--base-url", required=True)
    r.add_argument("--model-repo", required=True, help="HF repo id")
    r.add_argument("--revision", required=True, help="40-char HF commit sha")
    r.add_argument("--served-model", help="model name the server expects, if not the repo id")
    r.add_argument("--engine", required=True, choices=["vllm", "sglang", "llamacpp", "mlx", "other"])
    r.add_argument("--engine-version", default="")
    r.add_argument("--quant", required=True)
    r.add_argument("--cooling", default="", help="the one field you type by hand")
    r.add_argument("--cable", default="", help="multi-box rigs only")
    r.add_argument("--hardware-class", choices=HARDWARE_CLASSES)
    r.add_argument("--nodes", type=int, default=1)
    r.add_argument("--parallelism", default="")
    r.add_argument("--interconnect", default="")
    r.add_argument("--container", help="docker container name serving the model")
    r.add_argument("--context-window", type=int)
    r.add_argument("--draft-model-repo")
    r.add_argument("--draft-model-revision")
    r.add_argument("--spec-decoding", default="none", choices=["none", "ngram", "draft", "eagle", "mtp"])
    r.add_argument("--launch-args", nargs="*", default=[])
    r.add_argument("--clock-cap-mhz", type=int)
    r.add_argument("--ambient-c", type=float)
    r.add_argument("--submitter", default="", help="your HF username")
    r.add_argument("--notes", default="")
    r.add_argument("--out")
    r.add_argument("--key")
    r.add_argument("--dry-run", action="store_true", help="fetch harnesses and capture provenance, skip the model")
    r.add_argument("--submit", action="store_true", help="after the run, sign in to Hugging Face and open a pull request on the results dataset")
    r.add_argument("--dataset", default=hub.DATASET)
    r.set_defaults(fn=cmd_run)

    v = sub.add_parser("validate", help="check a bundle")
    v.add_argument("bundle")
    v.add_argument("--keys", help="file of registered signer key ids")
    v.add_argument("--integrity-only", action="store_true")
    v.add_argument("--json", action="store_true")
    v.set_defaults(fn=cmd_validate)

    c = sub.add_parser("verify", help="compare an independent re-run against the original")
    c.add_argument("original")
    c.add_argument("rerun")
    c.add_argument("--json", action="store_true")
    c.set_defaults(fn=cmd_verify)

    d = sub.add_parser("check-dataset", help="check runs.jsonl rules, including no self-verification")
    d.add_argument("jsonl")
    d.set_defaults(fn=cmd_check_dataset)

    s = sub.add_parser("submit", help="open a pull request on the results dataset")
    s.add_argument("bundle")
    s.add_argument("--dataset", default=DATASET)
    s.add_argument("--check", action="store_true", help="validate the bundle and show where it would go, without signing in or uploading")
    s.set_defaults(fn=cmd_submit)

    args = p.parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
