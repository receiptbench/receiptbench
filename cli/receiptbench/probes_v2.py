"""ReceiptBench CLI 0.4.x (bundle/2) active probes over /v1/chat/completions.

All probes are pure Python stdlib, deterministic given a salt, fail-soft (never
crash a Certified run on an unsupported or text-only server), and never fabricate
missing server fields or echo untrusted server error text into the signed bundle.
"""
import base64
import json
import math
import re
import secrets
import statistics
import struct
import threading
import time
import urllib.error
import urllib.request
import zlib

from .capture import normalize_openai_base_url
from .prefix_replay import build_prefix
from .smoothness import classify_sse_line, has_token_delta, percentile
from .util import sha256_bytes

STAGGERED_MIN_CONTEXT = 17_000
STAGGERED_TARGET_CHARS = 44_000
STAGGERED_STREAMS = 4
STAGGERED_DELAY_S = 1.0
STAGGERED_MAX_TOKENS = 256
STAGGERED_REPEATS = 3

BATCH_PARITY_PROMPTS = (
    "Compute 37 * 43 + 19 and show each arithmetic step clearly in short lines.",
    'Return a compact JSON object with keys "status", "count", and "items" listing three colors.',
    "Write a concise Python function named is_prime(n) that returns a boolean for integers n >= 0.",
    "List the eight planets of the solar system in order from the Sun, numbered 1 to 8.",
    "Sort these words alphabetically and output them separated by commas: mango, cedar, amber, quartz, birch, indigo.",
    "If a train travels 90 kilometers in 1.5 hours, what is its average speed in km/h? Explain in two short sentences.",
    "Convert the decimal number 250 into binary and hexadecimal, showing both results clearly.",
    "Name four primary data structures and give a five-word description of each.",
)
BATCH_PARITY_TOP1_MIN = 0.98
BATCH_PARITY_KL_MAX = 0.005
BATCH_PARITY_KL_MIN_COVERAGE = 0.95
_KL_FLOOR_LP = -20.0

DEFAULT_CONTEXT_TARGET = 131_072
MAX_CONTEXT_TARGET = 4_000_000
MAX_CONTEXT_PAYLOAD_BYTES = 16 * 1024 * 1024
_UNSUPPORTED_IMAGE_RE = re.compile(
    r"image|multimodal|vision|mmproj|unsupported|content\s+must\s+be\s+a\s+string|does\s+not\s+support",
    re.I,
)

# 5x7 crisp CC0 bitmap glyphs for digits used in the deterministic OCR vision check.
_FONT_5X7 = {
    "4": (
        "00110",
        "01010",
        "10010",
        "11111",
        "00010",
        "00010",
        "00010",
    ),
    "2": (
        "01110",
        "10001",
        "00001",
        "00110",
        "01000",
        "10000",
        "11111",
    ),
}


def _headers(api_key=None, accept="application/json"):
    h = {"Content-Type": "application/json", "Accept": accept}
    if api_key:
        h["Authorization"] = f"Bearer {api_key}"
    return h


def _post_json(url, payload, api_key=None, timeout=180, max_bytes=2 * 1024 * 1024):
    body = payload if isinstance(payload, (bytes, bytearray)) else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=_headers(api_key, "application/json"), method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = getattr(resp, "status", 200)
        raw = resp.read(max_bytes)
        return status, json.loads(raw.decode("utf-8", errors="replace"))


def _stream_sse_chat(url, payload, api_key=None, timeout=300, on_choice=None):
    """Run one streaming /v1/chat/completions call and return timing and SSE line stats."""
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=_headers(api_key, "text/event-stream"), method="POST")
    t0 = time.monotonic()
    tok_times = []
    prompt_tokens = None
    completion_tokens = None
    malformed = 0
    keepalive = 0
    saw_done = False
    saw_finish = False
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        for raw_line in resp:
            ts = time.monotonic()
            kind, obj = classify_sse_line(raw_line)
            if kind == "keepalive":
                keepalive += 1
            elif kind == "malformed":
                malformed += 1
            elif kind == "done":
                saw_done = True
                break
            elif kind == "data" and obj is not None:
                if obj.get("error") is not None:
                    raise RuntimeError("stream error event")
                usage = obj.get("usage")
                if isinstance(usage, dict):
                    pt = usage.get("prompt_tokens")
                    ct = usage.get("completion_tokens")
                    if type(pt) is int and pt > 0:
                        prompt_tokens = pt
                    if type(ct) is int and ct > 0:
                        completion_tokens = ct
                choices = obj.get("choices")
                if isinstance(choices, list) and choices and isinstance(choices[0], dict):
                    if on_choice:
                        on_choice(choices[0], (ts - t0) * 1000)
                    if choices[0].get("finish_reason") is not None:
                        saw_finish = True
                if has_token_delta(obj):
                    tok_times.append(ts)
    t1 = time.monotonic()
    if not tok_times:
        raise RuntimeError("empty stream")
    return {
        "wall_s": max(0.001, t1 - t0),
        "first_delta_s": tok_times[0],
        "last_delta_s": tok_times[-1],
        "ttft_ms": max(0.0, (tok_times[0] - t0) * 1000.0),
        "itl_deltas_ms": [(b - a) * 1000.0 for a, b in zip(tok_times, tok_times[1:])],
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "malformed_sse_lines": malformed,
        "keepalive_sse_lines": keepalive,
        "truncated": (not saw_done) and (not saw_finish),
    }


def _r3(val):
    return round(float(val), 3) if val is not None and math.isfinite(val) else None


def _lane_diagnostics(results, max_tokens):
    """Keep queueing in the wall rate. Measure output overlap independently."""
    if len(results) < 2 or any(
        not r or r["truncated"] or r["malformed_sse_lines"]
        for r in results
    ):
        return {}
    # Half-open intervals avoid double counting adjacent output windows.
    windows = [(r["first_delta_s"], r["last_delta_s"]) for r in results]
    peak = None
    if all(start < end for start, end in windows):
        peak = max(sum(a <= start < b for a, b in windows) for start, _ in windows)
    counts = [r["completion_tokens"] for r in results]
    rates = None
    if all(type(n) is int and 0 < n <= max_tokens for n in counts):
        rates = [_r3(r["completion_tokens"] / r["wall_s"]) for r in results]
    return {
        "lane_ttft_ms": [_r3(r["ttft_ms"]) for r in results],
        "lane_wall_s": [_r3(r["wall_s"]) for r in results],
        "lane_completion_tokens": counts if rates else None,
        "lane_tps": rates if rates and all(rates) else None,
        "peak_output_lanes": peak,
    }


def lane_fairness(staggered):
    if not staggered.get("available"):
        return {"status": staggered.get("status", "unavailable")}
    repeats = staggered["repeats"]
    if not repeats or not all(r.get("lane_ttft_ms") for r in repeats):
        return {"status": "unavailable"}
    summary = {
        "status": "partial",
        "peak_output_lanes": [r["peak_output_lanes"] for r in repeats],
        "lane_ttft_median_ms": [_r3(statistics.median(col)) for col in
                                zip(*(r["lane_ttft_ms"] for r in repeats))],
    }
    rates = [r.get("lane_tps") for r in repeats]
    if not all(rates):
        return summary
    floors = [percentile(row, 10) for row in rates]
    ratios = [percentile(row, 90) / floor for row, floor in zip(rates, floors)]
    return {**summary, "status": "measured", "p10_tps": _r3(statistics.median(floors)),
            "p90_over_p10": _r3(statistics.median(ratios))}


def _next_tool_call(url, payload, timeout):
    # Reassemble a single forced call. Never execute model output.
    call_id = name = args = ""
    first = None
    finish = None

    def collect(choice, elapsed_ms):
        nonlocal call_id, name, args, first, finish
        finish = choice.get("finish_reason") or finish
        delta = choice.get("delta") or {}
        if delta.get("content"):
            raise ValueError("unexpected assistant text")
        for part in delta.get("tool_calls") or []:
            if part.get("index", 0) != 0:
                raise ValueError("multiple calls")
            call_id += part.get("id") or ""
            fn = part.get("function") or {}
            name += fn.get("name") or ""
            args += fn.get("arguments") or ""
            if first is None and (name or args):
                first = elapsed_ms

    stream = _stream_sse_chat(url, payload, timeout=timeout, on_choice=collect)
    if (stream["malformed_sse_lines"] or finish not in ("tool_calls", "stop")
            or not call_id or name != "read_page" or json.loads(args) != {}):
        raise ValueError("incomplete tool call")
    timing = {"first_delta_ms": _r3(stream["ttft_ms"]), "function_ms": _r3(first),
              "complete_ms": _r3(stream["wall_s"] * 1000)}
    return timing, {"id": call_id, "type": "function",
                    "function": {"name": name, "arguments": args}}


def probe_tool_latency(base_url, model, timeout=60):
    """Measure request to first function delta after each synthetic tool result."""
    salt = secrets.token_hex(6)
    messages = [{"role": "user", "content": f"Session {salt}. Keep calling read_page for the next page."}]
    payload = {
        "model": model, "messages": messages, "stream": True, "temperature": 0, "max_tokens": 128,
        "tools": [{"type": "function", "function": {"name": "read_page",
                   "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}}],
        "tool_choice": {"type": "function", "function": {"name": "read_page"}},
    }
    samples = []
    turn = 0
    try:
        url = normalize_openai_base_url(base_url) + "/chat/completions"
        for turn in range(6):
            timing, call = _next_tool_call(url, payload, timeout)
            if turn:
                samples.append(timing)
            if turn < 5:
                messages.extend([
                    {"role": "assistant", "tool_calls": [call]},
                    {"role": "tool", "tool_call_id": call["id"],
                     "content": build_prefix(f"{salt}-{turn}", target_chars=2400)},
                ])
    except Exception as exc:
        return {"status": "unavailable", "failed_turn": turn + 1,
                "reason": type(exc).__name__}
    times = [s["function_ms"] for s in samples]
    return {"status": "measured", "append_ms": times, "turns": samples,
            "median_ms": statistics.median(times), "worst_ms": max(times)}


def recompute_staggered_summary(repeats_list, expected_streams):
    """Recompute medians across valid staggered_c4 repeats. Shared with validate.py."""
    valid = [
        r for r in repeats_list
        if isinstance(r, dict)
        and r.get("streams_ok") == expected_streams
        and isinstance(r.get("wall_s"), (int, float)) and not isinstance(r.get("wall_s"), bool) and math.isfinite(r["wall_s"])
        and isinstance(r.get("max_gap_ms"), (int, float)) and not isinstance(r.get("max_gap_ms"), bool) and math.isfinite(r["max_gap_ms"])
    ]
    if not valid:
        return None
    p99s = [
        float(r["p99_itl_ms"]) for r in valid
        if isinstance(r.get("p99_itl_ms"), (int, float)) and not isinstance(r.get("p99_itl_ms"), bool) and math.isfinite(r["p99_itl_ms"])
    ]
    gaps = [float(r["max_gap_ms"]) for r in valid]
    walls = [float(r["wall_s"]) for r in valid]
    return {
        "wall_s_median": _r3(statistics.median(walls)),
        "max_gap_ms": _r3(statistics.median(gaps)),
        "max_gap_ms_worst": _r3(max(gaps)),
        "p99_itl_ms": _r3(statistics.median(p99s)) if p99s else None,
        "valid_repeats": len(valid),
    }


def probe_staggered_c4(
    base_url,
    model,
    context_window=None,
    api_key=None,
    streams=STAGGERED_STREAMS,
    target_prompt_chars=STAGGERED_TARGET_CHARS,
    stagger_s=STAGGERED_DELAY_S,
    max_tokens=STAGGERED_MAX_TOKENS,
    repeats=STAGGERED_REPEATS,
    timeout=300,
    salt=None,
    skip_reason=None,
):
    """Run the staggered 4x16K mixed prefill+decode tail-latency probe.

    Launches `streams` salted ~16K-token prompts `stagger_s` apart for `repeats`
    repeats. `max_gap_ms` is the median of the per-repeat worst inter-chunk gap
    across all streams; `max_gap_ms_worst` records the single worst repeat gap.
    """
    base_meta = {
        "schema_version": 1,
        "streams": int(streams),
        "stagger_s": float(stagger_s),
        "max_tokens": int(max_tokens),
        "repeats_requested": int(repeats),
        "max_gap_aggregation": "median_of_per_repeat_worst",
    }
    if skip_reason:
        return {**base_meta, "available": False, "skipped": True, "status": "skipped", "skipped_reason": skip_reason, "repeats": []}
    if isinstance(context_window, int) and context_window > 0 and context_window < STAGGERED_MIN_CONTEXT:
        reason = f"context_window ({context_window}) < {STAGGERED_MIN_CONTEXT}"
        return {**base_meta, "available": False, "skipped": True, "status": "skipped", "skipped_reason": reason, "repeats": []}
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {**base_meta, "available": False, "skipped": False, "status": "error", "skipped_reason": "missing base_url or model", "repeats": []}

    url = base + "/chat/completions"
    run_salt = salt or secrets.token_hex(6)
    repeat_entries = []

    for rep in range(1, int(repeats) + 1):
        cancel = threading.Event()
        results = [None] * int(streams)
        errors = [None] * int(streams)
        threads = []
        rep_t0 = time.monotonic()

        def _worker(idx, rnum=rep):
            delay = idx * float(stagger_s)
            if delay > 0 and cancel.wait(delay):
                errors[idx] = "cancelled"
                return
            prefix = build_prefix(f"{run_salt}-stag-r{rnum}-s{idx}", target_chars=target_prompt_chars)
            payload = {
                "model": model,
                "messages": [
                    {"role": "system", "content": prefix},
                    {"role": "user", "content": f"Write a numbered list of {max_tokens // 8 or 16} short technical checklist items for shard {idx}."},
                ],
                "max_tokens": int(max_tokens),
                "temperature": 0,
                "stream": True,
                "stream_options": {"include_usage": True},
            }
            try:
                results[idx] = _stream_sse_chat(url, payload, api_key=api_key, timeout=timeout)
            except urllib.error.HTTPError as e:
                if e.code == 400 and "stream_options" in payload:
                    payload.pop("stream_options", None)
                    try:
                        results[idx] = _stream_sse_chat(url, payload, api_key=api_key, timeout=timeout)
                        return
                    except Exception as e2:
                        errors[idx] = type(e2).__name__
                        return
                errors[idx] = f"HTTP {e.code}"
            except Exception as e:
                errors[idx] = type(e).__name__

        try:
            for i in range(int(streams)):
                t = threading.Thread(target=_worker, args=(i,), daemon=True)
                threads.append(t)
                t.start()
            for t in threads:
                t.join()
        finally:
            cancel.set()
            for t in threads:
                if t.is_alive():
                    t.join(timeout=2.0)
        rep_wall = max(0.001, time.monotonic() - rep_t0)

        ok_res = [r for r in results if r is not None]
        all_itls = [d for r in ok_res for d in r["itl_deltas_ms"]]
        all_ttfts = [r["ttft_ms"] for r in ok_res]
        repeat_entries.append({
            "repeat": rep,
            "streams_ok": len(ok_res),
            **_lane_diagnostics(results, int(max_tokens)),
            "streams_err": int(streams) - len(ok_res),
            "wall_s": _r3(rep_wall),
            "max_gap_ms": _r3(max(all_itls)) if all_itls else None,
            "p99_itl_ms": _r3(percentile(all_itls, 99)),
            "p95_itl_ms": _r3(percentile(all_itls, 95)),
            "p50_itl_ms": _r3(percentile(all_itls, 50)),
            "ttft_p95_ms": _r3(percentile(all_ttfts, 95)),
            "malformed_sse_lines": sum(r["malformed_sse_lines"] for r in ok_res),
            "keepalive_sse_lines": sum(r["keepalive_sse_lines"] for r in ok_res),
            "truncated_streams": sum(1 for r in ok_res if r["truncated"]),
        })
        if not ok_res:
            cancel.set()
            break

    agg = recompute_staggered_summary(repeat_entries, int(streams))
    if agg is not None and agg["valid_repeats"] == int(repeats):
        return {
            **base_meta,
            "available": True,
            "skipped": False,
            "status": "measured",
            "salt_sha256": sha256_bytes(run_salt.encode("utf-8")),
            "wall_s_median": agg["wall_s_median"],
            "max_gap_ms": agg["max_gap_ms"],
            "max_gap_ms_worst": agg["max_gap_ms_worst"],
            "p99_itl_ms": agg["p99_itl_ms"],
            "repeats": repeat_entries,
        }
    return {
        **base_meta,
        "available": False,
        "skipped": False,
        "status": "error",
        "skipped_reason": f"completed {agg['valid_repeats'] if agg else 0}/{int(repeats)} full repeats",
        "wall_s_median": None,
        "max_gap_ms": None,
        "max_gap_ms_worst": None,
        "p99_itl_ms": None,
        "repeats": repeat_entries,
    }


def _extract_top_logprobs(entry):
    if not isinstance(entry, dict):
        return None
    raw = entry.get("top_logprobs")
    out = {}
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict) and isinstance(item.get("token"), str):
                lp = item.get("logprob")
                if isinstance(lp, (int, float)) and not isinstance(lp, bool) and math.isfinite(lp):
                    out[item["token"]] = float(lp)
    elif isinstance(raw, dict):
        for tok, lp in raw.items():
            if isinstance(tok, str) and isinstance(lp, (int, float)) and not isinstance(lp, bool) and math.isfinite(lp):
                out[tok] = float(lp)
    return out if out else None


def _kl_divergence(p_lp, q_lp):
    """Normalized KL(P || Q) over the union of returned top-logprob tokens."""
    keys = sorted(set(p_lp) | set(q_lp))
    if not keys:
        return None

    def _norm(src):
        vals = [max(_KL_FLOOR_LP, src.get(k, _KL_FLOOR_LP)) for k in keys]
        m = max(vals)
        exps = [math.exp(v - m) for v in vals]
        total = sum(exps)
        return [e / total for e in exps] if total > 0 else None

    p = _norm(p_lp)
    q = _norm(q_lp)
    if p is None or q is None:
        return None
    kl = sum(pi * (math.log(pi) - math.log(max(qi, 1e-300))) for pi, qi in zip(p, q) if pi > 0)
    return max(0.0, kl) if math.isfinite(kl) else None


def _extract_choice_tokens(data):
    choices = data.get("choices") if isinstance(data, dict) else None
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return [], [], "empty"
    c0 = choices[0]
    lp = c0.get("logprobs")
    if isinstance(lp, dict) and isinstance(lp.get("content"), list) and lp["content"]:
        toks = []
        tops = []
        for entry in lp["content"]:
            if isinstance(entry, dict) and isinstance(entry.get("token"), str):
                toks.append(entry["token"])
                tops.append(_extract_top_logprobs(entry))
        if toks:
            return toks, tops, "logprobs"
    msg = c0.get("message") if isinstance(c0.get("message"), dict) else {}
    text = msg.get("content")
    if not isinstance(text, str) or not text.strip():
        text = msg.get("reasoning_content") or msg.get("reasoning") or ""
    if not isinstance(text, str):
        text = ""
    words = re.findall(r"\S+", text.strip())
    return words, [], "text_tokens"


def _compare_pair(solo_data, batch_data):
    s_toks, s_tops, s_mode = _extract_choice_tokens(solo_data)
    b_toks, b_tops, b_mode = _extract_choice_tokens(batch_data)
    n = max(len(s_toks), len(b_toks))
    if n == 0:
        return None
    if s_mode == "logprobs" and b_mode == "logprobs":
        matched = sum(1 for a, b in zip(s_toks, b_toks) if a == b)
        kls = []
        for sp, bp in zip(s_tops, b_tops):
            if sp and bp:
                kl = _kl_divergence(sp, bp)
                if kl is not None:
                    kls.append(kl)
        return {
            "tokens_compared": n,
            "tokens_matched": matched,
            "match_rate": round(matched / n, 6),
            "mean_kl": round(statistics.mean(kls), 6) if kls else None,
            "kl_positions": len(kls),
            "comparison_mode": "logprobs",
        }
    s_words = re.findall(r"\S+", "".join(s_toks).strip()) if s_mode == "logprobs" else s_toks
    b_words = re.findall(r"\S+", "".join(b_toks).strip()) if b_mode == "logprobs" else b_toks
    n = max(len(s_words), len(b_words))
    if n == 0:
        return None
    matched = sum(1 for a, b in zip(s_words, b_words) if a == b)
    return {
        "tokens_compared": n,
        "tokens_matched": matched,
        "match_rate": round(matched / n, 6),
        "mean_kl": None,
        "kl_positions": 0,
        "comparison_mode": "text_tokens",
    }


def recompute_batch_parity_summary(per_prompt):
    """Recompute aggregate batch-parity counts and pass verdict from per_prompt entries."""
    if not per_prompt or not all(isinstance(p, dict) for p in per_prompt):
        return None
    compared = 0
    matched = 0
    kl_sum = 0.0
    kl_pos = 0
    for p in per_prompt:
        tc = p.get("tokens_compared")
        tm = p.get("tokens_matched")
        if type(tc) is not int or type(tm) is not int or tc < 1 or tm < 0 or tm > tc:
            return None
        mr = p.get("match_rate")
        if type(mr) not in (int, float) or not math.isfinite(mr) or abs(float(mr) - float(tm) / float(tc)) > 1e-4:
            return None
        compared += tc
        matched += tm
        kp = p.get("kl_positions")
        mkl = p.get("mean_kl")
        if type(kp) is not int or not (0 <= kp <= tc):
            return None
        if (mkl is None) != (kp == 0):
            return None
        if mkl is not None:
            if type(mkl) not in (int, float) or not math.isfinite(mkl) or mkl < 0:
                return None
            kl_sum += float(mkl) * kp
            kl_pos += kp
    if compared < 1:
        return None
    rate = round(matched / compared, 6)
    mean_kl = round(kl_sum / kl_pos, 6) if kl_pos > 0 else None
    kl_ok = mean_kl is not None and mean_kl <= BATCH_PARITY_KL_MAX and kl_pos >= BATCH_PARITY_KL_MIN_COVERAGE * compared
    passed = bool(rate >= BATCH_PARITY_TOP1_MIN or kl_ok)
    return {
        "tokens_compared": compared,
        "tokens_matched": matched,
        "top1_match_rate": rate,
        "mean_kl": mean_kl,
        "passed": passed,
    }


def probe_batch_parity(
    base_url,
    model,
    api_key=None,
    prompt_count=8,
    max_tokens=64,
    seed=42,
    timeout=180,
    salt=None,
    skip_reason=None,
):
    """Run C8-vs-C1 greedy batch-parity probe across salted deterministic prompts."""
    base_meta = {
        "schema_version": 1,
        "prompt_count": int(prompt_count),
        "max_tokens": int(max_tokens),
        "seed": int(seed),
        "temperature": 0,
        "top1_threshold": BATCH_PARITY_TOP1_MIN,
        "kl_threshold": BATCH_PARITY_KL_MAX,
    }
    if skip_reason:
        return {
            **base_meta,
            "available": False, "status": "skipped", "passed": None,
            "skipped_reason": skip_reason, "tokens_compared": 0, "tokens_matched": 0,
            "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }
    if int(prompt_count) <= 0:
        return {
            **base_meta,
            "available": False, "status": "error", "passed": None,
            "skipped_reason": "prompt_count must be >= 1", "tokens_compared": 0, "tokens_matched": 0,
            "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {
            **base_meta,
            "available": False, "status": "error", "passed": None,
            "skipped_reason": "missing base_url or model", "tokens_compared": 0, "tokens_matched": 0,
            "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }

    url = base + "/chat/completions"
    run_salt = salt or secrets.token_hex(6)
    prompts = [
        f"[rb-bp-{run_salt}-{i}] {BATCH_PARITY_PROMPTS[i % len(BATCH_PARITY_PROMPTS)]}"
        for i in range(int(prompt_count))
    ]
    use_logprobs = [True]
    lp_lock = threading.Lock()

    def _call(prompt_text):
        with lp_lock:
            want_lp = use_logprobs[0]
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": prompt_text}],
            "max_tokens": int(max_tokens),
            "temperature": 0,
            "top_p": 1.0,
            "seed": int(seed),
            "stream": False,
        }
        if want_lp:
            payload["logprobs"] = True
            payload["top_logprobs"] = 5
        try:
            _, data = _post_json(url, payload, api_key=api_key, timeout=timeout)
            return data
        except urllib.error.HTTPError as e:
            if e.code in (400, 422) and want_lp:
                with lp_lock:
                    use_logprobs[0] = False
                payload.pop("logprobs", None)
                payload.pop("top_logprobs", None)
                _, data = _post_json(url, payload, api_key=api_key, timeout=timeout)
                return data
            raise

    solo = []
    try:
        for pr in prompts:
            solo.append(_call(pr))
    except urllib.error.HTTPError as e:
        return {
            **base_meta, "available": False, "status": "error", "passed": None,
            "skipped_reason": f"solo C1 returned HTTP {e.code}", "tokens_compared": 0,
            "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }
    except Exception as e:
        return {
            **base_meta, "available": False, "status": "error", "passed": None,
            "skipped_reason": f"solo C1 failed ({type(e).__name__})", "tokens_compared": 0,
            "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }

    batch = [None] * len(prompts)
    batch_err = [None] * len(prompts)
    barrier = threading.Barrier(len(prompts), timeout=30)

    def _batch_worker(idx):
        try:
            try:
                barrier.wait()
            except threading.BrokenBarrierError:
                pass
            batch[idx] = _call(prompts[idx])
        except urllib.error.HTTPError as e:
            batch_err[idx] = f"HTTP {e.code}"
        except Exception as e:
            batch_err[idx] = type(e).__name__

    threads = [threading.Thread(target=_batch_worker, args=(i,), daemon=True) for i in range(len(prompts))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    if any(err is not None or batch[i] is None for i, err in enumerate(batch_err)):
        first_err = next((e for e in batch_err if e is not None), "missing response")
        return {
            **base_meta, "available": False, "status": "error", "passed": None,
            "skipped_reason": f"concurrent batch failed ({first_err})", "tokens_compared": 0,
            "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
        }

    per_prompt = []
    for i, (s_data, b_data) in enumerate(zip(solo, batch)):
        cmp_res = _compare_pair(s_data, b_data)
        if cmp_res is None:
            return {
                **base_meta, "available": False, "status": "error", "passed": None,
                "skipped_reason": f"empty response on prompt {i}", "tokens_compared": 0,
                "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": [],
            }
        per_prompt.append({"index": i, **cmp_res})

    agg = recompute_batch_parity_summary(per_prompt)
    return {
        **base_meta,
        "available": True,
        "status": "passed" if agg["passed"] else "failed",
        "salt_sha256": sha256_bytes(run_salt.encode("utf-8")),
        "top1_match_rate": agg["top1_match_rate"],
        "mean_kl": agg["mean_kl"],
        "tokens_compared": agg["tokens_compared"],
        "tokens_matched": agg["tokens_matched"],
        "passed": agg["passed"],
        "per_prompt": per_prompt,
    }


def _png_chunk(chunk_type, data):
    crc = zlib.crc32(chunk_type)
    crc = zlib.crc32(data, crc) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_png_rgb(width, height, rgb_bytes):
    """Encode a flat RGB24 byte buffer (width * height * 3) as a valid PNG image."""
    stride = width * 3
    if len(rgb_bytes) != stride * height:
        raise ValueError("rgb_bytes length does not match width * height * 3")
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # PNG filter type 0 (None)
        raw.extend(rgb_bytes[y * stride:(y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(bytes(raw), level=6))
        + _png_chunk(b"IEND", b"")
    )


def _make_ocr_42_png():
    w, h, scale = 96, 64, 6
    buf = bytearray([255, 255, 255] * (w * h))
    # Two 5x7 glyphs with 2-pixel gap: (5 + 2 + 5) * 6 = 72 wide, 7 * 6 = 42 tall.
    ox = (w - 72) // 2
    oy = (h - 42) // 2
    for gi, ch in enumerate(("4", "2")):
        glyph = _FONT_5X7[ch]
        gx0 = ox + gi * 7 * scale
        for gy, row in enumerate(glyph):
            for gx, bit in enumerate(row):
                if bit == "1":
                    for dy in range(scale):
                        py = oy + gy * scale + dy
                        for dx in range(scale):
                            px = gx0 + gx * scale + dx
                            pos = (py * w + px) * 3
                            buf[pos:pos + 3] = b"\x00\x00\x00"
    return encode_png_rgb(w, h, buf)


def _make_red_swatch_png():
    w, h = 64, 64
    return encode_png_rgb(w, h, bytes([255, 0, 0]) * (w * h))


def _make_three_blue_circles_png():
    w, h = 120, 64
    buf = bytearray([255, 255, 255] * (w * h))
    centers = ((24, 32), (60, 32), (96, 32))
    r2 = 12 * 12
    for y in range(h):
        for x in range(w):
            for cx, cy in centers:
                if (x - cx) ** 2 + (y - cy) ** 2 <= r2:
                    pos = (y * w + x) * 3
                    buf[pos:pos + 3] = b"\x00\x40\xff"
                    break
    return encode_png_rgb(w, h, buf)


def build_vision_fixtures():
    """Return the three deterministic CC0 vision sanity check tuples."""
    return (
        (
            "ocr_42",
            "Read the two-digit number in this image. Reply with only the digits.",
            _make_ocr_42_png(),
            lambda text: bool(re.search(r"(?<!\d)42(?!\d)", text)),
        ),
        (
            "color_red",
            "What is the single solid color of this image? Reply with one word.",
            _make_red_swatch_png(),
            lambda text: bool(re.search(r"\bred\b", text.lower())),
        ),
        (
            "count_3",
            "How many blue circles are in this image? Reply with only the number.",
            _make_three_blue_circles_png(),
            lambda text: bool(re.search(r"(?<!\d)3(?!\d)", text) or re.search(r"\bthree\b", text.lower())),
        ),
    )


def probe_vision(base_url, model, api_key=None, timeout=60, skip_reason=None):
    """Run the 3-image deterministic CC0 vision sanity probe (OCR, color, count)."""
    fixtures = build_vision_fixtures()
    base_meta = {"schema_version": 1, "total_count": len(fixtures)}
    if skip_reason:
        return {
            **base_meta, "available": False, "status": "not_applicable",
            "passed_count": 0, "skipped_reason": skip_reason, "checks": [],
        }
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {
            **base_meta, "available": False, "status": "error",
            "passed_count": 0, "skipped_reason": "missing base_url or model", "checks": [],
        }

    url = base + "/chat/completions"
    checks = []
    passed = 0
    use_ctk = True
    for name, prompt, png_bytes, grader in fixtures:
        img_sha = sha256_bytes(png_bytes)
        b64 = base64.b64encode(png_bytes).decode("ascii")

        def _make_payload(max_toks, with_ctk):
            p = {
                "model": model,
                "messages": [{
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                    ],
                }],
                "temperature": 0,
                "max_tokens": max_toks,
                "stream": False,
            }
            if with_ctk:
                p["chat_template_kwargs"] = {"enable_thinking": False}
            return p

        try:
            try:
                status, data = _post_json(url, _make_payload(24, use_ctk), api_key=api_key, timeout=timeout, max_bytes=256 * 1024)
            except urllib.error.HTTPError as e:
                if use_ctk and e.code in (400, 422):
                    use_ctk = False
                    status, data = _post_json(url, _make_payload(24, False), api_key=api_key, timeout=timeout, max_bytes=256 * 1024)
                else:
                    raise
        except urllib.error.HTTPError as e:
            err_body = ""
            try:
                err_body = e.read(512).decode("utf-8", errors="replace")
            except Exception:
                pass
            if e.code in (400, 422) or (e.code in (404, 500) and _UNSUPPORTED_IMAGE_RE.search(err_body)):
                return {
                    **base_meta,
                    "available": True,
                    "status": "unsupported",
                    "passed_count": 0,
                    "http_status": int(e.code),
                    "skipped_reason": "server rejected image_url input",
                    "checks": [{"check": name, "image_sha256": img_sha, "passed": False, "http_status": int(e.code)}],
                }
            return {
                **base_meta,
                "available": False,
                "status": "error",
                "passed_count": passed,
                "http_status": int(e.code),
                "skipped_reason": f"server returned HTTP {e.code}",
                "checks": checks,
            }
        except Exception as e:
            return {
                **base_meta,
                "available": False,
                "status": "error",
                "passed_count": passed,
                "skipped_reason": f"vision probe failed ({type(e).__name__})",
                "checks": checks,
            }

        def _extract_msg_text(resp_data):
            ch = resp_data.get("choices") if isinstance(resp_data, dict) else None
            m = ch[0].get("message") if isinstance(ch, list) and ch and isinstance(ch[0], dict) else {}
            if not isinstance(m, dict):
                return "", ""
            txt = m.get("content") if isinstance(m.get("content"), str) else ""
            rc = m.get("reasoning_content")
            rsn = rc if isinstance(rc, str) and rc else (
                m.get("reasoning") if isinstance(m.get("reasoning"), str) else ""
            )
            return txt, rsn

        text, reasoning = _extract_msg_text(data)
        if not text.strip() and reasoning.strip():
            # Thinking-by-default VLM exhausted the 24-token budget inside reasoning; retry once with 256 tokens.
            try:
                status, data = _post_json(url, _make_payload(256, use_ctk), api_key=api_key, timeout=timeout, max_bytes=256 * 1024)
                text, _ = _extract_msg_text(data)
            except Exception:
                pass
        ok = bool(grader(text))
        if ok:
            passed += 1
        checks.append({
            "check": name,
            "image_sha256": img_sha,
            "passed": ok,
            "http_status": int(status),
            "answer_len": len(text.strip()),
        })

    return {
        **base_meta,
        "available": True,
        "status": "verified" if passed == len(fixtures) else "failed",
        "passed_count": passed,
        "checks": checks,
    }


_CTX_UNIT = "0 1 2 3 4 5 6 7 8 9 "
_CTX_UNIT_DEFAULT_TOKENS = 10
_CTX_CAL_N1 = 16
_CTX_CAL_N2 = 80


def _build_context_payload_bytes(model, salt, approx_tokens, max_tokens=1, repeats_override=None):
    """Build a bounded UTF-8 JSON payload representing ~approx_tokens via chunked assembly."""
    # Digits separated by spaces tokenize at ~1-2 bytes per token across common BPE vocabularies.
    prefix_open = json.dumps(f"[rb-ctx-{salt}] ")[:-1]
    head = (
        '{"model":' + json.dumps(model)
        + ',"max_tokens":' + str(int(max_tokens))
        + ',"temperature":0,"stream":false,"messages":[{"role":"user","content":'
        + prefix_open
    ).encode("utf-8")
    tail = b' Reply OK."}]}'
    if repeats_override is not None:
        repeats = max(1, int(repeats_override))
    else:
        repeats = max(1, int(math.ceil(approx_tokens / _CTX_UNIT_DEFAULT_TOKENS)))
    unit_bytes = _CTX_UNIT.encode("ascii")
    body_len = len(head) + repeats * len(unit_bytes) + len(tail)
    if body_len > MAX_CONTEXT_PAYLOAD_BYTES:
        raise MemoryError("context probe payload exceeds safety cap")
    buf = bytearray()
    buf.extend(head)
    block = unit_bytes * 256
    full_blocks, rem = divmod(repeats, 256)
    for _ in range(full_blocks):
        buf.extend(block)
    if rem:
        buf.extend(unit_bytes * rem)
    buf.extend(tail)
    return bytes(buf), repeats * _CTX_UNIT_DEFAULT_TOKENS + 8


def probe_context_boundary(
    base_url,
    model,
    context_window=None,
    native_context_window=None,
    probe_native_ctx=False,
    api_key=None,
    timeout=600,
    salt=None,
    skip_reason=None,
):
    """Send a live context-boundary request (128K default, or opt-in native context) plus +1 over-limit check."""
    declared = context_window if type(context_window) is int and context_window > 0 else None
    native = native_context_window if type(native_context_window) is int and native_context_window > 0 else declared
    base_meta = {
        "schema_version": 1,
        "declared_ctx": declared,
        "native_ctx": native,
        "probe_native_ctx": bool(probe_native_ctx),
    }
    if skip_reason:
        return {
            **base_meta, "available": False, "skipped": True, "status": "skipped",
            "skipped_reason": skip_reason, "boundary_accepted": None, "probed_ctx": None,
        }
    if declared is None or declared < 1024:
        return {
            **base_meta, "available": False, "skipped": True, "status": "skipped",
            "skipped_reason": "context_window not declared or < 1024", "boundary_accepted": None, "probed_ctx": None,
        }
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {
            **base_meta, "available": False, "skipped": False, "status": "error",
            "skipped_reason": "missing base_url or model", "boundary_accepted": None, "probed_ctx": None,
        }

    if probe_native_ctx and native is not None:
        target_ctx = native
    elif declared >= DEFAULT_CONTEXT_TARGET:
        target_ctx = DEFAULT_CONTEXT_TARGET
    else:
        target_ctx = declared

    capped_reason = None
    if target_ctx > MAX_CONTEXT_TARGET:
        target_ctx = MAX_CONTEXT_TARGET
        capped_reason = f"capped at {MAX_CONTEXT_TARGET} tokens for memory safety"

    # Leave small headroom for chat template tokens and max_tokens=1 when hitting the exact declared limit.
    send_tokens = max(64, target_ctx - 32) if target_ctx >= declared else target_ctx
    run_salt = salt or secrets.token_hex(6)
    url = base + "/chat/completions"

    # Two-point tokenizer density calibration (n1=16, n2=80) to separate fixed chat/system overhead from per-unit tokens.
    def _cal_prompt_tokens(reps, suffix):
        try:
            cal_bytes, _ = _build_context_payload_bytes(model, run_salt + suffix, 0, max_tokens=1, repeats_override=reps)
            cal_status, cal_data = _post_json(url, cal_bytes, api_key=api_key, timeout=min(timeout, 60), max_bytes=256 * 1024)
            if 200 <= int(cal_status) < 300 and isinstance(cal_data, dict):
                cal_usage = cal_data.get("usage")
                cal_pt = cal_usage.get("prompt_tokens") if isinstance(cal_usage, dict) else None
                if type(cal_pt) is int and cal_pt > 0:
                    return cal_pt
        except Exception:
            return None
        return None

    tokens_per_unit = float(_CTX_UNIT_DEFAULT_TOKENS)
    overhead = 0.0
    calibrated = False
    pt1 = _cal_prompt_tokens(_CTX_CAL_N1, "-cal1")
    pt2 = _cal_prompt_tokens(_CTX_CAL_N2, "-cal2")
    if pt1 is not None and pt2 is not None and pt2 > pt1:
        tokens_per_unit = max(1.0, float(pt2 - pt1) / float(_CTX_CAL_N2 - _CTX_CAL_N1))
        overhead = max(0.0, float(pt1) - _CTX_CAL_N1 * tokens_per_unit)
        calibrated = True
    elif pt2 is not None:
        tokens_per_unit = max(1.0, float(pt2) / float(_CTX_CAL_N2))
        calibrated = True
    elif pt1 is not None:
        tokens_per_unit = max(1.0, float(pt1) / float(_CTX_CAL_N1))
        calibrated = True

    boundary_repeats = max(1, int(math.floor(max(1.0, send_tokens - overhead) / tokens_per_unit)))
    try:
        payload_bytes, raw_est = _build_context_payload_bytes(
            model, run_salt, send_tokens, max_tokens=1, repeats_override=boundary_repeats,
        )
    except MemoryError:
        return {
            **base_meta, "available": False, "skipped": True, "status": "skipped",
            "skipped_reason": "context payload exceeds 16 MiB safety cap",
            "target_ctx": int(target_ctx), "boundary_accepted": None, "probed_ctx": None,
        }

    boundary_status = None
    prompt_tokens = None
    boundary_accepted = False
    try:
        boundary_status, data = _post_json(url, payload_bytes, api_key=api_key, timeout=timeout, max_bytes=256 * 1024)
        boundary_accepted = 200 <= int(boundary_status) < 300
        usage = data.get("usage") if isinstance(data, dict) else None
        if isinstance(usage, dict):
            pt = usage.get("prompt_tokens")
            if type(pt) is int and 0 < pt <= 100_000_000:
                prompt_tokens = pt
    except urllib.error.HTTPError as e:
        boundary_status = int(e.code)
        if e.code in (400, 413, 422):
            boundary_accepted = False
        else:
            return {
                **base_meta, "available": False, "skipped": False, "status": "error",
                "target_ctx": int(target_ctx), "boundary_accepted": None, "boundary_status": boundary_status,
                "probed_ctx": None, "prompt_tokens": None,
                "over_limit_checked": False, "over_limit_rejected": None, "over_limit_status": None,
                "skipped_reason": f"boundary probe returned HTTP {e.code}",
            }
    except Exception as e:
        return {
            **base_meta, "available": False, "skipped": False, "status": "error",
            "target_ctx": int(target_ctx), "boundary_accepted": None, "boundary_status": None,
            "probed_ctx": None, "prompt_tokens": None,
            "over_limit_checked": False, "over_limit_rejected": None, "over_limit_status": None,
            "skipped_reason": f"boundary probe failed ({type(e).__name__})",
        }

    probed_ctx = None
    probed_source = None
    if boundary_accepted:
        if prompt_tokens is not None:
            probed_ctx = int(prompt_tokens)
            probed_source = "usage"
        else:
            est_tokens = int(round(overhead + boundary_repeats * tokens_per_unit)) if calibrated else int(raw_est)
            probed_ctx = max(1, min(int(target_ctx), est_tokens))
            probed_source = "estimated"

    over_checked = False
    over_rejected = None
    over_status = None
    should_check_over = boundary_accepted and native is not None and (probe_native_ctx or target_ctx == native) and capped_reason is None
    if should_check_over:
        if prompt_tokens is not None and boundary_repeats > 0:
            if prompt_tokens > overhead:
                observed_tpu = max(1.0, float(prompt_tokens - overhead) / float(boundary_repeats))
            else:
                observed_tpu = tokens_per_unit
            needed_extra = max(1, (native - prompt_tokens) + 1)
            extra_repeats = max(1, int(math.ceil(needed_extra / observed_tpu)) + 1)
            over_repeats = boundary_repeats + extra_repeats
        else:
            over_repeats = max(boundary_repeats + 1, int(math.ceil(max(1.0, (native + 64) - overhead) / tokens_per_unit)) + 1)
        try:
            over_bytes, _ = _build_context_payload_bytes(
                model, run_salt + "x", 0, max_tokens=1, repeats_override=over_repeats,
            )
            over_checked = True
            over_status, _ = _post_json(url, over_bytes, api_key=api_key, timeout=timeout, max_bytes=256 * 1024)
            over_rejected = False
        except urllib.error.HTTPError as e:
            over_checked = True
            over_status = int(e.code)
            over_rejected = True if e.code in (400, 413, 422) else None
        except MemoryError:
            over_checked = False
        except Exception:
            over_checked = True
            over_rejected = None

    out = {
        **base_meta,
        "available": True,
        "skipped": False,
        "status": "measured" if boundary_accepted else "failed",
        "target_ctx": int(target_ctx),
        "boundary_accepted": boundary_accepted,
        "boundary_status": boundary_status,
        "prompt_tokens": prompt_tokens,
        "probed_ctx": probed_ctx,
        "probed_ctx_source": probed_source,
        "over_limit_checked": over_checked,
        "over_limit_rejected": over_rejected,
        "over_limit_status": over_status,
    }
    if capped_reason:
        out["capped_reason"] = capped_reason
    return out
