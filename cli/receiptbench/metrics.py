import csv
import io
import statistics

from .pins import CONCURRENCY


def parse_csv(text):
    return list(csv.DictReader(io.StringIO(text)))


def _f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def summarize(rows):
    by = {}
    errors = 0
    for r in rows:
        errors += int(_f(r.get("requests_err")) or 0)
        by.setdefault((r.get("workload"), int(_f(r.get("concurrency")) or 0)), []).append(r)

    def series(workload, c, field):
        ordered = sorted(by.get((workload, c), []), key=lambda r: int(_f(r.get("repeat")) or 0))
        return [v for v in (_f(r.get(field)) for r in ordered) if v is not None]

    def both(c):
        d, a = series("draftable", c, "aggregate_tok_s"), series("adversarial", c, "aggregate_tok_s")
        return [round((x + y) / 2, 3) for x, y in zip(d, a)]

    repeat_values = {
        "c1_draftable_toks": series("draftable", 1, "aggregate_tok_s"),
        "c1_adversarial_toks": series("adversarial", 1, "aggregate_tok_s"),
        "c4_agg_toks": both(4),
        "c8_agg_toks": both(8),
        "ttft_ms_p50": series("draftable", 1, "ttft_p50_ms"),
    }
    windows = [w for w in (_f(r.get("window_s")) for r in rows) if w is not None]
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
