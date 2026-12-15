"""32K Prefix-Cache Replay TTFT probe over standard /v1/chat/completions.

Measures two real-world agentic long-context properties in ~10-20 seconds:
  1. Cold ~32K prefill throughput (prefill_32k_toks) and cold TTFT (cold_32k_ttft_ms)
  2. Warm prefix-cache replay TTFT (replay_32k_ttft_ms) and speedup multiple (replay_32k_speedup_x)

Uses a per-run salt at byte 0 of the shared prefix so Pass 1 is guaranteed cold even across
back-to-back runs, while Pass 2 sends the byte-identical ~32K prefix with a different short
follow-up question. Works on every OpenAI-compatible streaming /v1/chat/completions server.
"""
import hashlib
import json
import math
import secrets
import time
import urllib.error
import urllib.request

from .capture import normalize_openai_base_url
from .util import sha256_bytes

PREFIX_REPLAY_VERSION = "v1"
MIN_CONTEXT_TOKENS = 34_000
TARGET_PREFIX_CHARS = 86_000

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


def _stream_once(url, model, messages, api_key=None, timeout=180, include_usage=True):
    """Send one streaming chat completion and return (ttft_ms, prompt_tokens_or_none)."""
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": 12,
        "temperature": 0,
        "stream": True,
    }
    if include_usage:
        payload["stream_options"] = {"include_usage": True}
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")

    t0 = time.monotonic()
    ttft_ms = None
    prompt_tokens = None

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
            now_ms = (time.monotonic() - t0) * 1000.0
            usage = chunk.get("usage")
            if isinstance(usage, dict):
                pt = usage.get("prompt_tokens")
                if type(pt) is int and 0 < pt <= 1_000_000:
                    prompt_tokens = pt
            choices = chunk.get("choices")
            if isinstance(choices, list) and choices and isinstance(choices[0], dict):
                delta = choices[0].get("delta")
                if isinstance(delta, dict) and ttft_ms is None:
                    if any(isinstance(delta.get(k), str) and delta[k] for k in ("content", "reasoning_content", "reasoning")):
                        ttft_ms = now_ms

    if ttft_ms is None:
        raise _StreamFailure("stream ended without a text or reasoning token")
    return max(0.1, ttft_ms), prompt_tokens


class _StreamFailure(Exception):
    """A local diagnostic that contains no server-provided text."""


def _stream_with_fallback(url, model, messages, api_key=None, timeout=180):
    try:
        return _stream_once(url, model, messages, api_key=api_key, timeout=timeout, include_usage=True)
    except urllib.error.HTTPError as e:
        if e.code == 400:
            return _stream_once(url, model, messages, api_key=api_key, timeout=timeout, include_usage=False)
        raise


def probe_prefix_replay(base_url, model, context_window=None, api_key=None, timeout=180, salt=None, target_chars=TARGET_PREFIX_CHARS):
    """Run the 32K cold + warm prefix-cache replay TTFT probe.

    Skips cleanly when context_window < MIN_CONTEXT_TOKENS, and never raises on server errors
    so smaller-context or strict endpoints still complete Certified runs smoothly.
    """
    if isinstance(context_window, int) and context_window > 0 and context_window < MIN_CONTEXT_TOKENS:
        return {
            "available": False,
            "skipped": True,
            "version": PREFIX_REPLAY_VERSION,
            "reason": f"context_window ({context_window}) < {MIN_CONTEXT_TOKENS}",
        }
    base = normalize_openai_base_url(base_url)
    if not base or not model:
        return {
            "available": False,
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
        cold_ms, pt_cold = _stream_with_fallback(url, model, cold_messages, api_key=api_key, timeout=timeout)
        warm_ms, pt_warm = _stream_with_fallback(url, model, warm_messages, api_key=api_key, timeout=timeout)
    except _StreamFailure as e:
        return {"available": False, "version": PREFIX_REPLAY_VERSION, "prefix_sha256": prefix_sha, "reason": str(e)}
    except urllib.error.HTTPError as e:
        return {
            "available": False,
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": f"server returned HTTP {e.code} on 32K prefix probe",
        }
    except Exception as e:
        return {
            "available": False,
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": f"32K prefix probe failed ({type(e).__name__})",
        }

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

    if not all(math.isfinite(x) and x > 0 for x in (cold_ttft_ms, replay_ttft_ms, prefill_toks, speedup_x)):
        return {
            "available": False,
            "version": PREFIX_REPLAY_VERSION,
            "prefix_sha256": prefix_sha,
            "reason": "non-finite timing measurement",
        }

    return {
        "available": True,
        "version": PREFIX_REPLAY_VERSION,
        "prefix_sha256": prefix_sha,
        "prompt_tokens": int(prompt_tokens),
        "prompt_tokens_source": pt_source,
        "cold_ttft_ms": cold_ttft_ms,
        "replay_ttft_ms": replay_ttft_ms,
        "prefill_32k_toks": prefill_toks,
        "replay_speedup_x": speedup_x,
    }
