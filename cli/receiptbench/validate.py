import csv
import json
import math
import re
from decimal import Decimal

from . import bundle, disclosure, lineage, probes_v2, smoothness
from .metrics import finite_number, parse_csv, summarize, summarize_thermal, workload_worst_spread
from .pins import (BUNDLE_FORMAT, BUNDLE_FORMAT_V1, CONCURRENCY, ENGINES, FIDELITY_TIERS, HARDWARE_CLASSES, HARNESSES,
                   MEASURE_SECONDS, NOISE_FAIL, NOISE_FLAG, QUALITY_TOLERANCE_POINTS, REPEATS, SPARKLAB_SAMPLING,
                   SPEC_VERSION, SUPPORTED_BUNDLE_FORMATS, TOLERANCE, TOOL_EVAL_MIN_COMPLETION, TOOL_EVAL_SCENARIOS,
                   UNKNOWN_GPU_NAMES, WORKLOADS)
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
    fmt = manifest.get("format")
    fmt_ok = fmt in SUPPORTED_BUNDLE_FORMATS
    rep.add(
        "integrity",
        "Bundle format " + (fmt if fmt_ok else BUNDLE_FORMAT),
        fmt_ok,
        "" if fmt_ok else "expected one of: " + ", ".join(SUPPORTED_BUNDLE_FORMATS),
    )
    listed = _dict(manifest.get("files", {}))
    present = set(members) - {bundle.MANIFEST, bundle.SIGNATURE}
    if fmt == BUNDLE_FORMAT_V1:
        smuggled = sorted(
            n for n in present
            if n == "disclosure.json" or n.startswith("probes/") or n.startswith("provenance/ranks/")
        )
        if smuggled:
            rep.add("integrity", "No bundle/2-only members in a bundle/1 archive", False, ", ".join(smuggled))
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
    check_rank(rep, result, members, bundle_format=fmt)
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


def check_rank(rep, r, members, bundle_format=BUNDLE_FORMAT_V1):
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
    model = _check_sparklab(add, members, m, _dict(r.get("repeat_values")), engine, bundle_format=bundle_format)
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
    if bundle_format == BUNDLE_FORMAT:
        _check_bundle2(add, r, m, members)
    elif bundle_format == BUNDLE_FORMAT_V1:
        bad_b2_metrics = sorted(k for k in m if k in _BUNDLE2_METRIC_KEYS)
        if bad_b2_metrics:
            add("No bundle/2-only metric keys in a bundle/1 result", False, ", ".join(bad_b2_metrics))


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


def _close_number(value, expected, tol=1e-3):
    if expected is None:
        return value is None
    if type(value) not in (float, int) or not math.isfinite(value):
        return False
    return abs(float(value) - float(expected)) <= tol


def _is_nonneg_int(value):
    return type(value) is int and value >= 0


def _load_json_obj(members, name):
    try:
        obj = json.loads(members[name])
    except (KeyError, ValueError, RecursionError, UnicodeDecodeError):
        return None
    return obj if isinstance(obj, dict) else None


_ERROR_COMPONENT_KEYS = (
    "requests_err",
    "truncated_streams",
    "malformed_sse_lines",
    "ungraded_tool_eval_think",
    "ungraded_tool_eval_no_think",
)
_BUNDLE2_METRIC_KEYS = frozenset({
    "ttft_p95_ms",
    "itl_chunk_p99_c1_ms",
    "itl_chunk_p95_c8_ms",
    "staggered_c4_max_gap_ms",
    "replay_reuse_ratio",
    "replay_parity_match",
    "ttfat_ms",
    *_ERROR_COMPONENT_KEYS,
})
_RANK_FILE_RE = re.compile(r"^provenance/ranks/rank-([0-9]|1[0-5])\.json$")
_KNOWN_PROBES = frozenset({
    "probes/smoothness.json",
    "probes/staggered_c4.json",
    "probes/prefix_replay.json",
    "probes/batch_parity.json",
    "probes/vision.json",
    "probes/context.json",
})
_VISION_CANONICAL_SHA = {
    name: bundle.sha256_bytes(png) for name, _, png, _ in probes_v2.build_vision_fixtures()
}
_VISION_CHECK_KEYS = frozenset({"check", "image_sha256", "passed", "http_status", "answer_len"})


def _check_bundle2(add, r, metrics, members):
    """Strict validation for receiptbench-bundle/2 disclosure, probes, ranks, and error counts."""
    is_quick_or_dry = bool(r.get("dry_run") or r.get("quick"))
    disc = _load_json_obj(members, "disclosure.json")
    if disc is None:
        add("Structured disclosure.json present and valid", False, "missing or unreadable disclosure.json")
    else:
        disc_errs = disclosure.validate_disclosure(disc, result_recipe_url=r.get("recipe_url"))
        add("Structured disclosure.json present and valid", not disc_errs, "; ".join(disc_errs[:4]))

    unknown_probes = sorted(n for n in members if n.startswith("probes/") and n not in _KNOWN_PROBES)
    if unknown_probes:
        add("All probe files match known bundle/2 probes", False, ", ".join(unknown_probes))

    smooth = None
    if "probes/smoothness.json" in members:
        smooth = _load_json_obj(members, "probes/smoothness.json")
        s_errs = _validate_smoothness_probe(smooth, metrics)
        add("Smoothness probe matches signed per-repeat telemetry", not s_errs, "; ".join(s_errs[:4]))
    elif any(metrics.get(k) is not None for k in ("ttft_p95_ms", "itl_chunk_p99_c1_ms", "itl_chunk_p95_c8_ms")):
        add("Smoothness probe matches signed per-repeat telemetry", False, "metrics claim smoothness values without probes/smoothness.json")

    if "probes/staggered_c4.json" in members:
        stag = _load_json_obj(members, "probes/staggered_c4.json")
        st_errs = _validate_staggered_probe(stag, metrics, is_quick_or_dry=is_quick_or_dry)
        add("Staggered 4x16K probe matches signed repeats", not st_errs, "; ".join(st_errs[:4]))
    elif metrics.get("staggered_c4_max_gap_ms") is not None:
        add("Staggered 4x16K probe matches signed repeats", False, "metrics claim staggered_c4_max_gap_ms without probes/staggered_c4.json")

    if "probes/prefix_replay.json" in members:
        rep_p = _load_json_obj(members, "probes/prefix_replay.json")
        rp_errs = _validate_prefix_replay_v2(rep_p, members, metrics, is_quick_or_dry=is_quick_or_dry)
        add("32K prefix-replay parity probe valid", not rp_errs, "; ".join(rp_errs[:4]))
    elif metrics.get("replay_reuse_ratio") is not None or metrics.get("replay_parity_match") is not None:
        add("32K prefix-replay parity probe valid", False, "metrics claim replay parity without probes/prefix_replay.json")

    if "probes/batch_parity.json" in members:
        bp = _load_json_obj(members, "probes/batch_parity.json")
        bp_errs = _validate_batch_parity_probe(bp)
        add("C8-vs-C1 batch-parity probe valid", not bp_errs, "; ".join(bp_errs[:4]))

    if "probes/vision.json" in members:
        vis = _load_json_obj(members, "probes/vision.json")
        v_errs = _validate_vision_probe(vis)
        add("Vision sanity probe valid", not v_errs, "; ".join(v_errs[:4]))

    if "probes/context.json" in members:
        ctx = _load_json_obj(members, "probes/context.json")
        c_errs = _validate_context_probe(ctx)
        add("Context boundary probe valid", not c_errs, "; ".join(c_errs[:4]))

    all_rank_members = sorted(n for n in members if n.startswith("provenance/ranks/"))
    if all_rank_members:
        rank_errs = []
        rank_files = []
        for name in all_rank_members:
            m_rank = _RANK_FILE_RE.fullmatch(name)
            if m_rank is None:
                rank_errs.append(f"{name}: invalid rank filename (expected rank-0.json through rank-15.json)")
            else:
                rank_files.append((int(m_rank.group(1)), name))
        indices = sorted(idx for idx, _ in rank_files)
        if indices != list(range(len(indices))):
            rank_errs.append("rank filenames must be contiguous starting at rank-0.json")
        for idx, name in sorted(rank_files):
            entry = _load_json_obj(members, name)
            e_list = disclosure.validate_rank_entry(entry, idx)
            for msg in e_list:
                rank_errs.append(f"{name}: {msg}")
        add("All-rank hardware provenance valid", not rank_errs, "; ".join(rank_errs[:4]))

    has_err_components = any(k in metrics for k in _ERROR_COMPONENT_KEYS)
    if not has_err_components:
        add("Bundle/2 error counts match component evidence", False, "missing explicit bundle/2 error component fields in metrics")
    else:
        csv_rows = []
        for n, v in sorted(members.items()):
            if n.startswith("raw/") and n.endswith(".csv"):
                try:
                    csv_rows.extend(parse_csv(v.decode()))
                except (csv.Error, UnicodeError):
                    pass
        think_rep = _load_json_obj(members, "raw/tool-eval-think.json")
        no_think_rep = _load_json_obj(members, "raw/tool-eval-no_think.json")
        expected_err = disclosure.build_error_counts(csv_rows, smooth, think_rep, no_think_rep)
        e_errs = []
        for k, exp_v in expected_err.items():
            if not _is_nonneg_int(metrics.get(k)) or metrics.get(k) != exp_v:
                e_errs.append(f"{k}: expected {exp_v}, got {metrics.get(k)!r}")
        add("Bundle/2 error counts match component evidence", not e_errs, "; ".join(e_errs[:4]))

    if metrics.get("ttfat_ms") is not None:
        think_rep = _load_json_obj(members, "raw/tool-eval-think.json")
        exp_ttfat = disclosure.extract_ttfat_ms(think_rep)
        ok = exp_ttfat is not None and _close_number(metrics.get("ttfat_ms"), exp_ttfat, tol=1e-3)
        add("ttfat_ms matches tool-eval-think.json", ok, f"expected {exp_ttfat}" if not ok else "")


def _validate_smoothness_probe(data, metrics):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    status = data.get("status")
    if status not in ("measured", "csv_only", "unavailable", "skipped"):
        return [f"invalid status {status!r}"]
    avail = data.get("available")
    if status in ("skipped", "unavailable"):
        if avail is True:
            return [f"status {status!r} must not set available=true"]
        if any(metrics.get(k) is not None for k in ("ttft_p95_ms", "itl_chunk_p99_c1_ms", "itl_chunk_p95_c8_ms")):
            return ["metrics claim smoothness values while probe is unavailable"]
        return []
    if avail is not True:
        return [f"status {status!r} requires available=true"]
    source = data.get("source")
    if source not in ("sse_observer", "sparklab_csv"):
        return ["invalid source"]
    if status == "csv_only" and source == "sse_observer":
        return ["status 'csv_only' cannot have source 'sse_observer'"]
    if status == "measured" and source != "sse_observer":
        return ["status 'measured' requires source 'sse_observer'"]
    groups = data.get("groups")
    if not isinstance(groups, list) or len(groups) > 16:
        return ["groups must be a list of at most 16 entries"]
    if status == "measured" and not groups:
        return ["status 'measured' requires non-empty groups"]
    errs = []
    seen_groups = set()
    num_fields = (
        "ttft_p50_ms", "ttft_p95_ms", "ttft_p99_ms",
        "itl_chunk_p50_ms", "itl_chunk_p95_ms", "itl_chunk_p99_ms", "itl_chunk_max_ms",
        "tbt_ms_mean", "tbt_ms_p95",
    )
    for g in groups:
        if not isinstance(g, dict):
            return ["group entry must be an object"]
        wl = g.get("workload")
        conc = g.get("concurrency")
        if not isinstance(wl, str) or wl not in WORKLOADS:
            return ["group.workload must be a recognized workload name"]
        if type(conc) is not int or not (1 <= conc <= 256):
            return ["group.concurrency must be an integer in 1..256"]
        gkey = (wl, conc)
        if gkey in seen_groups:
            return [f"duplicate smoothness group {wl}/C{conc}"]
        seen_groups.add(gkey)
        reps = g.get("repeats")
        if not isinstance(reps, list) or not (1 <= len(reps) <= MAX_REPEATS):
            return ["group.repeats must be a non-empty bounded list"]
        seen_reps = set()
        for rep in reps:
            if not isinstance(rep, dict):
                return ["repeat entry must be an object"]
            rnum = rep.get("repeat")
            if type(rnum) is not int or not (1 <= rnum <= MAX_REPEATS):
                return ["repeat.repeat must be an integer in 1..MAX_REPEATS"]
            if rnum in seen_reps:
                return [f"duplicate repeat {rnum} in {wl}/C{conc}"]
            seen_reps.add(rnum)
            for ik in ("streams", "malformed_sse_lines", "keepalive_sse_lines", "truncated_streams", "requests_err"):
                if not _is_nonneg_int(rep.get(ik)):
                    errs.append(f"repeat.{ik} must be a non-negative int")
            for fk in num_fields:
                v = rep.get(fk)
                if v is not None and (type(v) not in (int, float) or not math.isfinite(v) or v < 0 or v > 1e7):
                    errs.append(f"repeat.{fk} out of range")
            p50 = rep.get("itl_chunk_p50_ms")
            tbt = rep.get("tbt_ms_mean")
            br = rep.get("burst_ratio")
            if (
                type(p50) in (int, float) and math.isfinite(p50)
                and type(tbt) in (int, float) and math.isfinite(tbt) and tbt > 0
            ):
                if not _close_number(br, round(float(p50) / float(tbt), 4), tol=2e-3):
                    errs.append("repeat.burst_ratio disagrees with itl_chunk_p50_ms / tbt_ms_mean")
            elif br is not None:
                errs.append("repeat.burst_ratio must be null without positive tbt_ms_mean")
        if errs:
            return errs
        exp_g = smoothness.recompute_group_stats(reps)
        for k, ev in exp_g.items():
            if not _close_number(g.get(k), ev, tol=2e-3):
                errs.append(f"group {wl}/C{conc}.{k} mismatch")
    if errs:
        return errs
    summary = data.get("summary")
    if not isinstance(summary, dict):
        return ["summary must be an object"]
    exp_s = smoothness.recompute_smoothness_summary(groups)
    for k, ev in exp_s.items():
        if isinstance(ev, bool):
            if summary.get(k) is not ev:
                errs.append(f"summary.{k} mismatch")
        elif isinstance(ev, int):
            if not _is_nonneg_int(summary.get(k)) or summary.get(k) != ev:
                errs.append(f"summary.{k} mismatch")
        elif not _close_number(summary.get(k), ev, tol=2e-3):
            errs.append(f"summary.{k} mismatch")
    for mk, sk in (
        ("ttft_p95_ms", "ttft_p95_c4_c8_ms"),
        ("itl_chunk_p99_c1_ms", "itl_chunk_p99_c1_ms"),
        ("itl_chunk_p95_c8_ms", "itl_chunk_p95_c8_ms"),
    ):
        if metrics.get(mk) is not None and not _close_number(metrics.get(mk), exp_s.get(sk), tol=2e-3):
            errs.append(f"metrics.{mk} differs from smoothness summary")
    return errs


def _validate_staggered_probe(data, metrics, is_quick_or_dry=False):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    status = data.get("status")
    if status not in ("measured", "skipped", "error"):
        return [f"invalid status {status!r}"]
    avail = data.get("available")
    if status in ("skipped", "error"):
        if avail is True:
            return [f"status {status!r} must not set available=true"]
        if metrics.get("staggered_c4_max_gap_ms") is not None:
            return ["metrics claim staggered_c4_max_gap_ms while probe is not measured"]
        return []
    if avail is not True:
        return ["measured staggered probe requires available=true"]
    streams = data.get("streams")
    if type(streams) is not int or streams != probes_v2.STAGGERED_STREAMS:
        return [f"staggered probe requires streams == {probes_v2.STAGGERED_STREAMS}"]
    reps_req = data.get("repeats_requested")
    if type(reps_req) is not int or not (1 <= reps_req <= MAX_REPEATS):
        return ["repeats_requested must be an integer in 1..MAX_REPEATS"]
    if not is_quick_or_dry and reps_req != probes_v2.STAGGERED_REPEATS:
        return [f"full measured staggered probe requires repeats_requested == {probes_v2.STAGGERED_REPEATS}"]
    reps = data.get("repeats")
    if not isinstance(reps, list) or len(reps) != reps_req:
        return ["repeats length must equal repeats_requested"]
    errs = []
    seen_reps = set()
    for rep in reps:
        if not isinstance(rep, dict):
            return ["repeat entry must be an object"]
        rnum = rep.get("repeat")
        if type(rnum) is not int or not (1 <= rnum <= reps_req):
            return ["repeat.repeat must be an integer in 1..repeats_requested"]
        if rnum in seen_reps:
            return [f"duplicate repeat index {rnum}"]
        seen_reps.add(rnum)
        if rep.get("streams_ok") != streams:
            errs.append("measured staggered probe requires all streams_ok == streams")
        for fk, lo in (("wall_s", 1e-6), ("max_gap_ms", 0.0), ("p99_itl_ms", 0.0)):
            v = rep.get(fk)
            if type(v) not in (int, float) or not math.isfinite(v) or v < lo or v > 1e7:
                errs.append(f"repeat.{fk} out of range")
    if errs:
        return errs
    exp = probes_v2.recompute_staggered_summary(reps, streams)
    if exp is None:
        return ["unable to recompute staggered summary"]
    for k in ("wall_s_median", "max_gap_ms", "max_gap_ms_worst", "p99_itl_ms"):
        if not _close_number(data.get(k), exp.get(k), tol=2e-3):
            errs.append(f"{k} disagrees with repeat values")
    if metrics.get("staggered_c4_max_gap_ms") is not None and not _close_number(metrics.get("staggered_c4_max_gap_ms"), exp.get("max_gap_ms"), tol=2e-3):
        errs.append("metrics.staggered_c4_max_gap_ms differs from staggered probe")
    return errs


def _validate_prefix_replay_v2(data, members, metrics, is_quick_or_dry=False):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    if "provenance/prefix_replay.json" in members:
        prov = _load_json_obj(members, "provenance/prefix_replay.json")
        if prov != data:
            return ["probes/prefix_replay.json differs from provenance/prefix_replay.json"]
    if data.get("available") is not True:
        if metrics.get("replay_reuse_ratio") is not None or metrics.get("replay_parity_match") is not None:
            return ["metrics claim replay parity while probe is unavailable"]
        return []
    errs = []
    pt = data.get("prompt_tokens")
    if type(pt) is not int or not (1 <= pt <= 10_000_000):
        errs.append("prompt_tokens must be a positive int")
    wpt = data.get("warm_prompt_tokens")
    if wpt is not None and (type(wpt) is not int or not (1 <= wpt <= 10_000_000)):
        errs.append("warm_prompt_tokens must be a positive int or null")
    cached = data.get("cached_tokens_reused")
    if cached is not None and not _is_nonneg_int(cached):
        errs.append("cached_tokens_reused must be a non-negative int or null")
    rr = data.get("reuse_ratio")
    if rr is not None and (type(rr) not in (int, float) or not math.isfinite(rr)):
        errs.append("reuse_ratio must be a finite number or null")
    if errs:
        return errs

    src = data.get("prompt_tokens_source")
    if src is not None and src not in ("usage", "estimated"):
        errs.append("prompt_tokens_source must be 'usage' or 'estimated'")
    min_ok = data.get("prompt_tokens_min_ok")
    expected_min_ok = bool(src == "usage" and pt >= 28_000)
    if min_ok is not None and min_ok is not expected_min_ok:
        errs.append("prompt_tokens_min_ok disagrees with prompt_tokens and prompt_tokens_source")
    if not is_quick_or_dry and pt < 28_000 and min_ok is not False:
        errs.append("full bundle/2 prefix_replay requires prompt_tokens >= 28000 (or prompt_tokens_min_ok=false)")

    if cached is None:
        if rr is not None:
            errs.append("reuse_ratio must be null when cached_tokens_reused is null")
    else:
        denom = wpt if wpt is not None else pt
        expected_ratio = float(cached) / float(denom)
        if 0.0 <= expected_ratio <= 1.0001:
            if rr is None:
                errs.append("reuse_ratio is required when cached_tokens_reused is present")
            elif not (0.0 <= float(rr) <= 1.0001) or abs(float(rr) - expected_ratio) > 1e-4:
                errs.append("reuse_ratio disagrees with cached_tokens_reused / prompt_tokens")
        else:
            if rr is not None:
                errs.append("reuse_ratio must be null when cached_tokens_reused exceeds prompt_tokens")

    gpm = data.get("greedy_parity_match")
    pm = data.get("parity_method")
    ct = data.get("compared_tokens")
    if gpm is not None and not isinstance(gpm, bool):
        errs.append("greedy_parity_match must be boolean or null")
    if pm not in ("token_ids", "logprobs_tokens", "text_prefix", None):
        errs.append("invalid parity_method")
    if gpm is not None:
        if pm not in ("token_ids", "logprobs_tokens", "text_prefix"):
            errs.append("parity_method is required when greedy_parity_match is present")
        if type(ct) is not int or not (1 <= ct <= 1000):
            errs.append("compared_tokens must be a positive int when greedy_parity_match is present")

    cold_ts = data.get("cold_tok_s")
    prefill_ts = data.get("prefill_32k_toks")
    if cold_ts is not None and prefill_ts is not None:
        if type(prefill_ts) not in (int, float) or not math.isfinite(prefill_ts):
            errs.append("prefill_32k_toks must be a finite number")
        elif not _close_number(cold_ts, prefill_ts, tol=1e-2):
            errs.append("cold_tok_s differs from prefill_32k_toks")
    warm_s = data.get("warm_ttft_s")
    rep_ms = data.get("replay_ttft_ms")
    if warm_s is not None and rep_ms is not None:
        if type(rep_ms) not in (int, float) or not math.isfinite(rep_ms):
            errs.append("replay_ttft_ms must be a finite number")
        elif not _close_number(warm_s, float(rep_ms) / 1000.0, tol=1e-3):
            errs.append("warm_ttft_s differs from replay_ttft_ms")
    if metrics.get("replay_reuse_ratio") is not None and not _close_number(metrics.get("replay_reuse_ratio"), rr, tol=1e-6):
        errs.append("metrics.replay_reuse_ratio differs from prefix_replay probe")
    if metrics.get("replay_parity_match") is not None and metrics.get("replay_parity_match") is not gpm:
        errs.append("metrics.replay_parity_match differs from prefix_replay probe")
    return errs


def _validate_batch_parity_probe(data):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    status = data.get("status")
    if status not in ("passed", "failed", "skipped", "error"):
        return [f"invalid status {status!r}"]
    if status in ("skipped", "error"):
        if data.get("passed") is not None:
            return [f"status {status!r} must have passed=null"]
        return []
    pc = data.get("prompt_count")
    pp = data.get("per_prompt")
    if type(pc) is not int or not (1 <= pc <= 64) or not isinstance(pp, list) or len(pp) != pc:
        return ["prompt_count must match per_prompt length"]
    exp = probes_v2.recompute_batch_parity_summary(pp)
    if exp is None:
        return ["invalid per_prompt entries"]
    errs = []
    if data.get("tokens_compared") != exp["tokens_compared"]:
        errs.append("tokens_compared mismatch")
    if data.get("tokens_matched") != exp["tokens_matched"]:
        errs.append("tokens_matched mismatch")
    rate = data.get("top1_match_rate")
    if type(rate) not in (int, float) or not math.isfinite(rate) or not (0.0 <= float(rate) <= 1.0):
        errs.append("top1_match_rate must be in [0.0, 1.0]")
    elif abs(float(rate) - exp["top1_match_rate"]) > 1e-4:
        errs.append("top1_match_rate disagrees with tokens_matched / tokens_compared")
    mkl = data.get("mean_kl")
    if mkl is not None and (type(mkl) not in (int, float) or not math.isfinite(mkl) or float(mkl) < 0.0):
        errs.append("mean_kl must be >= 0 or null")
    elif not _close_number(mkl, exp["mean_kl"], tol=1e-4):
        errs.append("mean_kl disagrees with per_prompt values")
    if data.get("passed") is not exp["passed"]:
        errs.append("passed verdict disagrees with thresholds")
    if status != ("passed" if exp["passed"] else "failed"):
        errs.append("status disagrees with passed verdict")
    return errs


def _validate_vision_probe(data):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    status = data.get("status")
    if status not in disclosure.VISION_STATUSES:
        return [f"invalid vision status {status!r}"]
    total = data.get("total_count")
    passed = data.get("passed_count")
    if type(total) is not int or total != 3 or not _is_nonneg_int(passed) or passed > 3:
        return ["vision total_count must be 3 and passed_count in 0..3"]
    checks = data.get("checks")
    if not isinstance(checks, list) or len(checks) > 3:
        return ["vision checks must be a list of at most 3 entries"]
    seen_names = set()
    actual_passed = 0
    for c in checks:
        if not isinstance(c, dict):
            return ["vision check entry must be an object"]
        extra_keys = sorted(set(c.keys()) - _VISION_CHECK_KEYS)
        if extra_keys:
            return [f"vision check contains disallowed keys: {', '.join(extra_keys)}"]
        cname = c.get("check")
        if not isinstance(cname, str) or cname not in _VISION_CANONICAL_SHA:
            return [f"unknown vision check {cname!r}"]
        if cname in seen_names:
            return [f"duplicate vision check {cname!r}"]
        seen_names.add(cname)
        if c.get("image_sha256") != _VISION_CANONICAL_SHA[cname]:
            return [f"vision check {cname!r} image_sha256 does not match canonical fixture"]
        if not isinstance(c.get("passed"), bool):
            return [f"vision check {cname!r} passed must be boolean"]
        hs = c.get("http_status")
        if type(hs) is not int or not (100 <= hs <= 599):
            return [f"vision check {cname!r} http_status must be an HTTP status code"]
        if "answer_len" in c and not _is_nonneg_int(c.get("answer_len")):
            return [f"vision check {cname!r} answer_len must be a non-negative int"]
        if c["passed"]:
            actual_passed += 1
    if status in ("verified", "failed"):
        if seen_names != set(_VISION_CANONICAL_SHA.keys()):
            return ["vision checks must contain exact canonical checks ocr_42, color_red, and count_3"]
    if status == "verified":
        if passed != 3 or actual_passed != 3:
            return ["verified vision status requires 3/3 passing checks"]
    elif status == "failed":
        if passed >= 3 or actual_passed != passed:
            return ["failed vision status requires 3 checks and matching passed_count < 3"]
    return []


def _validate_context_probe(data):
    if not isinstance(data, dict):
        return ["unreadable JSON object"]
    status = data.get("status")
    if status not in ("measured", "failed", "skipped", "error"):
        return [f"invalid context status {status!r}"]
    if status != "measured":
        return []
    errs = []
    if data.get("boundary_accepted") is not True:
        errs.append("measured context status requires boundary_accepted=true")
    for k in ("target_ctx", "native_ctx", "probed_ctx"):
        v = data.get(k)
        if type(v) is not int or not (1 <= v <= 100_000_000):
            errs.append(f"context.{k} must be a positive int")
    src = data.get("probed_ctx_source")
    if src not in ("usage", "estimated"):
        errs.append("context.probed_ctx_source must be 'usage' or 'estimated'")
    if not errs:
        pt = data.get("prompt_tokens")
        if src == "usage":
            if type(pt) is not int or not (1 <= pt <= 100_000_000) or data["probed_ctx"] != pt:
                errs.append("context.probed_ctx must equal positive int prompt_tokens when probed_ctx_source is 'usage'")
        else:
            if pt is not None:
                errs.append("context.prompt_tokens must be null when probed_ctx_source is 'estimated'")
            if not (0 < data["probed_ctx"] <= data["target_ctx"]):
                errs.append("context.probed_ctx must be in (0, target_ctx] when probed_ctx_source is 'estimated'")
    olr = data.get("over_limit_rejected")
    if olr is not None and not isinstance(olr, bool):
        errs.append("over_limit_rejected must be boolean or null")
    return errs


def _integer_csv(value, minimum=0):
    value = finite_number(value)
    return int(value) if value is not None and value.is_integer() and value >= minimum else None


def _check_sparklab(add, members, metrics, repeats, engine, bundle_format=BUNDLE_FORMAT_V1):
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
    use_v2_err = bundle_format == BUNDLE_FORMAT and any(k in metrics for k in _ERROR_COMPONENT_KEYS)
    check_keys = (*TOLERANCE, "repeats") if use_v2_err else (*TOLERANCE, "repeats", "error_count")
    drift = [k for k in check_keys if not _matches_number(metrics.get(k), summary[k])]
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
