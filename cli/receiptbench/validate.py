import csv
import json
import re
from decimal import Decimal

from . import bundle, lineage
from .metrics import finite_number, parse_csv, summarize, summarize_thermal, workload_worst_spread
from .pins import (BUNDLE_FORMAT, CONCURRENCY, ENGINES, FIDELITY_TIERS, HARDWARE_CLASSES, HARNESSES, MEASURE_SECONDS, NOISE_FAIL, NOISE_FLAG,
                   QUALITY_TOLERANCE_POINTS, REPEATS, SPARKLAB_SAMPLING, SPEC_VERSION, TOLERANCE,
                   TOOL_EVAL_MIN_COMPLETION, TOOL_EVAL_SCENARIOS, UNKNOWN_GPU_NAMES, WORKLOADS)
from .rows import MAX_REPEATS, SUBMITTER

SHA40 = re.compile(r"^[0-9a-f]{40}$")
MULTI_BOX = {"spark-2x", "spark-3x", "spark-4x"}
LEVELS = ("submitted", "valid", "verified", "reference")
TOOL_EVAL_POINTS = {"pass": 2, "partial": 1, "fail": 0}
TOOL_EVAL_INFRA_ERRORS = {"timeout", "connection_error", "server_error"}


class Report:
    def __init__(self):
        self.checks = []

    def add(self, kind, label, ok, note=""):
        self.checks.append({"kind": kind, "label": label, "ok": bool(ok), "note": note})

    def ok(self, kind):
        return all(c["ok"] for c in self.checks if c["kind"] == kind)

    @property
    def level(self):
        if not self.ok("integrity"):
            return "rejected"
        return "valid" if self.ok("rank") else "submitted"

    def as_dict(self):
        return {"level": self.level, "checks": self.checks}


def _text(x):
    return x if isinstance(x, str) else ""


def _dict(x):
    """x if it is a dict, else an empty dict, so attacker-shaped JSON can never make .get crash."""
    return x if isinstance(x, dict) else {}


def validate_members(members, registered_keys=None):
    rep = Report()
    sig_ok, note, manifest = bundle.verify_signature(members)
    rep.add("integrity", "Bundle signature valid", sig_ok, "" if sig_ok else note)
    if not manifest:
        return rep, None
    if not isinstance(manifest, dict):
        rep.add("integrity", "manifest.json is an object", False)
        return rep, None
    rep.add("integrity", "Bundle format " + BUNDLE_FORMAT, manifest.get("format") == BUNDLE_FORMAT)
    listed = _dict(manifest.get("files", {}))
    present = set(members) - {bundle.MANIFEST, bundle.SIGNATURE}
    missing = sorted(set(listed) - present)
    extra = sorted(present - set(listed))
    bad = sorted(n for n in set(listed) & present if bundle.sha256_bytes(members[n]) != listed[n])
    problems = [p for p in (missing and "missing " + ", ".join(missing), extra and "unlisted " + ", ".join(extra), bad and "hash mismatch " + ", ".join(bad)) if p]
    rep.add("integrity", "Every file matches the manifest", not problems, "; ".join(problems))
    if registered_keys is not None:
        rep.add("integrity", "Signing key registered to the submitter", manifest["signer_key_id"] in registered_keys)
    try:
        result = json.loads(members["result.json"])
    except (KeyError, ValueError, RecursionError):
        rep.add("integrity", "result.json readable", False)
        return rep, None
    if not isinstance(result, dict):
        rep.add("integrity", "result.json is an object", False)
        return rep, None
    rep.add("integrity", "result.json readable", True)
    rep.add("integrity", "Signer key recorded in result", result.get("signer_key_id") == manifest.get("signer_key_id"))
    if "model_lineage" in result:
        label = "Model lineage matches signed observations"
        try:
            view = lineage.checked(result)
            # The CLI signs the weight manifest both inline and as a standalone
            # file. Do not accept competing accounts of the same observation.
            raw_weights = members.get("provenance/weights.json")
            if raw_weights is not None or "hf_base_model" in view["evidence"]:
                try:
                    weights = json.loads(raw_weights) if raw_weights is not None else None
                except (ValueError, RecursionError):
                    raise ValueError("unreadable weight evidence") from None
                if not isinstance(weights, dict) or weights != result["provenance"].get("weights"):
                    raise ValueError("weight evidence differs from result.json")
            rep.add("integrity", label, True)
        except (ValueError, RecursionError) as e:
            rep.add("integrity", label, False, str(e))
    check_rank(rep, result, members)
    return rep, result


def requires_nvidia_proof(hw_class, gpu_names):
    if _text(hw_class).startswith(("spark-", "rtx-", "h100", "l40s")):
        return True
    # Mixed and unsupported GPU counts are recorded as custom. They still
    # need the same clock and kernel evidence as named NVIDIA classes.
    return hw_class == "custom" and isinstance(gpu_names, list) and any(
        re.search(r"\b(NVIDIA|GeForce|RTX|GB10|H100|L40S)\b", _text(name), re.I)
        for name in gpu_names
    )


def check_rank(rep, r, members):
    def add(label, ok, note=""):
        rep.add("rank", label, ok, note)

    add(
        "Full Certified run, not a dry or quick run",
        not r.get("dry_run") and not r.get("quick"),
        "dry runs and --quick checks never rank" if (r.get("dry_run") or r.get("quick")) else "",
    )
    add("Spec version " + SPEC_VERSION, r.get("spec_version") == SPEC_VERSION)
    for name, pin in HARNESSES.items():
        h = _dict(_dict(r.get("harnesses", {})).get(name, {}))
        add(f"Official {name} at pinned commit", h.get("head") == pin["commit"] and h.get("clean") is True,
            f"expected clean checkout at {pin['commit'][:12]}")
    add("Model pinned to a commit revision", bool(SHA40.match(_text(r.get("model_revision")))))
    hw = _dict(r.get("hardware", {}))
    hw_class = _text(hw.get("hardware_class"))
    add("Hardware class recognized", hw_class in HARDWARE_CLASSES)
    add("Cooling declared", bool(_text(hw.get("cooling")).strip()), "the only field you type by hand")
    if hw_class in MULTI_BOX:
        add("Cable declared for a multi-box rig", bool(_text(hw.get("cable")).strip()))
    m = _dict(r.get("metrics", {}))
    engine = _dict(r.get("software")).get("engine")
    model = _check_sparklab(add, members, m, _dict(r.get("repeat_values")), engine)
    retok = _dict(r.get("retokenized", {}))
    add("Tokens re-counted on the client, matched", retok.get("match") is True, retok.get("reason", "") if isinstance(retok.get("reason", ""), str) else "")
    _check_tool_eval(add, members, m, model)
    p = _dict(r.get("provenance", {}))
    add("Idle-port proof captured", bool(_dict(_dict(p.get("idle", {})).get("listening", {})).get("available")))
    sys_os = str(_dict(hw.get("system", {})).get("os") or "").lower()
    if requires_nvidia_proof(hw_class, hw.get("gpus")):
        add("GPU clock snapshots before and after", bool(_dict(p.get("clocks_before", {})).get("available") and _dict(p.get("clocks_after", {})).get("available")))
        if sys_os != "windows":
            k = _dict(p.get("kernel_errors", {}))
            lines = k.get("lines") if isinstance(k.get("lines"), list) else []
            add("Kernel error log empty", bool(k.get("available")) and not lines, (k.get("reason") if isinstance(k.get("reason"), str) else "") or f"{len(lines)} lines")
    add("Weights hashed", bool(_dict(p.get("weights", {})).get("files")))
    _check_optional_probes(add, r, m, members)


def _check_optional_probes(add, r, metrics, members):
    """Validate optional v0.3 fidelity and 32K prefix-replay claims against signed provenance files."""
    ft = r.get("fidelity_tier")
    if ft is not None:
        add("Fidelity tier recognized", ft in FIDELITY_TIERS, f"expected one of: {', '.join(FIDELITY_TIERS)}")

    claimed_nll = metrics.get("fidelity_nll")
    if claimed_nll is not None or "provenance/fidelity.json" in members:
        try:
            fprov = _dict(json.loads(members["provenance/fidelity.json"]))
        except (KeyError, ValueError, RecursionError):
            fprov = None
        if claimed_nll is not None:
            ok = bool(fprov and fprov.get("available") is True and _matches_number(claimed_nll, fprov.get("mean_nll")))
            add("Fidelity NLL matches signed probe provenance", ok, "signed metric differs from provenance/fidelity.json" if not ok else "")

    replay_map = (
        ("prefill_32k_toks", "prefill_32k_toks"),
        ("cold_32k_ttft_ms", "cold_ttft_ms"),
        ("replay_32k_ttft_ms", "replay_ttft_ms"),
        ("replay_32k_speedup_x", "replay_speedup_x"),
    )
    has_replay_claim = any(metrics.get(mk) is not None for mk, _ in replay_map)
    if has_replay_claim:
        try:
            rprov = _dict(json.loads(members["provenance/prefix_replay.json"]))
        except (KeyError, ValueError, RecursionError):
            rprov = None
        if not rprov or rprov.get("available") is not True:
            add("32K prefix-replay metrics match signed provenance", False, "missing or unavailable provenance/prefix_replay.json")
        else:
            drift = [
                mk for mk, pk in replay_map
                if metrics.get(mk) is not None and not _matches_number(metrics.get(mk), rprov.get(pk))
            ]
            add("32K prefix-replay metrics match signed provenance", not drift, ", ".join(drift))

    if "provenance/thermal.json" in members:
        try:
            tprov = _dict(json.loads(members["provenance/thermal.json"]))
        except (KeyError, ValueError, RecursionError):
            tprov = None
        if tprov and tprov.get("available"):
            raw = [v for n, v in members.items() if n.startswith("raw/") and n.endswith(".csv")]
            csv_rows = []
            for data in raw:
                try:
                    csv_rows.extend(parse_csv(data.decode()))
                except (csv.Error, UnicodeError):
                    pass
            if csv_rows:
                snapshots = []
                for path in ("provenance/clocks_before.json", "provenance/clocks_after.json"):
                    try:
                        snapshot = json.loads(members.get(path, b"{}"))
                    except (ValueError, RecursionError):
                        snapshot = None
                    if not isinstance(snapshot, dict):
                        add("Thermal clock snapshot readable", False, path + " must contain a JSON object")
                        return
                    snapshots.append(snapshot)
                expected_t = summarize_thermal(csv_rows, *snapshots)
                ok = (
                    _matches_number(tprov.get("worst_spread_pct"), expected_t.get("worst_spread_pct"))
                    and (expected_t.get("c1_draft_drift_pct") is None or _matches_number(tprov.get("c1_draft_drift_pct"), expected_t.get("c1_draft_drift_pct")))
                )
                add("Thermal summary matches raw CSV telemetry", ok, "provenance/thermal.json disagrees with raw CSV" if not ok else "")


def _matches_number(value, expected):
    return type(value) in (float, int) and value == expected


def _integer_csv(value, minimum=0):
    value = finite_number(value)
    return int(value) if value is not None and value.is_integer() and value >= minimum else None


def _check_sparklab(add, members, metrics, repeats, engine):
    raw = [v for n, v in members.items() if n.startswith("raw/") and n.endswith(".csv")]
    max_rows = MAX_REPEATS * len(WORKLOADS) * len(CONCURRENCY)
    rows = []
    try:
        for data in raw:
            rows.extend(parse_csv(data.decode(), max_rows=max_rows - len(rows)))
    except (csv.Error, UnicodeError):
        add("SparkLab CSV evidence readable", False, f"expected UTF-8 CSV with up to {max_rows} total measurement rows")
        return None
    add("SparkLab CSV evidence readable", bool(rows), "expected measurement rows")
    if not rows:
        return None

    models = {row.get("model") for row in rows}
    model = next(iter(models)) if len(models) == 1 else None
    add("One served model in all SparkLab rows", bool(model and model.strip()))
    pin = HARNESSES["sparklab"]["commit"]
    commits = [_text(row.get("git_hash")) for row in rows]
    # Git's --short honors core.abbrev, with a minimum of four characters.
    add("SparkLab CSV records the pinned commit", all(len(commit) >= 4 and pin.startswith(commit) for commit in commits),
        f"expected a Git abbreviation of {pin[:12]}")
    add("SparkLab engine matches the signed result", engine in ENGINES and all(row.get("engine") == engine for row in rows))
    add("SparkLab CSV records the pinned sampling settings",
        all(finite_number(row.get(field)) == value for row in rows for field, value in SPARKLAB_SAMPLING.items()),
        ", ".join(f"{field}={value}" for field, value in SPARKLAB_SAMPLING.items()))
    grid = {(row.get("workload"), _integer_csv(row.get("concurrency")), _integer_csv(row.get("repeat"), 1)) for row in rows}
    repeat_count = len({repeat for _, _, repeat in grid})
    expected = {(w, c, n) for w in WORKLOADS for c in CONCURRENCY for n in range(1, repeat_count + 1)}
    add(f"{REPEATS}+ distinct repeats per workload and concurrency",
        repeat_count >= REPEATS and grid == expected and len(grid) == len(rows),
        "expected one row per workload, C1/C4/C8, and consecutive repeat number")

    windows = [finite_number(row.get("window_s")) for row in rows]
    add(f"Measurement window >= {MEASURE_SECONDS}s for every repeat",
        all(w is not None and w >= MEASURE_SECONDS for w in windows))
    add("Successful requests and zero errors in every repeat",
        all(_integer_csv(row.get("requests_ok"), 1) is not None and _integer_csv(row.get("requests_err")) == 0 for row in rows))
    add("Tokens from the API usage field in every repeat", all(row.get("token_source") == "usage" for row in rows))

    measurements = [(finite_number(row.get("per_stream_wall_tok_s_median")), finite_number(row.get("ttft_p50_ms"))) for row in rows]
    readable = all(tps is not None and 0 < tps <= 1e7 and ttft is not None and 0 <= ttft <= 1e7 for tps, ttft in measurements)
    add("SparkLab throughput and latency values are finite", readable)
    if not readable:
        return model

    summary = summarize(rows)
    drift = [k for k in (*TOLERANCE, "repeats", "error_count") if not _matches_number(metrics.get(k), summary[k])]
    for key, values in summary["repeat_values"].items():
        claimed = repeats.get(key)
        if not isinstance(claimed, list) or len(claimed) != len(values) or not all(_matches_number(a, b) for a, b in zip(claimed, values)):
            drift.append(f"repeat_values.{key}")
    add("Metrics and repeat values recomputed from raw CSV match", not drift, ", ".join(drift))
    worst = workload_worst_spread(rows)
    add("Throughput repeat noise at or below 10% in each workload and concurrency",
        worst <= NOISE_FAIL, f"worst {worst:.1%}" + (", flagged over 5%" if worst > NOISE_FLAG else ""))
    return model


def _tool_eval_report_score(report, model, thinking):
    scenario_count = len(TOOL_EVAL_SCENARIOS)
    version = HARNESSES["tool-eval-bench"]["tag"].removeprefix("v")
    if report.get("schema_version") != "1" or report.get("tool_eval_bench_version") != version or report.get("status") != "completed":
        raise ValueError(f"expected completed Tool-Eval {version} report, schema 1")
    config = _dict(report.get("config"))
    metadata = _dict(report.get("metadata"))
    if not model or config.get("model") != model or metadata.get("model") != model:
        raise ValueError("report model must match the SparkLab model")
    if any(config.get(key) is not None for key in ("reviewer", "decision_judge")):
        raise ValueError("expected a solo Tool-Eval run without reviewer or judge")
    if any(config.get(key) is not None for key in ("system_prompt", "context_pressure", "reference_date", "scenario_variants", "scenario_packs")):
        raise ValueError("expected Tool-Eval's default prompts and scenarios")
    settings = {"temperature": 0, "max_turns": 8, "concurrency": 1, "error_rate": 0}
    if config.get("weight_by_difficulty") is not False or not all(_matches_number(config.get(key), expected) for key, expected in settings.items()):
        raise ValueError("expected Tool-Eval's pinned run settings")
    expected_params = None if thinking else {"chat_template_kwargs": {"enable_thinking": False}}
    params = config.get("extra_params")
    # Equality alone treats false and zero as the same. Preserve the boolean mode contract.
    if metadata.get("thinking_enabled") is not thinking or params != expected_params or (
        not thinking and params["chat_template_kwargs"]["enable_thinking"] is not False
    ):
        raise ValueError("report does not use the requested thinking mode")
    scenario_ids = config.get("scenario_ids")
    if (
        config.get("seed") != 42
        or config.get("scenario_count") != scenario_count
        or report.get("total_scenarios") != scenario_count
        or not _exact_scenario_ids(scenario_ids, TOOL_EVAL_SCENARIOS)
    ):
        raise ValueError("expected all 109 pinned Hard Mode scenarios with seed 42")

    scores = _dict(report.get("scores"))
    outcomes = scores.get("scenario_results")
    if not isinstance(outcomes, list) or not _exact_scenario_ids([_dict(outcome).get("scenario_id") for outcome in outcomes], TOOL_EVAL_SCENARIOS):
        raise ValueError("expected exactly one result for each Hard Mode scenario")

    points = 0
    excluded = set()
    for outcome in outcomes:
        status = _text(outcome.get("status"))
        earned = outcome.get("points")
        if status not in TOOL_EVAL_POINTS or not _matches_number(earned, TOOL_EVAL_POINTS[status]):
            raise ValueError("scenario status and points disagree")
        if status == "fail" and _text(outcome.get("failure_kind")) in TOOL_EVAL_INFRA_ERRORS:
            excluded.add(outcome["scenario_id"])
        else:
            points += earned

    graded = scenario_count - len(excluded)
    if graded / scenario_count < TOOL_EVAL_MIN_COMPLETION:
        raise ValueError(f"only {graded}/{scenario_count} scenarios were scored; at least {TOOL_EVAL_MIN_COMPLETION:.0%} required")
    if not _exact_scenario_ids(scores.get("excluded_scenarios", []), excluded):
        raise ValueError("excluded scenarios do not match reported infrastructure failures")
    max_points = graded * 2
    score = round(points / max_points * 100)
    if not (
        _matches_number(scores.get("total_points"), points)
        and _matches_number(scores.get("max_points"), max_points)
        and _matches_number(scores.get("final_score"), score)
        and _matches_number(report.get("final_score"), score)
    ):
        raise ValueError("report score does not match scenario points")
    return score


def _exact_scenario_ids(values, expected):
    return isinstance(values, list) and len(values) == len(expected) and all(isinstance(v, str) for v in values) and set(values) == expected


def _check_tool_eval(add, members, metrics, model):
    reported_modes = _dict(metrics.get("tool_eval_hard_score"))
    for mode, thinking in (("think", True), ("no_think", False)):
        label = f"Tool-Eval Hard Mode evidence and score match ({'thinking on' if thinking else 'thinking off'})"
        try:
            data = json.loads(members[f"raw/tool-eval-{mode}.json"])
        except (KeyError, ValueError, RecursionError):
            add(label, False, "missing or unreadable JSON report")
            continue
        try:
            score = _tool_eval_report_score(_dict(data), model, thinking)
        except ValueError as e:
            add(label, False, str(e))
            continue
        ok = _matches_number(reported_modes.get(mode), score)
        if not thinking:
            ok = ok and _matches_number(metrics.get("quality_score"), score)
        add(label, ok, "signed summary differs from report score" if not ok else "")


def _custom_inventory(hardware):
    names = hardware.get("gpus")
    if not isinstance(names, list) or not names:
        return None
    inventory = sorted(" ".join(_text(name).lower().split()) for name in names)
    return None if any(name in UNKNOWN_GPU_NAMES for name in inventory) else inventory


def compare(original, rerun):
    rep = Report()
    users = [_text(r.get("submitter")).strip().lower() for r in (original, rerun)]
    signers = [_text(r.get("signer_key_id")) for r in (original, rerun)]
    rep.add("integrity", "Verifier is not the submitter",
            all(SUBMITTER.fullmatch(u) for u in users) and users[0] != users[1],
            "both runs need distinct Hugging Face usernames")
    rep.add("integrity", "Verifier key differs from the submitter key", all(signers) and signers[0] != signers[1])
    rep.add("integrity", "Same model revision", original.get("model_revision") == rerun.get("model_revision"))
    left, right = (_dict(row.get("hardware")) for row in (original, rerun))
    hw_class = left.get("hardware_class")
    rep.add("integrity", "Same hardware class", hw_class in HARDWARE_CLASSES and hw_class == right.get("hardware_class"))
    if hw_class == right.get("hardware_class") == "custom":
        inventory = _custom_inventory(left)
        rep.add("integrity", "Same custom GPU inventory", inventory is not None and inventory == _custom_inventory(right),
                "custom rigs require the same recorded GPU models and counts")
    a, b = (_dict(r.get("metrics")) for r in (original, rerun))

    def measured(key):
        return all(type(row.get(key)) in (int, float) and finite_number(row[key]) is not None and row[key] >= 0
                   for row in (a, b))

    for key, tol in TOLERANCE.items():
        label = f"{key} within {tol:.0%}"
        if not measured(key):
            rep.add("rank", label, False, "missing or invalid measurement")
            continue
        if a[key] == 0:
            # A zero first-token wait is allowed, but has no relative tolerance.
            rep.add("rank", label, b[key] == 0, "a zero baseline requires an exact match")
        else:
            # The published tolerances are inclusive. Compare decimal readings
            # before division so an exact boundary is not rounded out of range.
            baseline = Decimal(str(a[key]))
            difference = abs(Decimal(str(b[key])) - baseline)
            within = difference <= baseline * Decimal(str(tol))
            rep.add("rank", label, within, f"off by {difference / baseline:.3%}")
    label = f"quality within {QUALITY_TOLERANCE_POINTS} points"
    if measured("quality_score"):
        d = abs(Decimal(str(b["quality_score"])) - Decimal(str(a["quality_score"])))
        rep.add("rank", label, d <= Decimal(str(QUALITY_TOLERANCE_POINTS)), f"off by {d:.3f}")
    else:
        rep.add("rank", label, False, "missing or invalid measurement")
    return rep


def check_dataset_rows(rows):
    problems = []
    for i, r in enumerate(rows, 1):
        if not isinstance(r, dict):
            problems.append(f"row {i}: expected a JSON object")
            continue
        rid = r.get("run_id", "?")
        sub = _text(r.get("submitter")).strip().lower()
        if not SUBMITTER.fullmatch(sub):
            problems.append(f"{rid}: missing or invalid submitter")
        level = r.get("cert_level")
        if level not in LEVELS:
            problems.append(f"{rid}: unknown cert_level {level!r}")
        independent = 0
        verifications = r.get("verifications", [])
        if not isinstance(verifications, list):
            problems.append(f"{rid}: expected a list of verifications")
            verifications = []
        for v in verifications:
            who = _text(_dict(v).get("verifier")).strip().lower()
            if not SUBMITTER.fullmatch(who):
                problems.append(f"{rid}: missing or invalid verifier")
            elif who == sub or (v.get("signer_key_id") and v.get("signer_key_id") == r.get("signer_key_id")):
                problems.append(f"{rid}: {v.get('verifier')} cannot verify their own run")
            elif v.get("result") == "pass":
                independent += 1
        if level in ("verified", "reference") and not independent:
            problems.append(f"{rid}: {level} needs a passing re-run by someone else")
    return problems
