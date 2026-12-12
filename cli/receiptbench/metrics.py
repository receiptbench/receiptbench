import csv
import io
from itertools import islice
import math
import re
import statistics

from .pins import CONCURRENCY, WORKLOADS

# Official NVIDIA NVML clocks event / throttle reason bitmask definitions (nvml.h).
NVML_CLOCK_EVENTS = (
    (0x0001, "gpu_idle"),
    (0x0002, "applications_clocks_setting"),
    (0x0004, "sw_power_cap"),
    (0x0008, "hw_slowdown"),
    (0x0010, "sync_boost"),
    (0x0020, "sw_thermal_slowdown"),
    (0x0040, "hw_thermal_slowdown"),
    (0x0080, "hw_power_brake_slowdown"),
    (0x0100, "display_clock_setting"),
    (0x0400, "reliability_policy_limit"),
)
NVML_THERMAL_MASK = 0x0020 | 0x0040
_HEX_MASK_RE = re.compile(r"^0x[0-9a-fA-F]{1,16}$")


def parse_csv(text, max_rows=None):
    reader = csv.DictReader(io.StringIO(text), strict=True)
    if max_rows is None:
        return list(reader)
    rows = list(islice(reader, max_rows + 1))
    if len(rows) > max_rows:
        raise csv.Error("too many measurement rows")
    return rows


def finite_number(v):
    try:
        number = float(v)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


def row_tok_s(row, concurrency=None):
    # Prefer usage-verified per_stream_wall_tok_s_median * concurrency so engines that pack
    # multiple tokens per SSE chunk (MTP / speculative decoding / coalesced streaming) are not
    # under-counted by sparklab's SSE-chunk-based aggregate_tok_s.
    c = int(finite_number(row.get("concurrency")) or 0) if concurrency is None else concurrency
    wall = finite_number(row.get("per_stream_wall_tok_s_median"))
    if wall is not None and wall > 0:
        return round(wall * max(1, c), 3)
    return finite_number(row.get("aggregate_tok_s"))


def summarize(rows):
    by = {}
    errors = 0
    for r in rows:
        errors += int(finite_number(r.get("requests_err")) or 0)
        by.setdefault((r.get("workload"), int(finite_number(r.get("concurrency")) or 0)), []).append(r)

    def series(workload, c, field):
        ordered = sorted(by.get((workload, c), []), key=lambda r: int(finite_number(r.get("repeat")) or 0))
        if field == "tok_s":
            return [v for v in (row_tok_s(r, c) for r in ordered) if v is not None]
        return [v for v in (finite_number(r.get(field)) for r in ordered) if v is not None]

    def both(c):
        d, a = series("draftable", c, "tok_s"), series("adversarial", c, "tok_s")
        return [round((x + y) / 2, 3) for x, y in zip(d, a)]

    repeat_values = {
        "c1_draftable_toks": series("draftable", 1, "tok_s"),
        "c1_adversarial_toks": series("adversarial", 1, "tok_s"),
        "c4_agg_toks": both(4),
        "c8_agg_toks": both(8),
        "ttft_ms_p50": series("draftable", 1, "ttft_p50_ms"),
    }
    windows = [w for w in (finite_number(r.get("window_s")) for r in rows) if w is not None]
    out = {k: (round(statistics.median(v), 3) if v else None) for k, v in repeat_values.items()}
    out.update(
        repeats=min((len(v) for k, v in by.items() if k[1] in CONCURRENCY), default=0),
        min_window_s=min(windows) if windows else None,
        error_count=errors,
        repeat_values=repeat_values,
        workloads=sorted({k[0] for k in by if k[0]}),
        token_sources=sorted({r.get("token_source") or "" for r in rows}),
    )
    return out


def spread(values):
    if len(values) < 2:
        return 0.0
    m = statistics.mean(values)
    return max(abs(v - m) for v in values) / m if m else 0.0


def workload_worst_spread(rows, concurrencies=CONCURRENCY):
    """Return worst throughput repeat spread across configured concurrencies for a single workload's rows."""
    by = {}
    for r in rows:
        c = int(finite_number(r.get("concurrency")) or 0)
        if c in concurrencies:
            by.setdefault((r.get("workload") or "", c), []).append(r)
    worst = 0.0
    for (_wl, c), group in by.items():
        ordered = sorted(group, key=lambda r: int(finite_number(r.get("repeat")) or 0))
        vals = [v for v in (row_tok_s(r, c) for r in ordered) if v is not None]
        s = spread(vals)
        if s > worst:
            worst = s
    return worst


def decode_throttle_mask(raw):
    """Decode SparkLab's throttle_seen field into NVML event names.

    Safeguard: SparkLab's pinned sampler can contaminate throttle_seen on multi-GPU rigs.
    Malformed tokens return malformed=True and are never misread as thermal throttling.
    """
    if raw is None:
        return {"events": [], "thermal_slowdown": False, "malformed": False}
    text = str(raw).strip()
    if not text or text.lower() in ("none", "n/a", "null", "0", "0x0"):
        return {"events": [], "thermal_slowdown": False, "malformed": False}

    events = set()
    thermal = False
    malformed = False
    for part in re.split(r"[,|;\s]+", text):
        tok = part.strip()
        if not tok or tok.lower() in ("none", "0", "0x0"):
            continue
        if not _HEX_MASK_RE.fullmatch(tok):
            malformed = True
            continue
        mask = int(tok, 16)
        if mask == 0:
            continue
        if mask & NVML_THERMAL_MASK:
            thermal = True
        known_bits = 0
        for bit, name in NVML_CLOCK_EVENTS:
            if mask & bit:
                known_bits |= bit
                if bit != 0x0001:  # ignore gpu_idle noise
                    events.add(name)
        unknown = mask & ~known_bits
        if unknown:
            # Preserve unknown future-driver bits individually.
            bit = 1
            while bit <= unknown:
                if unknown & bit:
                    events.add(f"unknown_0x{bit:x}")
                bit <<= 1
    return {"events": sorted(events), "thermal_slowdown": thermal, "malformed": malformed}


def _snapshot_gpu0(snap):
    """Extract (temp_c, power_w) from provenance/clocks_{before,after}.json GPU 0 if available."""
    if not isinstance(snap, dict) or not snap.get("available"):
        return None, None
    gpus = snap.get("gpus")
    if not isinstance(gpus, list) or not gpus or not isinstance(gpus[0], dict):
        return None, None
    g0 = gpus[0]
    t = finite_number(g0.get("temp_c"))
    p = finite_number(g0.get("power_w"))
    return (round(t, 1) if t is not None and -50 <= t <= 200 else None), (round(p, 1) if p is not None and 0 <= p <= 5000 else None)


def summarize_thermal(rows, clocks_before=None, clocks_after=None):
    """Build a deterministic, informational heat-soak & sustained-performance summary from SparkLab CSV rows.

    Uses the exact same row_tok_s() and spread() formulas as the certified validator so drift and spread
    never disagree with certified throughput or noise checks.
    """
    by = {}
    for r in rows or ():
        wl = (r.get("workload") or "").strip()
        c = int(finite_number(r.get("concurrency")) or 0)
        if wl and c > 0:
            by.setdefault((wl, c), []).append(r)

    ordered_keys = sorted(
        by.keys(),
        key=lambda k: (WORKLOADS.index(k[0]) if k[0] in WORKLOADS else 99, k[0], k[1]),
    )

    series = []
    all_temps = []
    all_peak_power = []
    all_sustained_power = []
    all_min_clocks = []
    all_events = set()
    any_thermal_slowdown = False
    any_malformed = False
    worst_spread = 0.0
    c1_draft_drift = None

    for wl, c in ordered_keys:
        group = sorted(by[(wl, c)], key=lambda r: int(finite_number(r.get("repeat")) or 0))
        toks = [v for v in (row_tok_s(r, c) for r in group) if v is not None]
        sp = round(spread(toks) * 100.0, 2) if len(toks) >= 2 else 0.0
        if sp > worst_spread:
            worst_spread = sp
        drift = round(((toks[-1] - toks[0]) / toks[0]) * 100.0, 2) if len(toks) >= 2 and toks[0] > 0 else None
        if wl == "draftable" and c == 1:
            c1_draft_drift = drift

        temps = []
        mean_powers = []
        peak_powers = []
        min_clocks = []
        samples = []
        row_events = set()
        row_thermal = False
        row_malformed = False

        for r in group:
            t = finite_number(r.get("temp_c_max"))
            if t is not None and 0 < t <= 150:
                temps.append(round(t, 1))
            pm = finite_number(r.get("power_w_mean"))
            if pm is not None and 0 < pm <= 5000:
                mean_powers.append(round(pm, 1))
            px = finite_number(r.get("power_w_max"))
            if px is not None and 0 < px <= 5000:
                peak_powers.append(round(px, 1))
            clk = finite_number(r.get("sm_clock_min"))
            if clk is not None and 0 < clk <= 10000:
                min_clocks.append(round(clk, 1))
            gs = finite_number(r.get("gpu_samples"))
            if gs is not None and gs >= 0:
                samples.append(int(gs))
            dec = decode_throttle_mask(r.get("throttle_seen"))
            row_events.update(dec["events"])
            row_thermal = row_thermal or dec["thermal_slowdown"]
            row_malformed = row_malformed or dec["malformed"]

        all_temps.extend(temps)
        all_peak_power.extend(peak_powers)
        all_sustained_power.extend(mean_powers)
        all_min_clocks.extend(min_clocks)
        all_events.update(row_events)
        any_thermal_slowdown = any_thermal_slowdown or row_thermal
        any_malformed = any_malformed or row_malformed

        entry = {
            "workload": wl,
            "concurrency": c,
            "repeats": len(toks),
            "drift_pct": drift,
            "spread_pct": sp,
            "temp_c_by_repeat": temps,
            "temp_c_max": max(temps) if temps else None,
            "power_w_mean_max": max(mean_powers) if mean_powers else None,
            "power_w_peak": max(peak_powers) if peak_powers else None,
            "sm_clock_min_mhz": min(min_clocks) if min_clocks else None,
            "gpu_samples_by_repeat": samples,
            "clock_events": sorted(row_events),
            "thermal_slowdown": row_thermal,
        }
        if row_malformed:
            entry["throttle_malformed"] = True
        series.append(entry)

    before_temp, before_power = _snapshot_gpu0(clocks_before)
    after_temp, after_power = _snapshot_gpu0(clocks_after)
    has_gpu_telemetry = bool(all_temps or all_peak_power or all_sustained_power or all_min_clocks or before_temp is not None)

    return {
        "available": bool(series),
        "has_gpu_telemetry": has_gpu_telemetry,
        "scope": "sampled_gpu",
        "before_temp_c": before_temp,
        "after_temp_c": after_temp,
        "peak_temp_c": max(all_temps) if all_temps else None,
        "before_power_w": before_power,
        "after_power_w": after_power,
        "sustained_power_w": max(all_sustained_power) if all_sustained_power else None,
        "peak_power_w": max(all_peak_power) if all_peak_power else None,
        "min_sm_clock_mhz": min(all_min_clocks) if all_min_clocks else None,
        "c1_draft_drift_pct": c1_draft_drift,
        "worst_spread_pct": round(worst_spread, 2),
        "thermal_slowdown": any_thermal_slowdown,
        "clock_events": sorted(all_events),
        "throttle_malformed": any_malformed,
        "series": series,
    }
