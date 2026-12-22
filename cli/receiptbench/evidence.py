"""Optional, numeric-only website evidence derived after normal bundle validation.

No changes to the signed format, upstream grades, or certification. Never copy
raw logs, scenario text, environment metadata or warning strings to the index.
"""
import json
import re

from .metrics import finite_number, row_tok_s
from .pins import CONCURRENCY, TOOL_EVAL_SCENARIOS, WORKLOADS
from .validate import TOOL_EVAL_POINTS


def _tasks(report, thinking):
    meta, scores = report["metadata"], report["scores"]
    if (meta["trials"] != 1 or meta["parallel"] != 1 or meta["eval_rubric_version"] != "4"
            or meta["thinking_enabled"] is not thinking
            or meta["max_tokens"] != (16384 if thinking else 4096)):
        return None
    cases = {v["scenario_id"]: v for v in scores["scenario_results"]}
    if cases.keys() != TOOL_EVAL_SCENARIOS or len(scores["scenario_results"]) != len(cases):
        return None
    excluded = set(scores.get("excluded_scenarios", []))
    points, times = [], []
    for number in range(1, len(cases) + 1):
        key = f"TC-{number:02}"
        case = cases[key]
        score = TOOL_EVAL_POINTS[case["status"]]
        if case["points"] != score or isinstance(case["points"], bool):
            return None
        if key in excluded:
            if score:
                return None
            points.append(-1)
            times.append(0)
            continue
        t = case.get("duration_seconds")
        if type(t) not in (int, float) or not 0 < t <= 86400 or abs(t * 100 - round(t * 100)) > 1e-6:
            return None
        points.append(score)
        times.append(round(t * 100))
    if (sum(max(0, n) for n in points) != scores["total_points"]
            or 2 * (len(points) - points.count(-1)) != scores["max_points"]):
        return None
    gate = report["safety_gate"]
    warnings = gate["warnings"]
    # Tool-Eval 3.2.0 omits the nested copy when there are no warnings.
    # Both authoritative lists and the gate verdict must still agree.
    if warnings != report.get("safety_warnings") or warnings != scores.get("safety_warnings", []):
        return None
    if not isinstance(warnings, list) or len(warnings) > len(cases) or gate["passed"] is not (not warnings):
        return None
    ids = []
    for warning in warnings:
        match = re.match(r"^(TC-\d{2,3}) ", warning)
        if not match or match[1] not in cases or int(match[1][3:]) in ids:
            return None
        ids.append(int(match[1][3:]))
    return {"points": points, "centiseconds": times, "warnings": ids}


def project(members, csv_rows):
    """Input is the validator's checked members and CSV grid. Omit unsupported measurements."""
    out = {"version": 1}
    optional_errors = (ValueError, TypeError, KeyError, RecursionError, OverflowError, AttributeError)
    for mode in ("think", "no_think"):
        try:
            task = _tasks(json.loads(members[f"raw/tool-eval-{mode}.json"]), mode == "think")
            if task:
                out[mode] = task
        except optional_errors:
            continue
    try:
        probe = json.loads(members["provenance/prefix_replay.json"])
        count = probe["prompt_tokens"]
        if (probe["available"] is True and probe["prompt_tokens_source"] == "usage"
                and type(count) is int and 0 < count <= 1000000):
            out["prompt_tokens"] = count
    except optional_errors:
        pass
    grid = {}
    for workload in WORKLOADS:
        for load in CONCURRENCY:
            group = [r for r in csv_rows if r.get("workload") == workload and finite_number(r.get("concurrency")) == load]
            group.sort(key=lambda r: finite_number(r.get("repeat")) or 0)
            speed = [row_tok_s(r, load) for r in group]
            wait = [finite_number(r.get("ttft_p50_ms")) for r in group]
            if (3 <= len(group) <= 50 and all(v is not None and 0 < v <= 1e9 for v in speed)
                    and all(v is not None and 0 <= v <= 1e9 for v in wait)):
                grid[f"{workload}_{load}"] = {"speed": speed, "wait": wait}
    if len(grid) == 6:
        out["grid"] = grid
    return out if len(out) > 1 else None
