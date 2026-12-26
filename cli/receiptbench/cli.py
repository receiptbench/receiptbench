import argparse
import json
import os
import re
import sys
import tempfile
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

from . import __version__, bundle, capture, disclosure, fidelity, harness, hub, lineage, prefix_replay, probes_v2, retok, rows as row_schema, smoothness
from .metrics import summarize, summarize_thermal, parse_csv
from .redact import image_digest, redact_args
from .pins import BUNDLE_FORMAT, ENGINES, FIDELITY_TIERS, HARDWARE_CLASSES, HARNESS_VERSION, HARNESSES, SPEC_VERSION, START_STATES, WARMUP_SECONDS
from .util import sha256_bytes
from .validate import Report, check_dataset_rows, compare, requires_nvidia_proof, validate_members

DATASET = hub.PROD


def cmd_versions(args):
    """Report this installation's benchmark contract without accessing a server."""
    versions = {
        "cli_version": __version__, "spec_version": SPEC_VERSION,
        "harness_version": HARNESS_VERSION, "bundle_format": BUNDLE_FORMAT,
        "harnesses": {
            name: {key: pin[key] for key in ("repo", "commit", "tag") if key in pin}
            for name, pin in HARNESSES.items()
        },
    }
    if args.json:
        print(json.dumps(versions, sort_keys=True))
        return
    print(f"ReceiptBench CLI {__version__}")
    print(f"Spec {SPEC_VERSION} | Harness {HARNESS_VERSION} | Bundle {BUNDLE_FORMAT}")
    for name, pin in versions["harnesses"].items():
        tag = " " + pin["tag"] if "tag" in pin else ""
        print(f"{name}{tag}  {pin['commit']}")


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


def _prompt_value(label, default="", choices=None, ask=input):
    hint = f" [{default}]" if default else ""
    if choices:
        hint = f" ({'/'.join(choices)}){hint}"
    while True:
        val = ask(f"{label}{hint}: ").strip() or default
        if not val:
            print(f"  {label} is required.", file=sys.stderr)
            continue
        if choices and val not in choices:
            print(f"  Pick one of: {', '.join(choices)}", file=sys.stderr)
            continue
        return val


def _is_loopback(url):
    host = (urlparse(url).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1", "0.0.0.0")


def _server_port(value):
    url = urlparse(value)
    return url.port or (443 if url.scheme == "https" else 80)


def _check_base_url(value):
    try:
        url = urlparse(value)
        if (url.scheme in ("http", "https") and url.hostname and url.port != 0
                and "@" not in url.netloc and not url.netloc.endswith(":")
                and not re.search(r"[\s\\?#]", value)):
            return
    except ValueError:
        pass
    sys.exit("Invalid --base-url. Use an HTTP or HTTPS server URL without credentials, query parameters or a fragment.")


def _sanitize_run_args(args):
    """Strip stray whitespace and CR/LF from CLI string flags so CRLF pipes never fail bot row checks."""
    for attr in (
        "base_url", "model_repo", "served_model", "revision", "quant", "engine", "engine_version",
        "cooling", "cable", "interconnect", "parallelism", "hardware_class", "container",
        "draft_model_repo", "draft_model_revision", "tokenizer_repo", "recipe_url", "submitter", "fidelity_tier", "start_state",
        "kv_cache_dtype", "setup_completeness",
    ):
        val = getattr(args, attr, None)
        if isinstance(val, str):
            cleaned = val.replace("\r", "").replace("\n", " ").strip()
            setattr(args, attr, cleaned)
    notes = getattr(args, "notes", None)
    if isinstance(notes, str):
        args.notes = notes.replace("\r\n", "\n").replace("\r", "").strip()


def _fill_run_args(args, ask=input, interactive=None):
    """Auto-discover local server, engine, quant, context, spec decoding, launch args, and HF suggestions."""
    _sanitize_run_args(args)
    is_tty = sys.stdin.isatty() if interactive is None else interactive
    is_quick = bool(getattr(args, "quick", False))
    declared_repo = bool(args.model_repo)
    local_proc = {}
    detected_models = []
    detected_model_repo = None
    detected_revision = None
    detected_engine = None
    detected_version = None
    detected_quant = None
    detected_ctx = None
    detected_tp = None
    detected_spec = None
    detected_launch = []

    proc = {}

    if not args.base_url:
        if not args.dry_run:
            proc = capture.inspect_local_processes()
            found_url, detected_models = capture.discover_local_server(extra_ports=proc.get("ports", ()))
            if found_url:
                args.base_url = found_url
                print(f"Detected local OpenAI-compatible server at {found_url}", file=sys.stderr)
        if not args.base_url:
            if is_tty:
                args.base_url = _prompt_value("Engine URL", default="http://localhost:8000/v1", ask=ask)
            else:
                sys.exit("Missing --base-url and no local OpenAI-compatible server was found on common ports (8000, 8080, 11434, 1234, 30000).")
    _check_base_url(args.base_url)
    args.base_url = capture.normalize_openai_base_url(args.base_url)

    def choose_model(ids):
        print("Available server models:", file=sys.stderr)
        for i, model in enumerate(ids, 1):
            print(f"  [{i}] {model!r}", file=sys.stderr)
        choices = [str(i) for i in range(1, len(ids) + 1)]
        selected = _prompt_value("Served model number", default="1", choices=choices, ask=ask)
        return ids[int(selected) - 1]

    if not args.dry_run:
        try:
            interactive_choice = is_tty and not is_quick and not args.served_model and not args.model_repo
            info = capture.inspect_openai_endpoint(
                args.base_url, served_model=args.served_model, model_repo=args.model_repo,
                choose_model=choose_model if interactive_choice else None,
            )
            detected_models = info["model_ids"]
            if interactive_choice and len(detected_models) > 1:
                args.served_model = detected_models[0]
            if (len(detected_models) > 1 and args.model_repo and not args.served_model
                    and args.model_repo not in detected_models):
                sys.exit("Multiple models are available and none matches --model-repo. "
                         "Use --served-model with the intended ID from /v1/models.")
            detected_model_repo = info.get("model_repo")
            detected_revision = info.get("model_revision")
            detected_engine = info.get("engine")
            detected_version = info.get("engine_version")
            detected_quant = info.get("quant")
            detected_ctx = info.get("context_window")
            detected_tp = info.get("parallelism")
            detected_spec = info.get("spec_decoding")
        except RuntimeError as e:
            sys.exit(str(e))

        if _is_loopback(args.base_url) and info.get("single_model", True):
            resolved_port = _server_port(args.base_url)
            if proc.get("ports") != [resolved_port] or "engine" not in proc:
                proc = capture.inspect_local_processes(port=resolved_port)
            local_proc = proc
            detected_model_repo = detected_model_repo or proc.get("model_repo")
            if proc.get("model_repo") == detected_model_repo:
                detected_revision = detected_revision or proc.get("model_revision")
            detected_engine = detected_engine or proc.get("engine")
            detected_quant = detected_quant or proc.get("quant")
            detected_ctx = detected_ctx or proc.get("context_window")
            detected_tp = detected_tp or proc.get("parallelism")
            detected_spec = detected_spec or proc.get("spec_decoding")
            detected_launch = proc.get("launch_args") or []

    if not getattr(args, "context_window", None) and detected_ctx:
        args.context_window = detected_ctx
        print(f"Auto-detected --context-window {detected_ctx}", file=sys.stderr)
    if not getattr(args, "engine_version", "") and detected_version:
        args.engine_version = detected_version
        print(f"Auto-detected --engine-version {detected_version}", file=sys.stderr)
    if not getattr(args, "parallelism", "") and detected_tp:
        args.parallelism = detected_tp
        print(f"Auto-detected --parallelism {detected_tp}", file=sys.stderr)
    if getattr(args, "spec_decoding", "none") == "none" and detected_spec:
        args.spec_decoding = detected_spec
        print(f"Auto-detected --spec-decoding {detected_spec}", file=sys.stderr)
    if not getattr(args, "launch_args", None) and detected_launch:
        args.launch_args = detected_launch
        print(f"Auto-detected redacted --launch-args ({len(detected_launch)} tokens)", file=sys.stderr)
    if not (args.dry_run or is_quick or getattr(args, "launch_args", None)):
        print("Server launch flags unavailable. Check cache precision before publishing. "
              "Use --launch-args -- followed by the server flags to record them.", file=sys.stderr)

    selected = args.served_model or (detected_models[0] if detected_models else "")
    served_repo = selected if "/" in selected else ""
    # A served ID may look like org/model even when it aliases a different snapshot.
    default_repo = detected_model_repo or served_repo
    if not args.model_repo:
        if is_quick:
            args.model_repo = default_repo or selected or "local-model"
        elif is_tty:
            suggestions = []
            if not default_repo and selected:
                suggestions = capture.search_hf_models(selected, limit=3)
                if suggestions:
                    default_repo = suggestions[0]
                    print(f"Top Hugging Face matches for '{selected}':", file=sys.stderr)
                    for idx, rid in enumerate(suggestions, 1):
                        print(f"  [{idx}] {rid}", file=sys.stderr)
            picked = _prompt_value("Hugging Face model repo (org/model, or 1-3)", default=default_repo, ask=ask)
            if picked.isdigit() and 1 <= int(picked) <= len(suggestions):
                args.model_repo = suggestions[int(picked) - 1]
            else:
                args.model_repo = picked
        elif default_repo:
            args.model_repo = default_repo
            src_label = "HF cache path" if detected_model_repo else "/v1/models"
            print(f"Auto-selected --model-repo {default_repo} from {src_label}", file=sys.stderr)
        else:
            sys.exit("Missing --model-repo (e.g. Qwen/Qwen3-32B).")

    if not args.served_model and selected and selected != args.model_repo:
        args.served_model = selected
        print(f"Auto-detected --served-model {args.served_model} from /v1/models", file=sys.stderr)

    if not args.engine:
        if detected_engine and detected_engine in ENGINES:
            args.engine = detected_engine
            print(f"Auto-detected --engine {detected_engine}", file=sys.stderr)
        elif is_quick:
            args.engine = "other"
        elif is_tty:
            args.engine = _prompt_value("Engine", default="vllm", choices=ENGINES, ask=ask)
        else:
            sys.exit("Missing --engine (" + ", ".join(ENGINES) + ").")

    if not args.quant:
        detected_quant = detected_quant or capture.infer_quant(args.model_repo, args.served_model)
        if detected_quant:
            args.quant = detected_quant
            print(f"Auto-detected --quant {detected_quant}", file=sys.stderr)
        elif is_quick:
            args.quant = "unknown"
        elif is_tty:
            args.quant = _prompt_value("Quant (e.g. FP8, Q4_K_M, EXL3-3.0bpw)", default="Q4_K_M", ask=ask)
        else:
            sys.exit("Missing --quant (e.g. FP8, Q4_K_M).")

    if is_quick:
        args.cooling = args.cooling or "unspecified (quick)"
    elif not args.cooling and not args.dry_run:
        if is_tty:
            args.cooling = _prompt_value("Cooling (required for Check #6, e.g. stock air)", default="stock air", ask=ask)
        else:
            sys.exit('Missing --cooling (required for Certified Check #6, e.g. --cooling "stock air").')

    if not (args.revision or "").strip():
        if is_quick:
            args.revision = "0" * 40
        elif detected_revision and detected_model_repo and args.model_repo == detected_model_repo:
            args.revision = detected_revision
            print(f"Auto-detected --revision {args.revision} from local HF snapshot", file=sys.stderr)
        else:
            try:
                args.revision = capture.resolve_hf_revision(args.model_repo)
            except RuntimeError as e:
                sys.exit(str(e))
            print(f"Resolved {args.model_repo} HEAD revision: {args.revision}", file=sys.stderr)

    # Only consider the selected model. Never follow a server-provided file path.
    observations = [(detected_model_repo, detected_revision),
                    (local_proc.get("model_repo"), local_proc.get("model_revision"))]
    mismatch = any(repo and (repo != args.model_repo or (rev and rev != args.revision and not is_quick))
                   for repo, rev in observations)
    matched = not is_quick and (args.model_repo, args.revision) in observations
    bases = local_proc.get("lineage_bases", []) if not mismatch else []
    if matched and not mismatch and _is_loopback(args.base_url):
        cached = capture.cached_lineage_bases(args.model_repo, args.revision)
        bases = list(dict.fromkeys(bases + cached))
    if len(bases) > lineage.MAX_BASES:
        mismatch, bases = True, []
    args._lineage = {
        "local_bases": bases,
        "snapshot": "mismatch" if mismatch else "matched" if matched else None,
        "alias": not (declared_repo or detected_model_repo) and args.model_repo == selected,
    }


def _choose_base(candidates):
    print("Model metadata disagrees. Which upstream model did you use?", file=sys.stderr)
    for i, repo in enumerate(candidates, 1):
        print(f"  [{i}] {repo}", file=sys.stderr)
    try:
        answer = input("Number, or Enter to leave Unknown: ").strip()
    except EOFError:
        return None
    return next((repo for i, repo in enumerate(candidates, 1) if str(i) == answer), None)


def _fmt_elapsed(seconds):
    s = max(0, int(seconds))
    m, sec = divmod(s, 60)
    return f"{m}m {sec:02d}s" if m else f"{sec}s"


def _step(num, total, msg, t0):
    print(f"[{num}/{total}] {msg} (elapsed {_fmt_elapsed(time.monotonic() - t0)})", file=sys.stderr, flush=True)


def _format_retok_failure(retokenized, model_repo):
    if not retokenized.get("available"):
        reason = retokenized.get("reason") or "tokenizer recount unavailable"
        hint = "" if "--tokenizer-repo" in reason else " Pass --tokenizer-repo ORG/BASE-MODEL if needed."
        return f"Tokenizer recount preflight failed: {reason}.{hint}"
    src = retokenized.get("tokenizer_source") or model_repo
    samples = retokenized.get("samples") or []
    bad = [
        f"sample {i + 1}: reported={s.get('reported')} vs recounted={s.get('recounted')} (diff={s.get('diff')}, tol={s.get('tolerance')})"
        for i, s in enumerate(samples)
        if not s.get("match")
    ]
    detail = "; ".join(bad) or retokenized.get("reason") or "reported token counts did not match tokenizer"
    return (
        f"Tokenizer recount preflight failed ({src}): {detail}. "
        "Check that your server's usage.completion_tokens matches the model tokenizer, or pass --tokenizer-repo ORG/BASE-MODEL."
    )


def _low_parallel_warning(launch_args):
    """Warn if llama-server was launched with -np < 4, which causes C8 queue timeouts."""
    toks = list(launch_args or [])
    for idx, t in enumerate(toks):
        if t in ("-np", "--parallel") and idx + 1 < len(toks):
            try:
                slots = int(toks[idx + 1])
                if slots < 4:
                    return slots
            except ValueError:
                pass
        if t.startswith("--parallel="):
            try:
                slots = int(t.split("=", 1)[1])
                if slots < 4:
                    return slots
            except ValueError:
                pass
    return None


def _resolve_out_path(raw_out, run_id):
    """Resolve and validate the output bundle path BEFORE running harnesses so minute-55 writes never fail."""
    default_name = f"receiptbench-{run_id[:8]}.rbz"
    if not raw_out:
        out_path = Path(default_name)
    else:
        raw_str = str(raw_out)
        p = Path(raw_str)
        if p.exists() and p.is_dir():
            out_path = p / default_name
            print(f"Note: --out '{raw_str}' is a directory; writing bundle to {out_path}", file=sys.stderr, flush=True)
        elif raw_str.endswith(("/", "\\")):
            out_path = p / default_name
            print(f"Note: --out '{raw_str}' is a directory path; writing bundle to {out_path}", file=sys.stderr, flush=True)
        else:
            out_path = p
    try:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=str(out_path.parent), prefix=".rb-write-check-", delete=True):
            pass
    except OSError as e:
        sys.exit(f"Output path {out_path} is not writable: {e}")
    return out_path


def _preflight_saved_submitter(args, is_quick, is_tty, ask=input):
    """Even without --submit, catch --submitter typos against a saved HF login at second 1 instead of minute 55."""
    if is_quick or args.dry_run or args.submit:
        return
    saved_user = ""
    try:
        if hub.current_token():
            saved_user = (hub.whoami() or "").strip()
    except SystemExit:
        return
    except Exception:
        return
    claimed = (getattr(args, "submitter", "") or "").strip()
    if saved_user:
        if not claimed:
            args.submitter = saved_user
            print(f"Auto-detected --submitter {saved_user} from saved Hugging Face sign-in", file=sys.stderr, flush=True)
        elif claimed.lower() != saved_user.lower():
            sys.exit(
                f"--submitter {claimed!r} does not match your saved Hugging Face login ({saved_user!r}). "
                f"The bot only accepts bundles whose submitter is the pull request author. "
                f"Re-run with --submitter {saved_user} or run 'hf auth logout' first."
            )
        else:
            args.submitter = saved_user
    elif not claimed:
        if is_tty:
            picked = ask("Hugging Face username for --submitter (optional, Enter to skip): ").strip()
            if picked:
                args.submitter = picked
        else:
            print(
                "Warning: --submitter is empty and no saved Hugging Face sign-in was found; "
                "a bundle without your HF username cannot be uploaded with 'receiptbench submit'.",
                file=sys.stderr,
                flush=True,
            )


def cmd_run(args):
    t0 = time.monotonic()
    run_id = str(uuid.uuid4())
    is_quick = bool(getattr(args, "quick", False))
    is_tty = sys.stdin.isatty()
    if is_quick and args.submit:
        sys.exit("--quick is a local Tier 1 check (~2 min, unranked) and cannot be submitted to the leaderboard. Drop --quick for a Certified ranked run (~20-35 min).")
    if is_quick and args.dry_run:
        sys.exit("Pass either --quick or --dry-run, not both.")
    if args.dry_run and args.submit:
        sys.exit("--dry-run skips the benchmark and cannot be combined with --submit.")
    if getattr(args, "base_url", ""):
        _check_base_url(args.base_url.strip())
    if not (is_quick or args.dry_run) and sys.version_info < (3, 11):
        sys.exit("Certified runs require Python 3.11 or newer for Tool-Eval. Try uvx --python 3.11.")
    out_path = _resolve_out_path(getattr(args, "out", None), run_id)
    submit_user = None
    if args.submit and not args.dry_run:
        hub.sign_in()
        submit_user = hub.whoami()
        if not submit_user:
            sys.exit("Could not read your Hugging Face username, so nothing was run or uploaded.")
        if args.submitter and args.submitter.strip().lower() != submit_user.lower():
            sys.exit(f"--submitter {args.submitter} does not match your Hugging Face sign-in ({submit_user}). The bot only accepts bundles whose submitter is the pull request author.")
        args.submitter = submit_user
    else:
        _preflight_saved_submitter(args, is_quick, is_tty)
    _fill_run_args(args)
    port = _server_port(args.base_url)
    if not args.dry_run and _is_loopback(args.base_url):
        cluster = capture.detect_cluster_info(port=port, host=urlparse(args.base_url).hostname)
        if args.nodes is None and cluster.get("nodes"):
            args.nodes = cluster["nodes"]
            print(f"Auto-detected --nodes {args.nodes} from cluster interconnect", file=sys.stderr)
        if not args.interconnect and cluster.get("interconnect"):
            args.interconnect = cluster["interconnect"]
            print(f"Auto-detected --interconnect {args.interconnect}", file=sys.stderr)
        if not args.cable and cluster.get("cable"):
            args.cable = cluster["cable"]
            print(f"Auto-detected --cable {args.cable}", file=sys.stderr)
        if not args.container and cluster.get("container"):
            args.container = cluster["container"]
            print(f"Auto-detected --container {args.container}", file=sys.stderr)
    nodes = args.nodes or 1
    if getattr(args, "spec_decoding_mode", None):
        args.spec_decoding = args.spec_decoding_mode
    args.launch_args = redact_args(args.launch_args)
    explicit_fidelity = (getattr(args, "fidelity_tier", "") or "").strip().lower()
    fidelity_tier = explicit_fidelity or fidelity.infer_fidelity_tier(
        args.quant, launch_args=args.launch_args, kv_cache_dtype=getattr(args, "kv_cache_dtype", None),
    )
    fidelity_tier_source = "declared" if explicit_fidelity else "inferred"
    try:
        disclosed_env, dropped_env = disclosure.collect_env_vars(
            cli_pairs=getattr(args, "disclose_env", None),
            env_file=getattr(args, "env_file", None),
        )
        if dropped_env:
            print(
                f"Note: dropped {dropped_env} non-allowlisted or secret environment variable(s) from disclosure.json.",
                file=sys.stderr,
                flush=True,
            )
        served_weights_sha = None
        weights_file_count = 0
        if getattr(args, "weights_dir", None):
            print("Hashing local --weights-dir manifest (streaming SHA-256)...", file=sys.stderr, flush=True)
            served_weights_sha, weights_file_count = disclosure.hash_weights_dir(args.weights_dir)
            print(f"Served weights digest OK ({weights_file_count} files -> {served_weights_sha[:12]})", file=sys.stderr, flush=True)
        rank_provenance = disclosure.collect_rank_provenance(extra_files=getattr(args, "rank_provenance", None))
        recipe_clean = (getattr(args, "recipe_url", "") or "").strip() or None
        disc_obj = disclosure.build_disclosure(
            routing_exact=getattr(args, "routing_exact", None),
            pruning_flags=getattr(args, "pruning_flag", None),
            env_vars=disclosed_env,
            served_weights_sha256=served_weights_sha,
            weights_file_count=weights_file_count,
            spec_decoding_mode=getattr(args, "spec_decoding", "none"),
            draft_model_repo=getattr(args, "draft_model_repo", None),
            kv_cache_dtype=getattr(args, "kv_cache_dtype", None),
            model_total_params_b=getattr(args, "total_params_b", None),
            model_active_params_b=getattr(args, "active_params_b", None),
            recipe_url=recipe_clean,
            setup_completeness=getattr(args, "setup_completeness", None),
            single_mode_model=True if getattr(args, "single_mode_model", False) else None,
        )
        disc_errs = disclosure.validate_disclosure(disc_obj, result_recipe_url=recipe_clean)
        if disc_errs:
            raise ValueError("; ".join(disc_errs))
    except ValueError as e:
        sys.exit(f"Disclosure preflight failed: {e}")
    if not is_quick and not args.dry_run:
        print(f"Fidelity tier: {fidelity_tier} ({fidelity_tier_source})", file=sys.stderr, flush=True)
    gpus = capture.gpus()
    gpu_names = [g["name"] for g in gpus]
    hw_class = args.hardware_class or capture.detect_hardware_class(nodes, gpus)
    if hw_class and hw_class not in HARDWARE_CLASSES:
        sys.exit(f"unknown --hardware-class {hw_class}. Pick one of: {', '.join(HARDWARE_CLASSES)}")
    if hw_class in ("spark-2x", "spark-3x", "spark-4x") and not args.cable and not is_quick and not args.dry_run:
        default_cable = f"QSFP {args.interconnect.split()[0]} DAC 1m" if args.interconnect else "QSFP 200G DAC 1m"
        if is_tty:
            args.cable = _prompt_value("Cable (required for multi-box Check #11, e.g. QSFP 200G DAC 1m)", default=default_cable)
        else:
            sys.exit(f"Missing --cable for multi-box rig {hw_class} (e.g. --cable \"{default_cable}\").")
    if not is_quick and not args.dry_run:
        try:
            row_schema.validate_run_metadata(
                model_repo=args.model_repo,
                model_revision=args.revision,
                quant=args.quant,
                engine=args.engine,
                hardware_class=hw_class,
                gpus=gpu_names,
                submitter=(args.submitter or "").strip(),
                context_window=getattr(args, "context_window", None),
                draft_model_repo=getattr(args, "draft_model_repo", None),
                draft_model_revision=getattr(args, "draft_model_revision", None),
                recipe_url=(getattr(args, "recipe_url", "") or "").strip() or None,
                parallelism=getattr(args, "parallelism", None),
                interconnect=getattr(args, "interconnect", None),
                cable=getattr(args, "cable", None),
                engine_version=getattr(args, "engine_version", None),
                launch_args=args.launch_args,
                spec_decoding=getattr(args, "spec_decoding", "none"),
                clock_cap_mhz=getattr(args, "clock_cap_mhz", None),
                ambient_c=getattr(args, "ambient_c", None),
                wall_watts=getattr(args, "wall_watts", None),
                wall_watts_idle=getattr(args, "wall_watts_idle", None),
                start_state=(getattr(args, "start_state", "") or "").strip() or None,
                fidelity_tier=fidelity_tier,
            )
        except row_schema.RowError as e:
            sys.exit(
                f"Preflight failed (would be rejected by the ReceiptBench submission bot): {e}. "
                "Fix the flag and re-run."
            )
    if not args.dry_run:
        try:
            capture.check_chat_completion(args.base_url, args.served_model or args.model_repo)
        except RuntimeError as e:
            sys.exit(str(e))
        print(f"Chat preflight OK ({args.base_url}/chat/completions)", file=sys.stderr, flush=True)
        low_np = _low_parallel_warning(args.launch_args)
        if low_np is not None and not is_quick:
            print(
                f"Warning: server appears to run with -np {low_np} (parallel slots). "
                "Certified C8 concurrency sends 8 parallel requests and may hit timeouts; consider -np 4 or -np 8.",
                file=sys.stderr,
                flush=True,
            )
        if not is_quick and _is_loopback(args.base_url) and port:
            ext_clients = capture.active_external_clients(port)
            if ext_clients > 0:
                print(
                    f"Warning: detected {ext_clients} active external connection(s) to port {port}. "
                    "Background traffic (routers/gateways/agents) can push repeat noise above 10% and fail certification; pause external callers first.",
                    file=sys.stderr,
                    flush=True,
                )
    tokenizer_repo = getattr(args, "tokenizer_repo", "") or ""
    retokenized = {"available": False, "reason": "quick check" if is_quick else "dry run", "match": None}
    if not args.dry_run and not is_quick:
        tok_raw, tok_src, tok_err = retok.resolve_tokenizer_source(args.model_repo, args.revision, tokenizer_repo=tokenizer_repo)
        if tok_raw is None:
            print(f"Note: {tok_err}", file=sys.stderr, flush=True)
            if is_tty and not tokenizer_repo:
                picked_tok = input("Base HF repo for tokenizer.json (optional, Enter to skip): ").strip()
                if picked_tok:
                    tokenizer_repo = picked_tok
        else:
            print(f"Tokenizer preflight OK ({tok_src})", file=sys.stderr, flush=True)
        print("Running tokenizer recount preflight (4 short prompts, ~8s)...", file=sys.stderr, flush=True)
        retokenized = retok.recount(
            args.base_url,
            args.served_model or args.model_repo,
            args.model_repo,
            args.revision,
            tokenizer_repo=tokenizer_repo or None,
        )
        if retokenized.get("match") is True:
            print(f"Tokenizer recount OK ({retokenized.get('tokenizer_source') or 'matched'})", file=sys.stderr, flush=True)
        else:
            msg = _format_retok_failure(retokenized, args.model_repo)
            if args.submit:
                sys.exit(msg + " Stopping before the benchmark because the submission would fail validation.")
            print(f"Warning: {msg} Continuing locally. This bundle may fail validation.", file=sys.stderr, flush=True)
        sys_os = str((capture.system().get("os") or "")).lower()
        if requires_nvidia_proof(hw_class, gpu_names):
            if not capture.clocks().get("available"):
                sys.exit("Preflight failed: GPU clock snapshots (nvidia-smi) are unavailable, which fails Certified Check 'GPU clock snapshots before and after'.")
            if sys_os != "windows" and not capture.kernel_errors(since=capture.now()).get("available"):
                sys.exit(
                    "Preflight failed: kernel error log (journalctl -k / dmesg) is not readable on this system, "
                    "which fails Certified Check 'Kernel error log empty'. "
                    "Add your user to the systemd-journal group ('sudo usermod -aG systemd-journal $USER') and re-login."
                )
        preflight_weights = capture.hf_weight_hashes(args.model_repo, args.revision)
        if not preflight_weights.get("files"):
            reason = preflight_weights.get("reason") or "no weight files listed on Hugging Face"
            sys.exit(
                f"Preflight failed: could not hash weights for {args.model_repo}@{args.revision} ({reason}). "
                "Verify the Hugging Face repo and revision exist and are accessible before running."
            )
        print(f"Weight manifest preflight OK ({len(preflight_weights['files'])} files hashed)", file=sys.stderr, flush=True)
    else:
        preflight_weights = None
    model_lineage = None
    if not args.dry_run:
        model_lineage = lineage.resolve(
            args.model_repo, args.revision, preflight_weights, **getattr(args, "_lineage", {}),
            choose=_choose_base if is_tty and not is_quick else None,
        )
        print(f"Model lineage: {lineage.summary(model_lineage)}", file=sys.stderr)
        if model_lineage["observations"]["snapshot"] == "mismatch":
            print("Check --model-repo and --revision against the selected server snapshot.", file=sys.stderr)
    key = bundle.keygen(args.key)
    signer = bundle.key_id(bundle.raw_public(key))
    started = capture.now()
    if is_quick:
        print("Starting ReceiptBench Quick Check (Tier 1, unranked, ~2-3 min: C1/C4 x 15s window).", file=sys.stderr, flush=True)
    elif not args.dry_run:
        print("Starting ReceiptBench Certified run (~20-35 min on fast GPUs; longer on ~30 tok/s CPU-offloaded rigs).", file=sys.stderr, flush=True)
    harness_names = ("sparklab",) if is_quick else tuple(HARNESSES)
    total_steps = 2 if is_quick else 4
    _step(1, total_steps, "Fetching pinned sparklab harness..." if is_quick else "Fetching pinned harnesses (sparklab + tool-eval-bench)...", t0)
    paths, harnesses = {}, {}
    for name in harness_names:
        paths[name], harnesses[name] = harness.fetch(name)
    prov = {"clocks_before": capture.clocks(), "idle": capture.idle_proof(port), "link_state": capture.link_state()}
    files = {}
    tool_eval = {}
    tool_eval_reports = {}
    observer = None
    smoothness_skip_reason = None
    staggered_probe = {"schema_version": 1, "available": False, "skipped": True, "status": "skipped", "skipped_reason": "quick check" if is_quick else "dry run", "repeats": []}
    batch_parity_probe = {"schema_version": 1, "available": False, "status": "skipped", "passed": None, "skipped_reason": "quick check" if is_quick else "dry run", "tokens_compared": 0, "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": []}
    vision_probe = {"schema_version": 1, "total_count": 3, "available": False, "status": "not_applicable", "passed_count": 0, "skipped_reason": "quick check" if is_quick else "dry run", "checks": []}
    context_probe = {"schema_version": 1, "declared_ctx": getattr(args, "context_window", None), "native_ctx": getattr(args, "native_context_window", None) or getattr(args, "context_window", None), "probe_native_ctx": bool(getattr(args, "probe_native_ctx", False)), "available": False, "skipped": True, "status": "skipped", "skipped_reason": "quick check" if is_quick else "dry run", "boundary_accepted": None, "probed_ctx": None}
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        if is_quick:
            smoothness_skip_reason = "skipped in --quick mode"
            prov["prefix_replay"] = {"available": False, "skipped": True, "status": "skipped", "reason": "skipped in --quick mode", "skipped_reason": "skipped in --quick mode"}
            _step(2, 2, "Running sparklab quick check (1 repeat x C1/C4, 15s window, ~2-3 min)...", t0)
            for csv_path in harness.run_sparklab(paths["sparklab"], args, out, quick=True):
                files[f"raw/{csv_path.name}"] = csv_path.read_bytes()
        elif not args.dry_run:
            _step(2, 4, "Warming up server (4 concurrent requests) and running sparklab (3 repeats x C1/C4/C8, 45s window, ~16 min)...", t0)
            harness.warmup_server(args.base_url, args.served_model or args.model_repo)
            if getattr(args, "no_smoothness_proxy", False):
                smoothness_skip_reason = "skipped via --no-smoothness-proxy"
            else:
                try:
                    observer = smoothness.SmoothnessObserverProxy(args.base_url, warmup_seconds=WARMUP_SECONDS).start()
                except Exception as e:
                    smoothness_skip_reason = f"loopback SSE observer unavailable ({type(e).__name__})"
                    print(f"Warning: {smoothness_skip_reason}; running sparklab directly.", file=sys.stderr, flush=True)
                    observer = None
            try:
                for csv_path in harness.run_sparklab(paths["sparklab"], args, out, quick=False, observer=observer):
                    files[f"raw/{csv_path.name}"] = csv_path.read_bytes()
            finally:
                if observer is not None:
                    observer.stop()
            _step(3, 4, "Running tool-eval-bench Hard Mode (think + no-think, ~10-40 min depending on tok/s)...", t0)
            for mode, p in harness.run_tool_eval(paths["tool-eval-bench"], args, out).items():
                raw_te = p.read_bytes()
                files[f"raw/tool-eval-{mode}.json"] = raw_te
                tool_eval[mode] = _tool_eval_score(p)
                try:
                    tool_eval_reports[mode] = json.loads(raw_te)
                except (ValueError, UnicodeDecodeError):
                    pass
            _step(4, 4, "Running bundle/2 probes (fidelity, 32K replay parity, staggered 4x16K, batch parity, vision, context), hashing weights, and signing bundle...", t0)
            served = args.served_model or args.model_repo
            if getattr(args, "skip_fidelity_probe", False):
                fid_probe = {"available": False, "status": "skipped", "reason": "skipped via --skip-fidelity-probe"}
            else:
                fid_probe = fidelity.probe_teacher_forced_nll(args.base_url, served)
                if fid_probe.get("available"):
                    print(
                        f"Fidelity NLL probe: {fid_probe['mean_nll']:.4f} nats ({fid_probe['tokens_scored']} tokens)",
                        file=sys.stderr,
                        flush=True,
                    )
                else:
                    print(
                        f"Fidelity NLL probe: unverified ({fid_probe.get('reason') or 'unavailable'})",
                        file=sys.stderr,
                        flush=True,
                    )
            fid_probe["tier"] = fidelity_tier
            fid_probe["tier_source"] = fidelity_tier_source
            prov["fidelity"] = fid_probe
            if getattr(args, "skip_prefix_replay", False):
                rep_probe = {"available": False, "skipped": True, "status": "skipped", "reason": "skipped via --skip-prefix-replay", "skipped_reason": "skipped via --skip-prefix-replay"}
            else:
                rep_probe = prefix_replay.probe_prefix_replay(
                    args.base_url,
                    served,
                    context_window=getattr(args, "context_window", None),
                )
                if rep_probe.get("available"):
                    print(
                        f"32K prefix replay: {rep_probe['prefill_32k_toks']:.1f} tok/s cold "
                        f"({rep_probe['cold_ttft_ms']:.0f} ms) -> {rep_probe['replay_ttft_ms']:.1f} ms warm "
                        f"({rep_probe['replay_speedup_x']:.1f}x)",
                        file=sys.stderr,
                        flush=True,
                    )
                else:
                    print(
                        f"32K prefix replay: skipped ({rep_probe.get('reason') or 'unavailable'})",
                        file=sys.stderr,
                        flush=True,
                    )
            prov["prefix_replay"] = rep_probe
            staggered_probe = probes_v2.probe_staggered_c4(
                args.base_url,
                served,
                context_window=getattr(args, "context_window", None),
                skip_reason="skipped via --skip-staggered" if getattr(args, "skip_staggered", False) else None,
            )
            print(
                f"Staggered 4x16K probe: {staggered_probe.get('status')}"
                + (f" (max_gap {staggered_probe['max_gap_ms']:.1f} ms)" if staggered_probe.get("available") and staggered_probe.get("max_gap_ms") is not None else ""),
                file=sys.stderr,
                flush=True,
            )
            batch_parity_probe = probes_v2.probe_batch_parity(
                args.base_url,
                served,
                skip_reason="skipped via --skip-batch-parity" if getattr(args, "skip_batch_parity", False) else None,
            )
            print(
                f"C8-vs-C1 batch parity: {batch_parity_probe.get('status')}"
                + (f" (top1 {batch_parity_probe['top1_match_rate']:.4f})" if batch_parity_probe.get("top1_match_rate") is not None else ""),
                file=sys.stderr,
                flush=True,
            )
            vis_skip = (
                "marked --text-only" if getattr(args, "text_only", False)
                else ("skipped via --skip-vision-probe" if getattr(args, "skip_vision_probe", False) else None)
            )
            vision_probe = probes_v2.probe_vision(args.base_url, served, skip_reason=vis_skip)
            print(
                f"Vision sanity probe: {vision_probe.get('status')} ({vision_probe.get('passed_count', 0)}/{vision_probe.get('total_count', 3)})",
                file=sys.stderr,
                flush=True,
            )
            context_probe = probes_v2.probe_context_boundary(
                args.base_url,
                served,
                context_window=getattr(args, "context_window", None),
                native_context_window=getattr(args, "native_context_window", None),
                probe_native_ctx=bool(getattr(args, "probe_native_ctx", False)),
                skip_reason="skipped via --skip-context-probe" if getattr(args, "skip_context_probe", False) else None,
            )
            print(
                f"Context boundary probe: {context_probe.get('status')}"
                + (f" (probed {context_probe['probed_ctx']})" if context_probe.get("probed_ctx") is not None else ""),
                file=sys.stderr,
                flush=True,
            )
            lanes = probes_v2.lane_fairness(staggered_probe)
            latency = ({"status": "skipped"} if getattr(args, "skip_tool_latency", False)
                       else probes_v2.probe_tool_latency(args.base_url, served))
            prov["agent_diagnostics"] = {"schema_version": 2, "tool_latency": latency, "lane_fairness": lanes}
            tool_text = latency["status"]
            if tool_text == "measured":
                tool_text = f"median {latency['median_ms']:.1f} ms, worst {latency['worst_ms']:.1f} ms (5 turns)"
            lane_text = lanes["status"]
            if lane_text == "measured":
                lane_text = f"p10 {lanes['p10_tps']:.2f} tok/s, p90/p10 {lanes['p90_over_p10']:.2f}x"
            if "lane_ttft_median_ms" in lanes:
                waits = ", ".join(f"{ms / 1000:.2f}" for ms in lanes["lane_ttft_median_ms"])
                peaks = "/".join(str(n) if n is not None else "?" for n in lanes["peak_output_lanes"])
                lane_text += f", median TTFT by lane (s) [{waits}], peak output lanes by repeat {peaks}"
            print(f"Unscored tool latency: {tool_text}\nUnscored C4 lane fairness: {lane_text}", file=sys.stderr)
        else:
            smoothness_skip_reason = "dry run"
            _step(4, 4, "Dry run: hashing weights and signing bundle...", t0)
            prov["fidelity"] = {"available": False, "status": "skipped", "tier": fidelity_tier, "tier_source": fidelity_tier_source, "reason": "dry run"}
            prov["prefix_replay"] = {"available": False, "skipped": True, "status": "skipped", "reason": "dry run", "skipped_reason": "dry run"}
    prov["clocks_after"] = capture.clocks()
    prov["kernel_errors"] = capture.kernel_errors(since=started)
    prov["container"] = capture.container_digest(args.container)
    prov["weights"] = (
        capture.unavailable("skipped in --quick mode")
        if is_quick
        else (preflight_weights if preflight_weights is not None else capture.hf_weight_hashes(args.model_repo, args.revision))
    )
    prov["raw_csv_sha256"] = {n: sha256_bytes(v) for n, v in files.items() if n.endswith(".csv")}
    rows = [r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())]
    s = summarize(rows)
    if rows:
        prov["thermal"] = summarize_thermal(rows, prov.get("clocks_before"), prov.get("clocks_after"))
    if observer is not None and observer.has_samples():
        smoothness_probe = observer.summarize(rows)
    else:
        smoothness_probe = smoothness.summarize_from_csv(
            rows,
            reason=smoothness_skip_reason or "no SSE streams observed",
            status="skipped" if smoothness_skip_reason else "unavailable",
        )
    err_counts = disclosure.build_error_counts(
        rows, smoothness_probe, tool_eval_reports.get("think"), tool_eval_reports.get("no_think"),
    )
    ttfat_ms = disclosure.extract_ttfat_ms(tool_eval_reports.get("think"))
    sysinfo = capture.system()
    digest = (prov["container"].get("repo_digests") or [prov["container"].get("image_id")])[0] if prov["container"].get("available") else None
    if isinstance(digest, str):
        m = re.search(r"sha256:[0-9a-f]{64}", digest)
        digest = m.group(0) if m else None
    # Public bundle: keep only image content digests, never the container name, tag or registry host (N4).
    prov["container"] = image_digest(prov["container"])
    fid_info = prov.get("fidelity") or {}
    rep_info = prov.get("prefix_replay") or {}
    extra_metrics = {}
    if fid_info.get("available") and isinstance(fid_info.get("mean_nll"), (int, float)):
        extra_metrics["fidelity_nll"] = fid_info["mean_nll"]
    if rep_info.get("available"):
        for mk, pk in (
            ("prefill_32k_toks", "prefill_32k_toks"),
            ("cold_32k_ttft_ms", "cold_ttft_ms"),
            ("replay_32k_ttft_ms", "replay_ttft_ms"),
            ("replay_32k_speedup_x", "replay_speedup_x"),
        ):
            if isinstance(rep_info.get(pk), (int, float)):
                extra_metrics[mk] = rep_info[pk]
        if isinstance(rep_info.get("reuse_ratio"), (int, float)):
            extra_metrics["replay_reuse_ratio"] = rep_info["reuse_ratio"]
        if isinstance(rep_info.get("greedy_parity_match"), bool):
            extra_metrics["replay_parity_match"] = rep_info["greedy_parity_match"]
    sm_summary = smoothness_probe.get("summary") if smoothness_probe.get("available") else None
    if isinstance(sm_summary, dict):
        for mk, sk in (
            ("ttft_p95_ms", "ttft_p95_c4_c8_ms"),
            ("itl_chunk_p99_c1_ms", "itl_chunk_p99_c1_ms"),
            ("itl_chunk_p95_c8_ms", "itl_chunk_p95_c8_ms"),
        ):
            if isinstance(sm_summary.get(sk), (int, float)):
                extra_metrics[mk] = sm_summary[sk]
    if staggered_probe.get("available") and isinstance(staggered_probe.get("max_gap_ms"), (int, float)):
        extra_metrics["staggered_c4_max_gap_ms"] = staggered_probe["max_gap_ms"]
    if ttfat_ms is not None:
        extra_metrics["ttfat_ms"] = ttfat_ms
    result = {
        "run_id": run_id,
        "submitter": args.submitter,
        "submitted_at": started,
        "spec_version": SPEC_VERSION,
        "harness_version": HARNESS_VERSION,
        "cli_version": __version__,
        "dry_run": bool(args.dry_run),
        "quick": is_quick,
        "signer_key_id": signer,
        "harnesses": harnesses,
        "model_repo": args.model_repo,
        "model_revision": args.revision,
        "quant": args.quant,
        "fidelity_tier": fidelity_tier,
        "context_window": args.context_window,
        "draft_model_repo": args.draft_model_repo,
        "draft_model_revision": args.draft_model_revision,
        "recipe_url": (getattr(args, "recipe_url", "") or "").strip() or None,
        "hardware": {
            "hardware_class": hw_class,
            "parallelism": args.parallelism,
            "interconnect": args.interconnect,
            "cable": args.cable,
            "cooling": args.cooling,
            "ambient_c": args.ambient_c,
            "wall_watts": getattr(args, "wall_watts", None),
            "wall_watts_idle": getattr(args, "wall_watts_idle", None),
            "start_state": (getattr(args, "start_state", "") or "").strip() or None,
            "kernel": sysinfo["kernel"],
            "driver_cuda": " / ".join(filter(None, [gpus[0]["driver"] if gpus else None, capture.cuda_version()])) or None,
            "clock_cap_mhz": args.clock_cap_mhz,
            "power_limit_w": gpus[0]["power_limit_w"] if gpus else None,
            "gpus": gpu_names,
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
            **{k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "repeats")},
            **err_counts,
            "quality_score": tool_eval.get("no_think"),
            "tool_eval_hard_score": tool_eval or None,
            **extra_metrics,
        },
        "repeat_values": s["repeat_values"],
        "retokenized": retokenized,
        "provenance": prov,
        "notes": args.notes,
    }
    if model_lineage is not None:
        result["model_lineage"] = model_lineage
    files["result.json"] = json.dumps(result, indent=2).encode()
    files["disclosure.json"] = json.dumps(disc_obj, indent=2).encode()
    for name, value in prov.items():
        files[f"provenance/{name}.json"] = json.dumps(value, indent=2).encode()
    for r_entry in rank_provenance:
        files[f"provenance/ranks/rank-{r_entry['rank']}.json"] = json.dumps(r_entry, indent=2).encode()
    for p_name, p_val in (
        ("smoothness", smoothness_probe),
        ("staggered_c4", staggered_probe),
        ("prefix_replay", prov.get("prefix_replay") or {"available": False, "skipped": True, "status": "skipped"}),
        ("batch_parity", batch_parity_probe),
        ("vision", vision_probe),
        ("context", context_probe),
    ):
        files[f"probes/{p_name}.json"] = json.dumps(p_val, indent=2).encode()
    bundle.write(files, out_path, key, started)
    print(f"Finished in {_fmt_elapsed(time.monotonic() - t0)} -> {out_path}", file=sys.stderr, flush=True)
    print(out_path)
    rep, _ = validate_members(bundle.read(out_path))
    if is_quick:
        for c in rep.checks:
            if c["kind"] == "integrity":
                mark = "PASS" if c["ok"] else "FAIL"
                print(f"  {mark}  [integrity] {c['label']}")
        print("Quick check complete (Tier 1, unranked; Certified rank checks skipped in --quick).")
    else:
        _print_report(rep)
    print("\n" + capture.format_markdown_receipt(result) + "\n", file=sys.stderr)
    if args.submit:
        submit_bundle(out_path, args.dataset, yes=args.yes)


def _print_report(rep, as_json=False):
    if as_json:
        print(json.dumps(rep.as_dict(), indent=2))
        return
    for c in rep.checks:
        mark = "PASS" if c["ok"] else "FAIL"
        show_note = bool(c["note"]) and (not c["ok"] or "flagged over 5%" in str(c["note"]))
        print(f"  {mark}  [{c['kind']}] {c['label']}" + (f"  ({c['note']})" if show_note else ""))
    print(f"level: {rep.level}")


def _input_failure(label, error, as_json):
    rep = Report()
    rep.add("integrity", label, False, str(error))
    _print_report(rep, as_json)
    sys.exit(1)


def _read_bundle(path, as_json=False):
    try:
        return bundle.read(path)
    except Exception as e:
        _input_failure("Bundle readable", e, as_json)


def cmd_validate(args):
    members = _read_bundle(args.bundle, args.json)
    try:
        keys = set(Path(args.keys).read_text(encoding="utf-8").split()) if args.keys else None
    except (OSError, UnicodeError) as e:
        _input_failure("Signer registry readable", e, args.json)
    rep, result = validate_members(members, keys)
    _print_report(rep, args.json)
    if rep.level == "rejected":
        sys.exit(1)
    if not args.json and result.get("model_lineage"):
        print(f"Signed model lineage: {lineage.summary(result['model_lineage'])}")
    if rep.level != "valid" and not args.integrity_only:
        sys.exit(2)


def cmd_verify(args):
    loaded = []
    for label, path in (("Original", args.original), ("Rerun", args.rerun)):
        rep, result = validate_members(_read_bundle(path, args.json))
        if result is None or rep.level != "valid":
            rep.add("rank", f"{label} is Harness-valid", False, "verification requires two Certified runs")
            _print_report(rep, args.json)
            sys.exit(1)
        loaded.append(result)
    rep = compare(*loaded)
    _print_report(rep, args.json)
    sys.exit(0 if rep.ok("integrity") and rep.ok("rank") else 1)


def cmd_check_dataset(args):
    rows = []
    try:
        with Path(args.jsonl).open(encoding="utf-8-sig") as source:
            for number, line in enumerate(source, 1):
                if not line.strip():
                    continue
                try:
                    rows.append(json.loads(line))
                except (ValueError, RecursionError) as e:
                    sys.exit(f"{args.jsonl} line {number}: invalid JSON ({e})")
    except (OSError, UnicodeError) as e:
        sys.exit(f"Cannot read {args.jsonl}: {e}")
    problems = check_dataset_rows(rows)
    for p in problems:
        print(f"  FAIL  {p}")
    print(f"{len(rows)} rows, {len(problems)} problems")
    sys.exit(1 if problems else 0)


PREVIEW_CSV_LINES = 40
PREVIEW_JSON_BYTES = 64 * 1024


def describe_upload(members):
    """List every file and size, then show bounded previews of results, provenance and raw evidence."""
    lines = ["Files in the bundle:"]
    for name in sorted(members):
        lines.append(f"  {name}  ({len(members[name])} bytes)")
    shown = (
        ["result.json"]
        + (["disclosure.json"] if "disclosure.json" in members else [])
        + sorted(n for n in members if n.startswith("probes/"))
        + sorted(n for n in members if n.startswith("provenance/"))
        + sorted(n for n in members if n.startswith("raw/"))
    )
    for name in shown:
        if name not in members:
            continue
        data = members[name]
        lines.append("")
        lines.append(f"----- {name} -----")
        if name.endswith(".csv"):
            text = data.decode("utf-8", errors="replace")
            rows = text.splitlines()
            lines.extend(rows[:PREVIEW_CSV_LINES])
            if len(rows) > PREVIEW_CSV_LINES:
                lines.append(f"... {len(rows) - PREVIEW_CSV_LINES} more lines (sha256 {sha256_bytes(data)})")
        elif len(data) > PREVIEW_JSON_BYTES:
            lines.append(data[:PREVIEW_JSON_BYTES].decode("utf-8", errors="replace"))
            lines.append(f"... truncated, {len(data)} bytes in total (sha256 {sha256_bytes(data)})")
        else:
            lines.append(data.decode("utf-8", errors="replace"))
    return "\n".join(lines)


def confirm_upload(members, dataset, yes=False, ask=input, interactive=None):
    print("Public upload preview (CC-BY-4.0). Large files may be truncated here. Review the full archive before approving.")
    print(describe_upload(members))
    interactive = sys.stdin.isatty() if interactive is None else interactive
    if not interactive:
        # B6: an agent can pass --yes by itself, so without a terminal a human must also set the consent variable.
        if yes and os.environ.get("RECEIPTBENCH_CONSENT") == "publish":
            return
        sys.exit("Not uploaded: there is no terminal to confirm. A person must read the preview above and, if they agree to "
                 "publish it publicly under CC-BY-4.0, re-run with --yes and RECEIPTBENCH_CONSENT=publish.")
    if yes:
        return
    if ask(f"Upload this bundle as a pull request on {dataset}? [y/N] ").strip().lower() not in ("y", "yes"):
        sys.exit("Not uploaded.")


def print_target(dataset):
    bar = "=" * 60
    kind = "TEST dataset" if hub.is_test_dataset(dataset) else "PRODUCTION dataset"
    print(bar)
    print(f"TARGET DATASET: {dataset}  ({kind})")
    if not hub.is_test_dataset(dataset):
        print("This is production. Use --dataset " + hub.TEST + " to try the test dataset.")
    print(bar)


def submit_bundle(path, dataset=hub.DATASET, check_only=False, yes=False):
    members = _read_bundle(path)
    rep, result = validate_members(members)
    if rep.level == "rejected":
        _print_report(rep)
        sys.exit("The bundle failed integrity checks, so it was not submitted.")
    if result.get("dry_run"):
        sys.exit("Dry-run bundles are not submitted.")
    if result.get("quick"):
        sys.exit("Quick-check bundles (Tier 1) are local only and cannot be submitted. Run without --quick for a Certified ranked run.")
    if rep.level != "valid":
        _print_report(rep)
        sys.exit(
            f"The bundle failed Certified rank checks (level: {rep.level}), so the ReceiptBench bot would reject it. "
            "Fix the failed checks above and re-run. Nothing was uploaded."
        )
    claimed = result.get("submitter")
    claimed = claimed.strip() if isinstance(claimed, str) else ""
    if not claimed:
        sys.exit("This signed receipt has no Hugging Face username. Re-run with --submitter set to your Hugging Face username. Nothing was uploaded.")
    try:
        row_schema.check_result_size(members)
        if result.get("quant") is not None:
            try:
                row_schema._str(result.get("quant"), "quant", 32, row_schema.QUANT)
            except row_schema.RowError as e:
                raise row_schema.RowError(f"{e} (use 1-32 chars of A-Za-z0-9._+- with no spaces, e.g. EXL3-4bpw or Q4_K_M)") from None
        row_schema.build_row(
            result,
            f"submissions/{result.get('run_id', '')}.rbz",
            "0" * 64,
            1,
            claimed,
            capture.now(),
        )
    except row_schema.RowError as e:
        sys.exit(f"Bundle would be rejected by the ReceiptBench bot: {e}. Nothing was uploaded.")
    if check_only:
        _print_report(rep)
        if result.get("model_lineage"):
            print(f"Signed model lineage: {lineage.summary(result['model_lineage'])}")
        saved_user = ""
        try:
            if hub.current_token():
                saved_user = (hub.whoami() or "").strip()
        except (SystemExit, Exception):
            pass
        if saved_user and claimed.lower() != saved_user.lower():
            sys.exit(
                f"Bundle submitter {claimed!r} does not match your saved Hugging Face login {saved_user!r}. "
                "Sign in as the named submitter, or re-run with your intended username. Nothing was uploaded."
            )
        print("Check only: nothing was uploaded and no sign-in was requested.")
        print_target(dataset)
        if saved_user:
            print("Local checks passed. Run submit without --check to open a pull request.")
        else:
            print(f"Local checks passed. Sign in to Hugging Face as {claimed!r} when you submit.")
        return
    if not hub.is_test_dataset(dataset):
        print(f"WARNING: target dataset {dataset} is the PRODUCTION results dataset.", file=sys.stderr)
    hub.sign_in()
    user = hub.whoami()
    if not user or claimed.lower() != user.lower():
        sys.exit(f"This bundle names submitter {claimed or '(none)'!r} but you are signed in to Hugging Face as {user or '(unknown)'!r}. "
                 "The bot only accepts a bundle whose submitter is the pull request author. Re-run with --submitter set to your Hugging Face username.")
    confirm_upload(members, dataset, yes)
    url = hub.open_submission_pr(path, result["run_id"], f"Submit {result['model_repo']} on {result['hardware']['hardware_class']}", dataset)
    print(f"Submitted as a pull request: {url}")
    if dataset == hub.PROD:
        pr = re.fullmatch(r"https://huggingface\.co/datasets/receiptbench/results/discussions/([1-9][0-9]*)/?", url)
        if pr:
            print(f"Track on ReceiptBench: https://receiptbench.dev/submit?pr={pr[1]}#status")


def cmd_submit(args):
    submit_bundle(Path(args.bundle), args.dataset, check_only=args.check, yes=args.yes)



def delete_run(run_id, dataset, yes_prod=False, test_only=False, api=None):
    if test_only and not hub.is_test_dataset(dataset):
        sys.exit(f"delete-test only works on a test dataset (for example {hub.TEST}), not {dataset}.")
    if dataset == hub.PROD and not yes_prod:
        sys.exit(f"Refusing to delete from the production dataset {hub.PROD}. Add --yes-prod if you really mean it.")
    api = api or hub._hub().HfApi()
    ops_mod = hub._hub()
    parent = api.repo_info(dataset, repo_type="dataset", revision="main").sha
    try:
        rows = hub.load_rows(api, dataset, revision=parent)
    except hub.DatasetRowsError as e:
        sys.exit("Not changed: " + str(e))
    keep = [r for r in rows if r.get("run_id") != run_id]
    source_prs = {r["pr"] for r in rows if r.get("run_id") == run_id and type(r.get("pr")) is int}
    path = f"submissions/{run_id}.rbz"
    ops = []
    if len(keep) != len(rows):
        ops.append(ops_mod.CommitOperationAdd(path_in_repo=hub.RUNS, path_or_fileobj=hub.dump_rows(keep)))
    if api.file_exists(dataset, path, repo_type="dataset", revision=parent):
        ops.append(ops_mod.CommitOperationDelete(path_in_repo=path))
    pending = []
    for pr in api.get_repo_discussions(dataset, repo_type="dataset", discussion_type="pull_request", discussion_status="open"):
        if pr.num in source_prs:
            pending.append((pr.num, None))
            continue
        ref = f"refs/pr/{pr.num}"
        head = api.repo_info(dataset, repo_type="dataset", revision=ref).sha
        if not api.file_exists(dataset, path, repo_type="dataset", revision=head):
            continue
        details = api.get_discussion_details(dataset, pr.num, repo_type="dataset")
        try:
            paths = hub.changed_submission_paths(api, dataset, pr.num, details) if details.status == "open" else set()
        except hub.DiscussionDiffError as e:
            sys.exit("Not changed: " + str(e))
        if path in paths and api.repo_info(dataset, repo_type="dataset", revision=ref).sha == head:
            pending.append((pr.num, head))
    if ops:
        try:
            api.create_commit(dataset, repo_type="dataset", operations=ops, parent_commit=parent, commit_message=f"Delete run {run_id}")
        except Exception as e:
            if getattr(getattr(e, "response", None), "status_code", None) in (409, 412):
                sys.exit("Not changed: the dataset changed during deletion. Retry against the new dataset state.")
            raise
    elif pending and api.repo_info(dataset, repo_type="dataset", revision="main").sha != parent:
        sys.exit("Not changed: the dataset changed during deletion. Retry against the new dataset state.")
    closed = []
    for num, head in pending:
        if head and api.repo_info(dataset, repo_type="dataset", revision=f"refs/pr/{num}").sha != head:
            print(f"PR #{num} changed during deletion and was left open.", file=sys.stderr)
            continue
        api.change_discussion_status(dataset, num, "closed", repo_type="dataset", comment=f"Closed: run {run_id} was deleted.")
        closed.append(num)
    if not ops and not closed:
        print(f"Nothing to delete: {run_id} is not in {dataset}.")
        return False
    print(f"Deleted {run_id} from {dataset}" + (f" and closed PR {', '.join('#' + str(n) for n in closed)}" if closed else "") + ".")
    return True


def cmd_admin_delete(args):
    delete_run(args.run_id, args.dataset, yes_prod=getattr(args, "yes_prod", False), test_only=args.test_only)


def cmd_admin_manage(args):
    from . import manage
    actor = args.actor or os.environ.get("GITHUB_ACTOR") or ""
    run_id = getattr(args, "run_id", "")
    try:
        entry = manage.manage(args.action, run_id, args.dataset, actor, args.reason,
                              confirm=getattr(args, "confirm", None) or None, dry_run=args.dry_run,
                              recipe_url=getattr(args, "recipe_url", None))
    except manage.ManageError as e:
        sys.exit("Not changed: " + str(e))
    line = json.dumps(entry, sort_keys=True)
    print(line)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("### Listing change\n\n```json\n" + line + "\n```\n")


def cmd_admin_fixture(args):
    from .fixture import make_fixture
    result = make_fixture(Path(args.out), run_id=args.run_id, key=bundle.keygen(args.key), submitter=args.submitter)
    print(args.out)
    print(f"run_id {result['run_id']}")


def main(argv=None):
    p = argparse.ArgumentParser(prog="receiptbench", description="Comparable numbers. Actual receipts.")
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd", required=True)

    versions = sub.add_parser("versions", help="show the installed CLI, spec, bundle format and benchmark commits offline")
    versions.add_argument("--json", action="store_true", help="print machine-readable version metadata")
    versions.set_defaults(fn=cmd_versions)

    k = sub.add_parser("keygen", help="create your ed25519 signing key")
    k.add_argument("--key")
    k.set_defaults(fn=cmd_keygen)

    r = sub.add_parser(
        "run", allow_abbrev=False, help="benchmark a server and save a signed receipt",
        usage="%(prog)s [--quick | --dry-run | --submit] [options] [--launch-args -- SERVER_ARGS...]",
        description="Run a local Certified benchmark by default (about 20–35 min or longer).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""Examples
  receiptbench run --quick
  receiptbench run --base-url http://localhost:8000 --cooling "stock air"
  receiptbench run --submit
  receiptbench run --launch-args -- --parallel 8 --ctx-size 32768

With --launch-args --, everything after the separator describes the server.
Put all ReceiptBench options first. Review the full archive before publishing.""",
    )
    mode = r.add_argument_group("run mode")
    mode.add_argument("--quick", action="store_true", help="local smoke test (2–3 min, unranked, no upload)")
    mode.add_argument("--dry-run", action="store_true", help="fetch harnesses and record provenance without benchmarking")
    mode.add_argument("--submit", action="store_true", help="sign in before benchmarking and review the public upload afterwards")

    model = r.add_argument_group("server and model")
    model.add_argument("--base-url", default="", metavar="URL", help="HTTP(S) engine URL (default: discover a local server)")
    model.add_argument("--model-repo", default="", metavar="ORG/MODEL", help="Hugging Face model repository")
    model.add_argument("--served-model", metavar="ID", help="exact ID from /v1/models for an alias or a multi-model server")
    model.add_argument("--revision", default="", metavar="SHA", help="40-character commit (default: resolve HEAD)")
    model.add_argument("--tokenizer-repo", default="", metavar="ORG/MODEL", help="base tokenizer if the weights lack tokenizer.json")
    model.add_argument("--engine", default="", choices=["", *ENGINES], metavar="ENGINE", help=", ".join(ENGINES))
    model.add_argument("--engine-version", default="", metavar="VERSION")
    model.add_argument("--quant", default="", help="quantization label such as FP8 or Q4_K_M")
    model.add_argument("--context-window", type=int, metavar="TOKENS")
    model.add_argument("--spec-decoding", default="none", choices=["none", "ngram", "draft", "eagle", "mtp"])
    model.add_argument("--draft-model-repo", metavar="ORG/MODEL")
    model.add_argument("--draft-model-revision", metavar="SHA")
    model.add_argument("--launch-args", nargs="*", default=[], metavar="ARG", help="record server arguments as metadata (see examples)")
    model.add_argument("--container", help="Docker container serving the model")

    rig = r.add_argument_group("hardware and operating conditions")
    rig.add_argument("--cooling", help="cooling used during the run", default="")
    rig.add_argument("--cable", default="", help="connection between boxes in a multi-node rig")
    rig.add_argument("--hardware-class", choices=HARDWARE_CLASSES, metavar="CLASS", help="override auto-detection with one of " + ", ".join(HARDWARE_CLASSES))
    rig.add_argument("--nodes", type=int, default=None, help="number of nodes (default: auto-detect)")
    rig.add_argument("--parallelism", default="")
    rig.add_argument("--interconnect", default="")
    rig.add_argument("--clock-cap-mhz", type=int, metavar="MHZ")
    rig.add_argument("--ambient-c", type=float, help="room temperature in Celsius (-100 to 100)")
    rig.add_argument("--wall-watts", type=float, help="whole-system power under load in watts")
    rig.add_argument("--wall-watts-idle", type=float, help="whole-system power at idle in watts")
    rig.add_argument("--start-state", default="", choices=["", *START_STATES], metavar="STATE", help="thermal state before warmup: " + " or ".join(START_STATES))

    probes = r.add_argument_group("optional measurements")
    probes.add_argument("--fidelity-tier", default="", choices=["", *FIDELITY_TIERS], metavar="TIER", help="override inferred precision: " + ", ".join(FIDELITY_TIERS))
    probes.add_argument("--skip-prefix-replay", action="store_true", help="skip the 32K prefix-cache replay probe")
    probes.add_argument("--skip-fidelity-probe", action="store_true", help="skip the teacher-forced NLL probe")
    probes.add_argument("--skip-staggered", action="store_true", help="skip the staggered 4x16K mixed prefill+decode probe")
    probes.add_argument("--skip-tool-latency", action="store_true", help="skip the unscored six-turn mock tool loop")
    probes.add_argument("--skip-batch-parity", action="store_true", help="skip the C8-vs-C1 greedy batch-parity probe")
    probes.add_argument("--skip-vision-probe", action="store_true", help="skip the 3-image vision sanity probe")
    probes.add_argument("--text-only", action="store_true", help="mark model text-only (sets vision probe not_applicable)")
    probes.add_argument("--skip-context-probe", action="store_true", help="skip the live context boundary probe")
    probes.add_argument("--probe-native-ctx", action="store_true", help="probe full declared native context window instead of 128K default")
    probes.add_argument("--native-context-window", type=int, metavar="TOKENS", help="model native context window when larger than --context-window")
    probes.add_argument("--no-smoothness-proxy", action="store_true", help="disable the passive loopback SSE observer during sparklab")

    disc = r.add_argument_group("bundle/2 disclosure and routing")
    routing_group = disc.add_mutually_exclusive_group()
    routing_group.add_argument("--routing-exact", dest="routing_exact", action="store_true", default=None, help="declare zero runtime expert/token pruning (verified by batch parity)")
    routing_group.add_argument("--no-routing-exact", dest="routing_exact", action="store_false", default=None, help="declare runtime routing approximation or pruning")
    disc.add_argument("--pruning-flag", action="append", default=[], metavar="FLAG", help="repeatable runtime pruning or coalescing flag name")
    disc.add_argument("--disclose-env", action="append", default=[], metavar="KEY=VAL", help="repeatable serving env var (filtered through strict non-secret allowlist)")
    disc.add_argument("--env-file", default=None, metavar="FILE", help="file of KEY=VAL serving env vars (filtered through strict non-secret allowlist)")
    disc.add_argument("--weights-dir", default=None, metavar="DIR", help="local served weights directory to compute streaming SHA-256 manifest digest")
    disc.add_argument("--spec-decoding-mode", default=None, choices=["none", "ngram", "draft", "eagle", "mtp"], help="speculative decoding mode for disclosure.json (alias for --spec-decoding)")
    disc.add_argument("--kv-cache-dtype", default=None, metavar="DTYPE", help="declared KV cache dtype (e.g. bf16, fp8, q8_0, q4_0)")
    disc.add_argument("--total-params-b", type=float, default=None, metavar="B", help="total model parameters in billions (for size-class badge)")
    disc.add_argument("--active-params-b", type=float, default=None, metavar="B", help="active model parameters in billions (for MoE models)")
    disc.add_argument("--setup-completeness", default=None, choices=["full", "partial", "private"], help="setup disclosure completeness (default: partial)")
    disc.add_argument("--single-mode-model", action="store_true", default=False, help="declare that the model has no native thinking toggle")
    disc.add_argument("--rank-provenance", action="append", default=[], metavar="FILE", help="repeatable JSON file of peer-node GPU provenance for multi-node runs")

    output = r.add_argument_group("receipt and publication")
    output.add_argument("--out", metavar="FILE", help="where to save the signed .rbz archive")
    output.add_argument("--submitter", default="", help="Hugging Face username (must match your sign-in for upload)")
    output.add_argument("--recipe-url", default="", metavar="URL", help="HTTPS link to your setup guide")
    output.add_argument("--notes", default="", help="notes included in the archive")
    output.add_argument("--key", metavar="FILE", help="local signing key path")
    output.add_argument("--dataset", default=hub.DATASET, help="target results dataset")
    output.add_argument("--yes", action="store_true", help="skip the interactive upload prompt (noninteractive consent still required)")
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
    s.add_argument("--yes", action="store_true", help="skip the upload confirmation (the preview still prints)")
    s.set_defaults(fn=cmd_submit)

    a = sub.add_parser("admin", help="maintainer tools for the results datasets")
    asub = a.add_subparsers(dest="admin_cmd", required=True)
    dt = asub.add_parser("delete-test", help="remove a run row and its bundle from a test dataset")
    dt.add_argument("run_id")
    dt.add_argument("--dataset", default=hub.TEST)
    dt.set_defaults(fn=cmd_admin_delete, test_only=True)
    dr = asub.add_parser("delete-run", help="remove a run row and its bundle; refuses the production dataset without --yes-prod")
    dr.add_argument("run_id")
    dr.add_argument("--dataset", required=True)
    dr.add_argument("--yes-prod", action="store_true")
    dr.set_defaults(fn=cmd_admin_delete, test_only=False)
    for act in ("promote", "hide", "unhide"):
        mp = asub.add_parser(act, help=act + " a listed run (writes an audit line to audit.jsonl on the dataset)")
        mp.add_argument("run_id")
        mp.add_argument("--dataset", choices=["results-test", "results"], default="results-test")
        mp.add_argument("--reason", required=True)
        mp.add_argument("--dry-run", action="store_true")
        mp.set_defaults(fn=cmd_admin_manage, action=act)
    mg = asub.add_parser("manage", help="promote, hide, unhide, set-recipe or delete a run (used by the manage-listings workflow)")
    mg.add_argument("action", choices=["promote", "hide", "unhide", "delete", "set-recipe"])
    mg.add_argument("--run-id", required=True)
    mg.add_argument("--dataset", choices=["results-test", "results"], default="results-test")
    mg.add_argument("--reason", required=True)
    mg.add_argument("--actor", default="", help="GitHub actor; must be beastllama")
    mg.add_argument("--confirm", default="", help="for delete on results: must equal the run_id")
    mg.add_argument("--recipe-url", default="", help="for set-recipe: https:// URL to the deployment recipe repo or guide (blank clears)")
    mg.add_argument("--dry-run", action="store_true")
    mg.set_defaults(fn=cmd_admin_manage)

    mf = asub.add_parser("make-fixture", help="write a signed test fixture bundle (test dataset only)")
    mf.add_argument("--out", default="receiptbench-test-fixture.rbz")
    mf.add_argument("--run-id")
    mf.add_argument("--submitter", required=True, help="your Hugging Face username; the bot only accepts it from that account's pull request")
    mf.add_argument("--key", help="signing key (default: your receiptbench key, created if missing)")
    mf.set_defaults(fn=cmd_admin_fixture)

    p.add_argument("--allow-root", action="store_true", help="allow running as root (not recommended: the harnesses are third-party code)")
    argv = list(sys.argv[1:] if argv is None else argv)
    launch_tail = None
    if "--" in argv:
        separator = argv.index("--")
        if separator and argv[separator - 1] == "--launch-args" and "run" in argv[:separator]:
            launch_tail = argv[separator + 1:]
            argv = argv[:separator]
    args = p.parse_args(argv)
    if launch_tail is not None:
        args.launch_args = launch_tail
    if hasattr(os, "geteuid") and os.geteuid() == 0 and not args.allow_root:
        sys.exit("Refusing to run as root. The harnesses are third-party code. Run as your normal user; to read the kernel log, "
                 "add your user to the systemd-journal group. Pass --allow-root only if you accept that risk.")
    args.fn(args)


if __name__ == "__main__":
    main()
