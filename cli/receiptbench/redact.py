"""Scrub host-identifying data before anything goes into a bundle.

Bundles are public. They must not carry hostnames, MAC addresses, interface GUIDs, IP addresses,
URL credentials, private network names (Tailscale, ngrok), home or data directory paths, or secrets
passed on an engine command line.

launch_args uses an allowlist: a flag is kept only if it is a known engine setting, and its value is
kept only if it looks like a plain setting (a number, a dtype, a short word). Everything else becomes
<redacted>, and unknown flags are reported so the user can ask for them to be added.
"""
import ipaddress
import os
import platform
import re

R = "<redacted>"
BT = chr(96)
MAC = re.compile(r"\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b")
UUID = re.compile(r"\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\b")
GUID = re.compile(r"\b(?:[0-9A-Fa-f]{4}:){3}[0-9A-Fa-f]{4}\b")
HEXID = re.compile(r"\b0x[0-9A-Fa-f]{12,}\b")
IPV4 = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])")
IPV6_CANDIDATE = re.compile(r"(?<![\w:])\[?(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}\]?(?![\w:])")
URL_USERINFO = re.compile(r"\b([a-z][a-z0-9+.-]*://)[^/\s@]+@", re.I)
PRIVATE_HOST = re.compile(
    r"\b(?:[A-Za-z0-9-]+\.)+(?:ts\.net|ngrok\.io|ngrok-free\.app|ngrok-free\.dev|ngrok\.app|ngrok\.dev|ngrok\.pizza|trycloudflare\.com|loca\.lt|localtunnel\.me|localhost|local|lan|internal|intranet|home|corp|arpa)(?:\.[A-Za-z0-9-]+)*\b\.?",
    re.I,
)
AUTH_HEADER = re.compile(r"\b(authorization\s*[:=]\s*)(?:bearer|basic|token)?\s*[^\s\"',}]+", re.I)
BEARER = re.compile(r"\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}", re.I)
JSON_SECRET = re.compile(
    r"([\"']?[\w.-]*(?:api[-_]?key|token|secret|passw(?:or)?d|passwd|pwd|pass|auth|credential)[\w.-]*[\"']?\s*[:=]\s*)(\"[^\"]*\"|'[^']*'|[^\s,}&]+)",
    re.I,
)
ABS_PATH = re.compile(r"(?<![\w/.:-])/(?!/)[^\s\"',;)\]}" + BT + r"]+")
WIN_PATH = re.compile(r"\b[A-Za-z]:\\[^\s\"',;)\]}" + BT + r"]+")
HOME_USER = re.compile(r'(?:/home/|/Users/|[A-Za-z]:\\Users\\)[^/\\s]+')
HOME_TILDE = re.compile(r"(?<!\w)~/[^\s\"',;)\]}" + BT + r"]*")
SECRET_NAME = re.compile(r"(api[-_]?key|token|secret|passw(or)?d|passwd|pwd|pass(?![a-z])|auth|credential|bearer)", re.I)
PREFIXED = re.compile(r"^(hf_|sk-|sk_|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|AKIA|AIza|glpat-)[A-Za-z0-9_\-]{8,}$")
LONG = re.compile(r"^[A-Za-z0-9_\-]{32,}$")

ALLOWED_FLAGS = {
    "--tensor-parallel-size", "-tp", "--pipeline-parallel-size", "-pp", "--data-parallel-size", "-dp",
    "--dtype", "--quantization", "-q", "--kv-cache-dtype", "--max-model-len", "--max-seq-len",
    "--max-num-seqs", "--max-num-batched-tokens", "--max-running-requests", "--gpu-memory-utilization",
    "--mem-fraction-static", "--enforce-eager", "--enable-prefix-caching", "--disable-log-requests",
    "--enable-chunked-prefill", "--disable-custom-all-reduce", "--trust-remote-code", "--seed",
    "--port", "--attention-backend", "--speculative-num-steps", "--num-speculative-tokens",
    "--speculative-eagle-topk", "--context-length", "--chunked-prefill-size", "--tp", "--pp",
    "--n-gpu-layers", "-ngl", "--ctx-size", "-c", "--batch-size", "-b", "--ubatch-size", "-ub",
    "--parallel", "-np", "--flash-attn", "-fa", "--threads", "-t", "--cache-type-k", "--cache-type-v", "-ctk", "-ctv",
    "--swap-space", "--block-size", "--scheduling-policy", "--enable-expert-parallel",
}
ENV_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_.-]{0,63}$")
FLAG_NAME = re.compile(r"^-{1,2}[A-Za-z][A-Za-z0-9_-]{0,63}$")
SAFE_VALUE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.+-]{0,31}$")
SAFE_ENV_VALUE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.,:+-]{0,63}$")
SECRET_ENV_NAME = re.compile(
    r"(api[-_]?key|(?<!^)token|token(?!izers_parallelism\Z)|secret|passw(?:or)?d|passwd|pwd|pass(?![a-z])|auth|credential|bearer|cookie|session|private[-_]?key|access[-_]?key)",
    re.I,
)

# Strict allowlist of non-secret runtime/serving environment variables for disclosure.json.
# Keys outside this set and any key matching SECRET_ENV_NAME are always dropped.
ALLOWED_ENV_VARS = frozenset({
    "CUDA_VISIBLE_DEVICES", "HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES",
    "CUDA_DEVICE_ORDER", "CUDA_DEVICE_MAX_CONNECTIONS",
    "NCCL_DEBUG", "NCCL_IB_DISABLE", "NCCL_P2P_DISABLE", "NCCL_SHM_DISABLE",
    "NCCL_ASYNC_ERROR_HANDLING", "NCCL_NET_GDR_LEVEL", "NCCL_ALGO", "NCCL_PROTO",
    "NCCL_CROSS_NIC", "NCCL_MIN_NCHANNELS", "NCCL_MAX_NCHANNELS", "NCCL_BUFFSIZE",
    "TORCH_CUDA_ARCH_LIST", "PYTORCH_CUDA_ALLOC_CONF", "OMP_NUM_THREADS", "MKL_NUM_THREADS",
    "VLLM_ATTENTION_BACKEND", "VLLM_USE_V1", "VLLM_USE_TRITON_FLASH_ATTN",
    "VLLM_USE_FLASHINFER_SAMPLER", "VLLM_FLASHINFER_WORKSPACE_BUFFER_SIZE",
    "VLLM_ENABLE_V1_MULTIPROCESSING", "VLLM_WORKER_MULTIPROC_METHOD",
    "VLLM_ALLREDUCE_USE_SYMM_MEM", "VLLM_ALLOW_LONG_MAX_MODEL_LEN",
    "VLLM_MARLIN_USE_ATOMIC_ADD", "VLLM_FUSED_MOE_CHUNK_SIZE",
    "VLLM_USE_DEEP_GEMM", "VLLM_DISABLE_COMPILE_CACHE", "VLLM_ENGINE_ITERATION_TIMEOUT_S",
    "SGLANG_ATTENTION_BACKEND", "SGLANG_ENABLE_TORCH_COMPILE", "SGLANG_DISABLE_CUDNN_CHECK",
    "SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN", "SGLANG_MOE_PADDING", "SGLANG_USE_MODELSCOPE",
    "GGML_CUDA_ENABLE_UNIFIED_MEMORY", "GGML_CUDA_FORCE_MMQ", "GGML_CUDA_FORCE_CUBLAS",
    "GGML_CUDA_NO_VMM", "GGML_CUDA_NO_PEER_COPY", "GGML_CUDA_GRAPH_OPT",
    "GGML_VULKAN_DEVICE", "GGML_METAL_TENSOR_DISABLE_F16",
    "OLLAMA_FLASH_ATTENTION", "OLLAMA_KV_CACHE_TYPE", "OLLAMA_NUM_PARALLEL",
    "OLLAMA_MAX_LOADED_MODELS", "OLLAMA_CONTEXT_LENGTH", "OLLAMA_KEEP_ALIVE",
    "FLASHINFER_DISABLE_VERSION_CHECK", "TOKENIZERS_PARALLELISM", "EXLLAMA_NO_FLASH_ATTN",
})


def _hosts(hostname=None):
    h = platform.node() if hostname is None else hostname
    out = [x for x in {h, h.split(".")[0]} if x and len(x) >= 3]
    return sorted(out, key=len, reverse=True)


def _ipv6(m):
    s = m.group(0).strip("[]")
    try:
        ipaddress.IPv6Address(s)
    except ValueError:
        return m.group(0)
    return R


def _path(m):
    if m.start() > 0 and m.string[m.start() - 1] == "~":
        return m.group(0)  # already ~/...
    return R


def scrub_text(s, hostname=None):
    if not s:
        return s
    s = str(s)
    s = AUTH_HEADER.sub(lambda m: m.group(1) + R, s)
    s = BEARER.sub(lambda m: m.group(1) + " " + R, s)
    s = URL_USERINFO.sub(lambda m: m.group(1) + R + "@", s)
    s = JSON_SECRET.sub(lambda m: m.group(1) + (m.group(2)[0] + R + m.group(2)[0] if m.group(2)[:1] in "\"'" else R), s)
    s = MAC.sub(R, s)
    s = UUID.sub(R, s)
    s = GUID.sub(R, s)
    s = HEXID.sub(R, s)
    s = IPV6_CANDIDATE.sub(_ipv6, s)
    s = IPV4.sub(R, s)
    s = HOME_USER.sub("~", s)
    s = PRIVATE_HOST.sub(R, s)
    s = WIN_PATH.sub(R, s)
    s = ABS_PATH.sub(_path, s)
    for h in _hosts(hostname):
        s = re.sub(r"\b" + re.escape(h) + r"\b", R, s)
    return s


def looks_secret(v):
    if PREFIXED.match(v):
        return True
    if LONG.match(v) and not re.fullmatch(r"[0-9a-f]+", v) and v.count("-") <= 1:
        kinds = sum(bool(re.search(p, v)) for p in (r"[a-z]", r"[A-Z]", r"\d"))
        return kinds >= 2
    return False


def _safe_value(v, hostname=None):
    if not SAFE_VALUE.match(v) or looks_secret(v):
        return R
    return v if scrub_text(v, hostname) == v else R


def redact_args(args, hostname=None):
    """Allowlist engine command-line arguments. Returns the redacted list."""
    return redact_args_report(args, hostname)[0]


def redact_args_report(args, hostname=None):
    """Returns (redacted_args, unknown_flags). Unknown flags and their values are redacted."""
    out, unknown = [], []
    args = [str(a) for a in (args or [])]
    i = 0
    while i < len(args):
        a = args[i]
        if a.startswith("-") and not re.match(r"^-\d", a):
            flag, eq, value = a.partition("=")
            allowed = flag in ALLOWED_FLAGS
            if not allowed and flag not in unknown:
                unknown.append(flag if not SECRET_NAME.search(flag) else R)
            if eq:
                out.append(flag + "=" + (_safe_value(value, hostname) if allowed and not SECRET_NAME.search(flag) else R))
                i += 1
                continue
            takes_value = i + 1 < len(args) and not (args[i + 1].startswith("-") and not re.match(r"^-\d", args[i + 1]))
            out.append(flag if FLAG_NAME.match(flag) else R)
            if takes_value:
                out.append(_safe_value(args[i + 1], hostname) if allowed else R)
                i += 2
                continue
            i += 1
            continue
        if "=" in a and not a.startswith("{"):
            name = a.split("=", 1)[0]
            out.append((name if ENV_NAME.match(name) else R) + "=" + R)
        else:
            out.append(R)
        i += 1
    return out, unknown


def kernel_line(line, hostname=None):
    """journalctl short-iso lines are 'TIME HOST kernel: ...'. Drop the host field, then scrub."""
    m = re.match(r"^(\S+)\s+\S+\s+(kernel(\[\d+\])?:.*)$", line)
    if m:
        line = m.group(1) + " " + m.group(2)
    return scrub_text(line, hostname)


def process_name(name):
    name = (name or "").strip().replace("\\", "/")
    return os.path.basename(name) or name


def redact_env_vars(pairs, hostname=None):
    """Filter env vars to ALLOWED_ENV_VARS, dropping secrets and scrubbing values.

    Accepts a dict or iterable of (key, value) pairs. Returns (clean_dict, dropped_count).
    """
    items = pairs.items() if isinstance(pairs, dict) else list(pairs or ())
    clean = {}
    dropped = 0
    for raw_k, raw_v in items:
        if not isinstance(raw_k, str):
            dropped += 1
            continue
        k = raw_k.strip()
        if not k or k not in ALLOWED_ENV_VARS or SECRET_ENV_NAME.search(k):
            dropped += 1
            continue
        if raw_v is None:
            dropped += 1
            continue
        v = str(raw_v).strip()
        if (
            not v
            or len(v) > 64
            or any(ch in v for ch in ("/", "\\", "@", "~", "\r", "\n", "\x00"))
            or not SAFE_ENV_VALUE.fullmatch(v)
            or looks_secret(v)
            or scrub_text(v, hostname=hostname) != v
        ):
            clean[k] = R
            continue
        clean[k] = v
    return clean, dropped


def image_digest(container_info):
    """Keep only content digests (sha256:...) from container provenance; drop names, tags and registry hosts."""
    if not isinstance(container_info, dict) or not container_info.get("available"):
        return container_info
    digests = []
    for ref in list(container_info.get("repo_digests") or []) + [container_info.get("image_id")]:
        if isinstance(ref, str):
            m = re.search(r"sha256:[0-9a-f]{64}", ref)
            if m and m.group(0) not in digests:
                digests.append(m.group(0))
    return {"available": True, "digests": digests}
