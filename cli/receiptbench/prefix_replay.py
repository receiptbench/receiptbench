"""32K Prefix-Cache Replay TTFT and greedy parity probe over /v1/chat/completions.

Measures three real-world agentic long-context properties:
  1. Cold ~32K prefill throughput (prefill_32k_toks / cold_tok_s) and cold TTFT
  2. Warm prefix-cache replay TTFT (replay_32k_ttft_ms / warm_ttft_s), speedup,
     and reported cache-reuse ratio (usage.prompt_tokens_details.cached_tokens)
  3. Cold-vs-warm greedy output parity over the first 8 tokens at temperature=0

Pass 1 uses a per-run salt at byte 0 of the shared prefix with Question 1 (cold).
Pass 2 sends the byte-identical prefix with Question 2 (warm prefix replay; a
different suffix ensures a whole-prompt response cache cannot fake a hit).
Pass 3 replays the byte-identical prefix with Question 1 at temperature=0, seed=42
to verify greedy parity against Pass 1 without altering Pass 1/2 timing.
"""
import hashlib
import json
import math
import re
import secrets
import time
import urllib.error
import urllib.request

from .capture import normalize_openai_base_url
from .redact import scrub_text
from .util import sha256_bytes

PREFIX_REPLAY_VERSION = "v2"
MIN_CONTEXT_TOKENS = 34_000
MIN_FULL_PROMPT_TOKENS = 28_000
TARGET_PREFIX_CHARS = 86_000
PARITY_TOKENS = 8
MAX_REUSE_RATIO = 1.0001
_SAMPLE_MAX_CHARS = 160

_COMPONENTS = (
    "kv-allocator", "radix-cache", "router-dispatch", "spec-verifier",
    "roce-ring", "paged-attn", "moe-scatter", "stream-mux",
    "health-probe", "token-meter", "graph-capture", "weight-loader",
)
_REGIONS = ("us-central", "us-west", "eu-north", "ap-east", "lab-rack-a", "lab-rack-b")
_POLICIES = ("strict-parity", "low-latency", "high-throughput", "bounded-memory", "zero-drop", "deterministic")


def build_prefix(salt, target_chars=TARGET_PREFIX_CHARS):
    """Generate a deterministic, non-repetitive ~32K-token technical specification prefix."""
    lines = [
        f"# ReceiptBench 32K Prefix-Cache Replay Corpus ({PREFIX_REPLAY_VERSION})",
        f"session_salt={salt}",
        "header_revision=rb-prefix-v1-2026",
        "purpose=Measure cold 32K prefill and warm prefix-cache replay latency over chat completions.",
        "",
    ]
    total = sum(len(x) + 1 for x in lines)
    idx = 0
    while total < target_chars:
        comp = _COMPONENTS[idx % len(_COMPONENTS)]
        reg = _REGIONS[(idx * 3 + 1) % len(_REGIONS)]
        pol = _POLICIES[(idx * 5 + 2) % len(_POLICIES)]
        digest = hashlib.sha256(f"{PREFIX_REPLAY_VERSION}:{idx}:{comp}:{reg}".encode("ascii")).hexdigest()[:12]
        line = (
            f"MOD-{idx:04d} | service={comp}-{idx % 17:02d} | region={reg} | policy={pol} | "
            f"port={9000 + (idx % 900)} | p50_budget_ms={15 + (idx * 7) % 180} | "
            f"max_batch={4 + (idx % 29)} | checksum={digest} | "
            f"note=Shard {idx % 8} verifies block alignment and ring credit watermark {(idx * 13) % 97}."
        )
        lines.append(line)
        total += len(line) + 1
        idx += 1
    return "\n".join(lines)


class _StreamFailure(Exception):
    """A local diagnostic that contains no server-provided text."""


def _extract_cached_tokens(usage):
    details = usage.get("prompt_tokens_details")
    if isinstance(details, dict):
        ct = details.get("cached_tokens")
        if type(ct) is int and 0 <= ct <= 10_000_000:
            return ct
    return None


def _stream_once_detailed(
    url,
    model,
    messages,
    api_key=None,
    timeout=180,
    include_usage=True,
    include_logprobs=False,
    measure_timing=True,
):
    """Send one streaming chat completion and collect timing, usage, text, and optional logprobs."""
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": 12,
        "temperature": 0,
        "seed": 42,
        "stream": True,
    }
    if include_usage:
        payload["stream_options"] = {"include_usage": True}
    if include_logprobs:
        payload["logprobs"] = True
        payload["top_logprobs"] = 1
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")

    t0 = time.monotonic() if measure_timing else 0.0
    ttft_ms = None
    prompt_tokens = None
    cached_tokens = None
    text_parts = []
    reasoning_parts = []
    lp_tokens = []
    lp_ids = []
    saw_token = False

    with urllib.request.urlopen(req, timeout=timeout) as resp:
        for raw_line in resp:
            line = raw_line.decode("utf-8", errors="replace").strip()
            if not line or not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            if data_str == "[DONE]":
                break
            try:
                chunk = json.loads(data_str)
            except ValueError:
                continue
            if not isinstance(chunk, dict):
                continue
            if chunk.get("error") is not None:
                raise _StreamFailure("server reported an error during the stream")
            now_ms = (time.monotonic() - t0) * 1000.0 if measure_timing else 0.0
            usage = chunk.get("usage")
            if isinstance(usage, dict):
                pt = usage.get("prompt_tokens")
                if type(pt) is int and 0 < pt <= 1_000_000:
                    prompt_tokens = pt
                ct = _extract_cached_tokens(usage)
                if ct is not None:
                    cached_tokens = ct
            choices = chunk.get("choices")
            if isinstance(choices, list) and choices and isinstance(choices[0], dict):
                c0 = choices[0]
                delta = c0.get("delta")
                if isinstance(delta, dict):
                    content = delta.get("content")
                    reasoning = delta.get("reasoning_content")
                    if not (isinstance(reasoning, str) and reasoning):
                        reasoning = delta.get("reasoning")
                    if isinstance(content, str) and content:
                        text_parts.append(content)
                        saw_token = True
                    if isinstance(reasoning, str) and reasoning:
                        reasoning_parts.append(reasoning)
                        saw_token = True
                    if saw_token and ttft_ms is None:
                        ttft_ms = now_ms if measure_timing else 0.1
                lp = c0.get("logprobs")
                if isinstance(lp, dict) and isinstance(lp.get("content"), list):
                    for entry in lp["content"]:
                        if isinstance(entry, dict):
                            tok = entry.get("token")
                            if isinstance(tok, str):
                                lp_tokens.append(tok)
                            tid = entry.get("token_id") if "token_id" in entry else entry.get("id")
                            if type(tid) is int:
                                lp_ids.append(tid)

    if not saw_token or ttft_ms is None:
        raise _StreamFailure("stream ended without a text or reasoning token")
    output_text = "".join(text_parts) if text_parts else "".join(reasoning_parts)
    return {
        "ttft_ms": max(0.1, ttft_ms),
        "prompt_tokens": prompt_tokens,
        "cached_tokens": cached_tokens,
        "text": output_text,
        "lp_tokens": lp_tokens,
        "lp_ids": lp_ids,
    }


def _stream_once(url, model, messages, api_key=None, timeout=180, include_usage=True):
    """Send one streaming chat completion and return (ttft_ms, prompt_tokens_or_none)."""
    info = _stream_once_detailed(
        url, model, messages, api_key=api_key, timeout=timeout,
        include_usage=include_usage, include_logprobs=False, measure_timing=True,
    )
    return info["ttft_ms"], info["prompt_tokens"]


def _stream_with_fallback(url, model, messages, api_key=None, timeout=180, want_logprobs=False, measure_timing=True):
    attempts = []
    if want_logprobs:
        attempts.append((True, True))
    attempts.append((True, False))
    attempts.append((False, False))
    last_err = None
    for idx, (inc_usage, inc_lp) in enumerate(attempts):
        try:
            return _stream_once_detailed(
                url, model, messages, api_key=api_key, timeout=timeout,
                include_usage=inc_usage, include_logprobs=inc_lp, measure_timing=measure_timing,
            )
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (400, 422) and idx + 1 < len(attempts):
                continue
            raise
    raise last_err


def _clean_sample(parts):
    text = scrub_text(" ".join(str(p) for p in parts), hostname="")
    text = re.sub(r"[\x00-\x1f\x7f-\x9f]+", " ", text).strip()
    return text[:_SAMPLE_MAX_CHARS]


def _compare_greedy_prefix(cold_info, warm_info, limit=PARITY_TOKENS):
    """Compare the first `limit` generated tokens between cold and warm greedy outputs."""
    c_ids = cold_info.get("lp_ids") or []
    w_ids = warm_info.get("lp_ids") or []
    if c_ids and w_ids and len(c_ids) == len(cold_info.get("lp_tokens") or []) and len(w_ids) == len(warm_info.get("lp_tokens") or []):
        c_slice = c_ids[:limit]
        w_slice = w_ids[:limit]
        c_toks = (cold_info.get("lp_tokens") or [])[:limit]
        w_toks = (warm_info.get("lp_tokens") or [])[:limit]
        return {
            "greedy_parity_match": bool(c_slice and c_slice == w_slice),
            "parity_method": "token_ids",
            "compared_tokens": min(limit, max(len(c_slice), len(w_slice))),
            "cold_sample": _clean_sample(c_toks or c_slice),
            "warm_sample": _clean_sample(w_toks or w_slice),
        }
    c_toks = cold_info.get("lp_tokens") or []
    w_toks = warm_info.get("lp_tokens") or []
    if c_toks and w_toks:
        c_slice = c_toks[:limit]
        w_slice = w_toks[:limit]
        return {
            "greedy_parity_match": bool(c_slice and c_slice == w_slice),
            "parity_method": "logprobs_tokens",
            "compared_tokens": min(limit, max(len(c_slice), len(w_slice))),
            "cold_sample": _clean_sample(c_slice),
            "warm_sample": _clean_sample(w_slice),
        }
    c_words = re.findall(r"\S+", (cold_info.get("text") or "").strip())[:limit]
    w_words = re.findall(r"\S+", (warm_info.get("text") or "").strip())[:limit]
    return {
        "greedy_parity_match": bool(c_words and c_words == w_words),
        "parity_method": "text_prefix",
        "compared_tokens": min(limit, max(len(c_words), len(w_words))),
        "cold_sample": _clean_sample(c_words),
        "warm_sample": _clean_sample(w_words),
    }


def probe_prefix_replay(
    base_url,
    model,
    context_window=None,
    api_key=None,
    timeout=180,
    salt=None,
    target_chars=TARGET_PREFIX_CHARS,
    check_parity=True,
):
    """Run the 32K cold + warm prefix-cache replay TTFT and greedy parity probe.

    Skips cleanly when context_window < MIN_CONTEXT_TOKENS, and never raises on server errors
    so smaller-context or strict endpoints still complete Certified runs smoothly.
    """
    if isinstance(context_window, int) and context_window > 0 and context_window < MIN_CONTEXT_TOKENS:
        reason = f"context_window ({context_window}) < {MIN_CONTEXT_TOKENS}"
        return {
            "available": False,
            "skipped": True,
            "status": "skipped",
            "version": PREFIX_REPLAY_VERSION,
            "reason": reason,
            "skipped_reason": reason,
        }
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {
            "available": False,
            "status": "error",
            "version": PREFIX_REPLAY_VERSION,
            "reason": "missing base_url or model",
        }

    url = base + "/chat/completions"
    run_salt = salt or secrets.token_hex(6)
    prefix = build_prefix(run_salt, target_chars=target_chars)
    prefix_sha = sha256_bytes(prefix.encode("utf-8"))

    cold_messages = [
        {"role": "system", "content": prefix},
        {"role": "user", "content": "Question 1: Reply with OK and the final MOD id."},
    ]
    warm_messages = [
        {"role": "system", "content": prefix},
        {"role": "user", "content": "Question 2: Reply with READY and the header_revision value."},
    ]

    try:
        cold_info = _stream_with_fallback(
            url, model, cold_messages, api_key=api_key, timeout=timeout,
            want_logprobs=check_parity, measure_timing=True,
        )
        warm_info = _stream_with_fallback(
            url, model, warm_messages, api_key=api_key, timeout=timeout,
            want_logprobs=False, measure_timing=True,
        )
    except _StreamFailure as e:
        return {"available": False, "status": "error", "version": PREFIX_REPLAY_VERSION, "prefix_sha256": prefix_sha, "reason": str(e)}
    except urllib.error.HTTPError as e:
        return {
            "available": False,
            "status": "error",
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": f"server returned HTTP {e.code} on 32K prefix probe",
        }
    except Exception as e:
        return {
            "available": False,
            "status": "error",
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": f"32K prefix probe failed ({type(e).__name__})",
        }

    cold_ms = cold_info["ttft_ms"]
    warm_ms = warm_info["ttft_ms"]
    pt_cold = cold_info["prompt_tokens"]
    pt_warm = warm_info["prompt_tokens"]

    prompt_tokens = pt_cold or pt_warm
    if prompt_tokens and prompt_tokens >= 1000:
        pt_source = "usage"
    else:
        prompt_tokens = max(1, int(len(prefix) / 2.7))
        pt_source = "estimated"

    cold_ttft_ms = round(cold_ms, 1)
    replay_ttft_ms = round(warm_ms, 1)
    prefill_toks = round(prompt_tokens / (cold_ms / 1000.0), 1)
    speedup_x = round(cold_ms / max(warm_ms, 0.1), 2)
    warm_ttft_s = round(replay_ttft_ms / 1000.0, 4)

    if not all(math.isfinite(x) and x > 0 for x in (cold_ttft_ms, replay_ttft_ms, prefill_toks, speedup_x, warm_ttft_s)):
        return {
            "available": False,
            "status": "error",
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": "non-finite timing measurement",
        }

    # Cache reuse is read strictly from usage.prompt_tokens_details.cached_tokens on Pass 2; never fabricated.
    cached_reused = warm_info["cached_tokens"]
    reuse_ratio = None
    reuse_reason = None
    reuse_denom = pt_warm or prompt_tokens
    if cached_reused is not None and reuse_denom > 0:
        raw_ratio = cached_reused / reuse_denom
        if 0.0 <= raw_ratio <= MAX_REUSE_RATIO:
            reuse_ratio = round(raw_ratio, 6)
        else:
            reuse_reason = "cached_tokens exceeded prompt_tokens"
    else:
        reuse_reason = "server did not report usage.prompt_tokens_details.cached_tokens"

    parity = {
        "greedy_parity_match": None,
        "parity_method": None,
        "compared_tokens": 0,
        "cold_sample": None,
        "warm_sample": None,
    }
    parity_reason = None
    if check_parity:
        try:
            parity_info = _stream_with_fallback(
                url, model, cold_messages, api_key=api_key, timeout=timeout,
                want_logprobs=True, measure_timing=False,
            )
            parity = _compare_greedy_prefix(cold_info, parity_info, limit=PARITY_TOKENS)
        except Exception as e:
            parity_reason = f"parity pass unavailable ({type(e).__name__})"

    out = {
        "available": True,
        "status": "measured",
        "version": PREFIX_REPLAY_VERSION,
        "prefix_sha256": prefix_sha,
        "prompt_tokens": int(prompt_tokens),
        "warm_prompt_tokens": int(pt_warm) if pt_warm is not None else None,
        "prompt_tokens_source": pt_source,
        "prompt_tokens_min_ok": bool(pt_source == "usage" and prompt_tokens >= MIN_FULL_PROMPT_TOKENS),
        "cold_ttft_ms": cold_ttft_ms,
        "replay_ttft_ms": replay_ttft_ms,
        "prefill_32k_toks": prefill_toks,
        "replay_speedup_x": speedup_x,
        "cold_tok_s": prefill_toks,
        "warm_ttft_s": warm_ttft_s,
        "cached_tokens_reused": cached_reused,
        "reuse_ratio": reuse_ratio,
        **parity,
    }
    if reuse_reason:
        out["reuse_reason"] = reuse_reason
    if parity_reason:
        out["parity_reason"] = parity_reason
    return out
