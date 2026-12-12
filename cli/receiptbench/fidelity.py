"""Fidelity tier classification and optional teacher-forced NLL probe.

Classifies a run into one of three transparent precision tiers:
  - lossless:   unmodified 16/32-bit weights (BF16/FP16/FP32) with full-precision KV cache
  - calibrated: official/standard 4-8 bit calibrated checkpoints (FP8, NVFP4, Q4-Q8, EXL3 >=4bpw)
  - lossy:      aggressive compression (<4 bpw such as 2-3 bpw EXL3/EAQ/IQ2/IQ3) or lossy 4-bit KV

Also runs a fast, optional, non-blocking teacher-forced NLL probe over a frozen v1 corpus
using /v1/completions (echo=true, logprobs=1). Engines that do not expose prompt logprobs
record status="unverified" and remain 100% eligible for Certified ranking.
"""
import json
import math
import re
import urllib.error
import urllib.request

from .capture import normalize_openai_base_url
from .util import sha256_bytes

FIDELITY_TIERS = ("lossless", "calibrated", "lossy")
CORPUS_VERSION = "v1"

# Frozen deterministic multi-domain probe corpus (code + technical prose + structured config).
# Never edit existing passages under v1; bump CORPUS_VERSION if passages ever change.
CORPUS_PASSAGES = (
    (
        "def merge_intervals(intervals: list[tuple[int, int]]) -> list[tuple[int, int]]:\n"
        "    if not intervals:\n"
        "        return []\n"
        "    ordered = sorted(intervals, key=lambda pair: (pair[0], pair[1]))\n"
        "    merged = [ordered[0]]\n"
        "    for start, end in ordered[1:]:\n"
        "        prev_start, prev_end = merged[-1]\n"
        "        if start <= prev_end:\n"
        "            merged[-1] = (prev_start, max(prev_end, end))\n"
        "        else:\n"
        "            merged.append((start, end))\n"
        "    return merged\n"
    ),
    (
        "Paged key-value caches divide attention state into fixed-size blocks so concurrent "
        "requests share identical system prefixes without copying memory. When a second turn "
        "reuses a long prompt prefix, the scheduler skips redundant prefill matrix multiplies "
        "and transitions directly into the decode phase, reducing time to first token from "
        "seconds to milliseconds while preserving bit-exact attention outputs."
    ),
    (
        '{"service":"router-api","port":9175,"limits":{"max_context":1048576,'
        '"concurrency":8,"timeout_ms":120000},"health":{"path":"/health","interval_s":30},'
        '"policies":[{"name":"low-latency","prefer_local":true,"fallback":"cloud"}]}'
    ),
)

_BPW_RE = re.compile(r"(\d+(?:\.\d+)?)\s*BPW", re.IGNORECASE)
_LOSSY_RE = re.compile(
    r"(?:^|[^A-Z0-9])("
    r"IQ[123](?:_[A-Z0-9]+)?|"
    r"Q[123](?:_[A-Z0-9]+|K[A-Z0-9]*)?|"
    r"INT[123]|"
    r"[123]-?BIT|"
    r"TERNARY|BITNET|"
    r"EXL[23]-?[123](?:\.[0-8]\d*)?|"
    r"EXLR8-?[123](?:\.[0-8]\d*)?|"
    r"EAQ"
    r")(?:[^A-Z0-9]|$)",
    re.IGNORECASE,
)
_CALIBRATED_RE = re.compile(
    r"(?:^|[^A-Z0-9])("
    r"FP8(?:_[A-Z0-9]+)?|MXFP8|NVFP4|MXFP4|FP4|"
    r"INT8|INT4|W4A4|W4A8|W4A16|W8A8|W8A16|"
    r"Q[4568](?:_[A-Z0-9]+|K[A-Z0-9]*)?|IQ4(?:_[A-Z0-9]+)?|"
    r"AWQ|GPTQ|EXL3|EXL2|EXLR8|[4568]-?BIT"
    r")(?:[^A-Z0-9]|$)",
    re.IGNORECASE,
)
_LOSSLESS_RE = re.compile(
    r"(?:^|[^A-Z0-9])(BF16|FP16|F16|FP32|F32|BFLOAT16|FLOAT16|FLOAT32|LOSSLESS)(?:[^A-Z0-9]|$)",
    re.IGNORECASE,
)
_KV_FLAGS = ("--kv-cache-dtype", "--cache-type-k", "--cache-type-v", "-ctk", "-ctv")


def corpus_sha256():
    raw = json.dumps(list(CORPUS_PASSAGES), separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    return sha256_bytes(raw)


def _kv_cache_tier(launch_args=None, kv_cache_dtype=None):
    """Detect whether declared KV cache quantization downgrades precision."""
    vals = []
    if kv_cache_dtype:
        vals.append(str(kv_cache_dtype))
    args = list(launch_args or [])
    for idx, tok in enumerate(args):
        if not isinstance(tok, str):
            continue
        flag, eq, val = tok.partition("=")
        if flag in _KV_FLAGS:
            v = val if eq else (args[idx + 1] if idx + 1 < len(args) and isinstance(args[idx + 1], str) else "")
            if v:
                vals.append(v)
    tier = "lossless"
    for v in vals:
        up = v.strip().upper()
        if any(k in up for k in ("Q4", "INT4", "IQ4", "NVFP4", "FP4", "Q2", "Q3", "TQ")):
            return "lossy"
        if any(k in up for k in ("FP8", "Q8", "INT8", "E4M3", "E5M2")):
            tier = "calibrated"
    return tier


def infer_fidelity_tier(quant, launch_args=None, kv_cache_dtype=None):
    """Conservatively infer lossless / calibrated / lossy from quant string and KV cache flags."""
    kv = _kv_cache_tier(launch_args=launch_args, kv_cache_dtype=kv_cache_dtype)
    if kv == "lossy":
        return "lossy"
    q = (quant or "").strip().upper()
    if not q:
        return "calibrated"

    bpw_m = _BPW_RE.search(q)
    if bpw_m:
        try:
            bpw = float(bpw_m.group(1))
            if bpw < 3.9:
                return "lossy"
            if bpw >= 15.0:
                return "lossless" if kv == "lossless" else kv
            return "calibrated"
        except ValueError:
            pass

    if _LOSSY_RE.search(q):
        return "lossy"
    if _CALIBRATED_RE.search(q):
        return "calibrated"
    if _LOSSLESS_RE.search(q):
        return "lossless" if kv == "lossless" else kv
    return "calibrated"


def _post_json(url, payload, api_key=None, timeout=45):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read(2 * 1024 * 1024).decode("utf-8"))


def _extract_prompt_logprobs(data, drop_tail=0):
    choices = data.get("choices") if isinstance(data, dict) else None
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return None
    lp_obj = choices[0].get("logprobs")
    if not isinstance(lp_obj, dict):
        return None
    raw = lp_obj.get("token_logprobs")
    if not isinstance(raw, list) or len(raw) < 4:
        return None
    if drop_tail > 0 and len(raw) > drop_tail:
        raw = raw[:-drop_tail]
    # Skip position 0 (BOS/first prompt token is commonly None).
    vals = []
    for x in raw[1:]:
        if isinstance(x, bool) or not isinstance(x, (int, float)):
            continue
        xf = float(x)
        if not math.isfinite(xf) or xf > 0.05 or xf < -50.0:
            return None
        vals.append(min(0.0, xf))
    return vals if len(vals) >= 4 else None


def probe_teacher_forced_nll(base_url, model, api_key=None, timeout=45):
    """Best-effort teacher-forced mean NLL probe over CORPUS_PASSAGES.

    Never raises or blocks a run if the inference server lacks /v1/completions or prompt logprobs.
    """
    base = normalize_openai_base_url(base_url)
    url = base + "/completions"
    csha = corpus_sha256()
    if not base or not model:
        return {
            "available": False,
            "status": "unverified",
            "reason": "missing base_url or model",
            "corpus_version": CORPUS_VERSION,
            "corpus_sha256": csha,
        }

    total_nll = 0.0
    total_tokens = 0
    passage_stats = []
    use_max_tokens_one = False

    for idx, text in enumerate(CORPUS_PASSAGES):
        max_tok = 1 if use_max_tokens_one else 0
        payload = {
            "model": model,
            "prompt": text,
            "max_tokens": max_tok,
            "echo": True,
            "logprobs": 1,
            "temperature": 0,
        }
        data = None
        drop_tail = max_tok
        try:
            data = _post_json(url, payload, api_key=api_key, timeout=timeout)
        except urllib.error.HTTPError as e:
            if e.code == 400 and not use_max_tokens_one:
                # Some OpenAI-compatible servers require max_tokens >= 1 even when echo=True.
                use_max_tokens_one = True
                payload["max_tokens"] = 1
                drop_tail = 1
                try:
                    data = _post_json(url, payload, api_key=api_key, timeout=timeout)
                except Exception as e2:
                    return {
                        "available": False,
                        "status": "unverified",
                        "reason": f"/v1/completions prompt logprobs unavailable ({type(e2).__name__})",
                        "corpus_version": CORPUS_VERSION,
                        "corpus_sha256": csha,
                    }
            else:
                return {
                    "available": False,
                    "status": "unverified",
                    "reason": f"/v1/completions returned HTTP {e.code}",
                    "corpus_version": CORPUS_VERSION,
                    "corpus_sha256": csha,
                }
        except Exception as e:
            return {
                "available": False,
                "status": "unverified",
                "reason": f"/v1/completions unavailable ({type(e).__name__})",
                "corpus_version": CORPUS_VERSION,
                "corpus_sha256": csha,
            }

        lps = _extract_prompt_logprobs(data, drop_tail=drop_tail)
        if not lps:
            return {
                "available": False,
                "status": "unverified",
                "reason": "server did not return prompt token_logprobs",
                "corpus_version": CORPUS_VERSION,
                "corpus_sha256": csha,
            }
        nll = -sum(lps) / len(lps)
        total_nll += -sum(lps)
        total_tokens += len(lps)
        passage_stats.append({"passage": idx + 1, "tokens": len(lps), "mean_nll": round(nll, 6)})

    if total_tokens <= 0:
        return {
            "available": False,
            "status": "unverified",
            "reason": "no prompt tokens scored",
            "corpus_version": CORPUS_VERSION,
            "corpus_sha256": csha,
        }

    mean_nll = round(total_nll / total_tokens, 6)
    if not math.isfinite(mean_nll) or mean_nll < 0 or mean_nll > 50:
        return {
            "available": False,
            "status": "unverified",
            "reason": "non-finite or out-of-range NLL",
            "corpus_version": CORPUS_VERSION,
            "corpus_sha256": csha,
        }

    return {
        "available": True,
        "status": "measured",
        "corpus_version": CORPUS_VERSION,
        "corpus_sha256": csha,
        "mean_nll": mean_nll,
        "tokens_scored": total_tokens,
        "passages": passage_stats,
    }
