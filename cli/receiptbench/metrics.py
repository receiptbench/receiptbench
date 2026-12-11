import csv
import io
from itertools import islice
import math
import statistics

from .pins import CONCURRENCY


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
