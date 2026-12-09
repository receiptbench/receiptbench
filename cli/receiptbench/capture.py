import json
import platform
import re
import sys
import urllib.request
from datetime import datetime, timezone

from .redact import kernel_line, process_name, scrub_text
from .util import sh


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def unavailable(reason):
    return {"available": False, "reason": reason}


def system():
    return {
        "os": platform.system(),
        "kernel": platform.release(),
        "machine": platform.machine(),
        "python": sys.version.split()[0],
        "cpu": (sh(["sysctl", "-n", "machdep.cpu.brand_string"]) or platform.processor() or "").strip(),
    }


def gpus():
    out = sh(["nvidia-smi", "--query-gpu=name,driver_version,power.limit,clocks.max.sm", "--format=csv,noheader,nounits"])
    if out is None:
        return []
    rows = []
    for line in out.strip().splitlines():
        parts = [x.strip() for x in line.split(",")]
        if len(parts) >= 4:
            rows.append({"name": parts[0], "driver": parts[1], "power_limit_w": _num(parts[2]), "max_sm_mhz": _num(parts[3])})
    return rows


def cuda_version():
    m = re.search(r"CUDA Version:\s*([\d.]+)", sh(["nvidia-smi"]) or "")
    return m.group(1) if m else None


def clocks():
    out = sh(["nvidia-smi", "--query-gpu=index,clocks.sm,clocks.mem,clocks.max.sm,temperature.gpu,power.draw", "--format=csv,noheader,nounits"])
    if out is not None:
        keys = ["index", "sm_mhz", "mem_mhz", "max_sm_mhz", "temp_c", "power_w"]
        return {"at": now(), "available": True, "source": "nvidia-smi", "gpus": [dict(zip(keys, [_num(x.strip()) for x in line.split(",")])) for line in out.strip().splitlines()]}
    amd = sh(["rocm-smi", "--showclocks", "--showtemp", "--showpower", "--json"])
    if amd is not None:
        return {"at": now(), "available": True, "source": "rocm-smi", "raw": amd[:4000]}
    return {"at": now(), **unavailable("nvidia-smi/rocm-smi not found")}


def link_state():
    for cmd in (["ibv_devinfo"], ["ip", "-br", "link"]):
        out = sh(cmd)
        if out is not None:
            return {"available": True, "source": " ".join(cmd), "text": scrub_text(out[-8000:]), "redacted": "MAC addresses, GUIDs and the hostname removed"}
    return unavailable("no ibv_devinfo or ip")


def listening_ports():
    out = sh(["ss", "-ltnH"])
    if out is not None:
        return {"available": True, "source": "ss", "ports": sorted({int(m.group(1)) for m in re.finditer(r":(\d+)\s", out)})}
    out = sh(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"])
    if out is not None:
        return {"available": True, "source": "lsof", "ports": sorted({int(m.group(1)) for m in re.finditer(r":(\d+) \(LISTEN\)", out)})}
    out = sh(["netstat", "-ano", "-p", "tcp"])
    if out is not None:
        ports = sorted({
            int(m.group(1))
            for line in out.splitlines()
            if "LISTENING" in line.upper()
            for m in [re.search(r"^\s*TCP\s+\S+:(\d+)\s+", line, re.IGNORECASE)]
            if m
        })
        if ports:
            return {"available": True, "source": "netstat", "ports": ports}
    return unavailable("no ss, lsof, or netstat")


def gpu_processes():
    out = sh(["nvidia-smi", "--query-compute-apps=process_name,used_memory", "--format=csv,noheader,nounits"])
    if out is None:
        return None
    rows = []
    for line in out.strip().splitlines():
        if not line.strip():
            continue
        name, _, mem = line.rpartition(",")
        rows.append({"process": process_name(name), "used_mib": _num(mem.strip())})
    return rows


def idle_proof(server_port):
    return {"at": now(), "server_port": server_port, "listening": listening_ports(), "gpu_processes": gpu_processes()}


def kernel_errors():
    out = sh(["journalctl", "-k", "-p", "err", "-b", "--no-pager", "-q", "-o", "short-iso"], timeout=20)
    if out is not None:
        return {"available": True, "source": "journalctl -k -p err", "lines": [kernel_line(x) for x in out.strip().splitlines()[-200:]]}
    out = sh(["dmesg", "--level=emerg,alert,crit,err"], timeout=20)
    if out is not None:
        return {"available": True, "source": "dmesg", "lines": [scrub_text(x) for x in out.strip().splitlines()[-200:]]}
    return unavailable("kernel log not readable on this system")


def container_digest(name):
    if not name:
        return unavailable("no --container given")
    out = sh(["docker", "inspect", "--format", "{{.Image}} {{json .Config.Image}}", name])
    if out is None:
        return unavailable("docker inspect failed")
    image_id, ref = out.strip().split(" ", 1)
    digests = sh(["docker", "image", "inspect", "--format", "{{json .RepoDigests}}", image_id])
    return {"available": True, "container": name, "image": json.loads(ref), "image_id": image_id, "repo_digests": json.loads(digests) if digests else []}


def _multi_tier(base, count):
    if count >= 4:
        return f"{base}-4x"
    if count >= 2:
        return f"{base}-2x"
    return base


def detect_hardware_class(nodes):
    gpu_list = gpus()
    count = len(gpu_list)
    names = " ".join(g["name"] for g in gpu_list)
    upper = names.upper()
    if "GB10" in upper:
        return f"spark-{max(1, min(nodes, 4))}x"
    if "PRO" in upper and "BLACKWELL" in upper:
        return "rtx-pro-blackwell-2x" if count >= 2 else "rtx-pro-blackwell"
    if "6000 ADA" in upper:
        return "rtx-6000-ada"
    if "A6000" in upper:
        return "rtx-a6000"
    if "H100" in upper:
        return "h100"
    if "L40S" in upper:
        return "l40s"
    for key, base in [("5090", "rtx-5090"), ("4090", "rtx-4090"), ("3090", "rtx-3090")]:
        if key in upper:
            return _multi_tier(base, count)
    if "5080" in upper:
        return "rtx-5080"
    if "4080" in upper:
        return "rtx-4080"

    cpu = system()["cpu"]
    cpu_upper = cpu.upper()
    for key, cls in [
        ("M4 ULTRA", "mac-m4-ultra"),
        ("M4 MAX", "mac-m4-max"),
        ("M4 PRO", "mac-m4-pro"),
        ("M3 ULTRA", "mac-m3-ultra"),
        ("M3 MAX", "mac-m3-max"),
        ("M2 ULTRA", "mac-m2-ultra"),
        ("M1 ULTRA", "mac-m1-ultra"),
    ]:
        if key in cpu_upper:
            return cls
    if "AI MAX+" in cpu_upper or "AI MAX 395" in cpu_upper or "STRIX HALO" in cpu_upper:
        return "amd-strix-halo"

    amd_out = (sh(["rocm-smi", "--showproductname"]) or "").upper()
    if "MI300X" in amd_out:
        return "amd-mi300x"
    if "7900 XTX" in amd_out:
        xtx_count = amd_out.count("7900 XTX")
        return "amd-7900-xtx-2x" if xtx_count >= 2 else "amd-7900-xtx"
    if "8060S" in amd_out or "STRIX" in amd_out:
        return "amd-strix-halo"

    return "custom"


def hf_weight_hashes(repo, revision, timeout=20):
    url = f"https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.load(r)
    except Exception as e:
        return unavailable(f"hf api: {type(e).__name__}")
    files = {s["rfilename"]: s["lfs"]["sha256"] for s in data.get("siblings", []) if s.get("lfs")}
    return {"available": True, "source": "hf-api", "sha": data.get("sha"), "files": files}


def resolve_hf_revision(repo, timeout=20):
    """Resolve the current 40-char HEAD commit SHA for a Hugging Face model repo."""
    url = f"https://huggingface.co/api/models/{repo}"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.load(r)
    except Exception as e:
        raise RuntimeError(f"Could not resolve HEAD revision for {repo} from Hugging Face ({type(e).__name__}: {e}). Pass --revision explicitly.") from e
    sha = str(data.get("sha") or "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise RuntimeError(f"Hugging Face API did not return a 40-character commit SHA for {repo}. Pass --revision explicitly.")
    return sha


COMMON_LOCAL_URLS = (
    "http://127.0.0.1:8000",   # vLLM / llama-server default
    "http://127.0.0.1:8080",   # llama.cpp server
    "http://127.0.0.1:11434",  # Ollama
    "http://127.0.0.1:1234",   # LM Studio
    "http://127.0.0.1:30000",  # SGLang
)


def _infer_engine(item, server_header=""):
    """Infer engine enum from a /v1/models entry and HTTP Server header."""
    parts = [
        str(item.get("owned_by") or ""),
        str(item.get("id") or ""),
        str(server_header or ""),
    ]
    meta = item.get("meta")
    if isinstance(meta, dict):
        ls = meta.get("llamaswap")
        if isinstance(ls, dict):
            parts.append(str(ls.get("upstream") or ""))
        parts.append(str(meta.get("engine") or ""))
    hay = " ".join(parts).lower()
    if any(k in hay for k in ("llama-server", "llama.cpp", "llamacpp", "llama-swap")):
        return "llamacpp"
    if "vllm" in hay:
        return "vllm"
    if "sglang" in hay:
        return "sglang"
    if "ollama" in hay:
        return "ollama"
    if "exllama" in hay or "tabby" in hay:
        return "exllama"
    if "mlx" in hay:
        return "mlx"
    return None


def _infer_context_window(item):
    """Extract positive integer context window from common /v1/models fields."""
    candidates = [
        item.get("context_window"),
        item.get("context_length"),
        item.get("max_model_len"),
    ]
    meta = item.get("meta")
    if isinstance(meta, dict):
        candidates.extend([meta.get("n_ctx"), meta.get("context_length"), meta.get("context_window")])
    for c in candidates:
        if isinstance(c, int) and not isinstance(c, bool) and c > 0:
            return c
    return None


def inspect_openai_endpoint(base_url, timeout=10):
    """Fast preflight check + metadata extraction from an OpenAI-compatible /v1/models endpoint.

    Returns dict: {"url": str, "model_ids": list[str], "engine": str|None, "context_window": int|None}.
    """
    root = base_url.rstrip("/")
    models_url = root + "/models" if root.endswith("/v1") else root + "/v1/models"
    req = urllib.request.Request(models_url, headers={"Accept": "application/json"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status = getattr(r, "status", 200)
            if status >= 400:
                raise RuntimeError(f"Endpoint {models_url} returned HTTP {status}.")
            server_header = r.headers.get("Server", "") if getattr(r, "headers", None) else ""
            raw = r.read(256 * 1024)
    except RuntimeError:
        raise
    except Exception as e:
        raise RuntimeError(f"Preflight failed: could not reach {models_url} ({type(e).__name__}: {e}). Check that your inference server is running and --base-url is correct.") from e

    items = []
    try:
        payload = json.loads(raw.decode("utf-8"))
        if isinstance(payload, dict) and isinstance(payload.get("data"), list):
            items = [x for x in payload["data"] if isinstance(x, dict) and x.get("id")]
    except (ValueError, UnicodeDecodeError):
        pass

    # Prefer models explicitly marked loaded (e.g. llama-swap / LM Studio).
    items.sort(key=lambda x: 0 if isinstance(x.get("status"), dict) and x["status"].get("value") == "loaded" else 1)
    model_ids = [str(x["id"]).strip() for x in items]
    primary = items[0] if items else {}
    return {
        "url": models_url,
        "model_ids": model_ids,
        "engine": _infer_engine(primary, server_header) if primary or server_header else None,
        "context_window": _infer_context_window(primary) if primary else None,
    }


def check_openai_endpoint(base_url, timeout=10):
    """Fast preflight check that returns (models_url, model_ids)."""
    info = inspect_openai_endpoint(base_url, timeout=timeout)
    return info["url"], info["model_ids"]


def search_hf_models(query, limit=3, timeout=10):
    """Search Hugging Face for matching org/model repo IDs from a local model alias."""
    import urllib.parse
    q = (query or "").strip()
    if not q:
        return []
    # Strip trailing file extensions or quant tags that hurt HF search recall.
    cleaned = re.sub(r"\.(gguf|safetensors|bin)$", "", q, flags=re.IGNORECASE)
    url = "https://huggingface.co/api/models?" + urllib.parse.urlencode({
        "search": cleaned,
        "sort": "downloads",
        "direction": "-1",
        "limit": limit,
    })
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.load(r)
    except Exception:
        return []
    if not isinstance(data, list):
        return []
    out = []
    for item in data:
        rid = str(item.get("id") or "").strip() if isinstance(item, dict) else ""
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9._-]+", rid):
            out.append(rid)
    return out[:limit]


def discover_local_server(urls=COMMON_LOCAL_URLS, timeout=1.5):
    """Probe common local OpenAI-compatible server ports. Returns (base_url, model_ids) or (None, [])."""
    for base in urls:
        try:
            _, ids = check_openai_endpoint(base, timeout=timeout)
            return base, ids
        except RuntimeError:
            continue
    return None, []


def format_markdown_receipt(result):
    """Render a copy-ready Reddit/GitHub Markdown summary table for a completed run."""
    m = result.get("metrics") or {}
    hw = result.get("hardware") or {}
    sw = result.get("software") or {}
    fmt = lambda v, d=1: f"{v:.{d}f}" if isinstance(v, (int, float)) else "n/a"
    run_id = result.get("run_id", "")
    url = f"https://receiptbench.dev/run/{run_id}" if run_id else "https://receiptbench.dev"
    lines = [
        f"### ReceiptBench Receipt — `{result.get('model_repo', '')}` ({result.get('quant', '')})",
        "",
        "| Hardware | Engine | C1 tok/s | C4 tok/s | TTFT ms | Tool-Eval |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
        f"| `{hw.get('hardware_class') or 'unclassified'}` | `{sw.get('engine', '')}` | {fmt(m.get('c1_draftable_toks'), 1)} | {fmt(m.get('c4_agg_toks'), 1)} | {fmt(m.get('ttft_ms_p50'), 0)} | {fmt(m.get('quality_score'), 1)} |",
        "",
        f"Revision: `{(result.get('model_revision') or '')[:12]}` · Receipt: {url}",
    ]
    return "\n".join(lines)


def _num(s):
    try:
        return float(s) if "." in s else int(s)
    except (TypeError, ValueError):
        return None
