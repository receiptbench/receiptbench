import json
import platform
import re
import sys
import urllib.request
from datetime import datetime, timezone

from . import __version__
from .pins import HARDWARE_CLASSES, UNKNOWN_GPU_NAMES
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
    rows = []
    for line in (out or "").strip().splitlines():
        parts = [x.strip() for x in line.split(",")]
        if len(parts) >= 4:
            rows.append({"name": parts[0], "driver": parts[1], "power_limit_w": _num(parts[2]), "max_sm_mhz": _num(parts[3])})
    # A machine can have both vendors. Preserve unknown slots so an incomplete
    # report cannot be mistaken for a smaller, fully identified rig.
    products = sh(["rocm-smi", "--showproductname"]) or ""
    cards = {}
    for line in products.splitlines():
        match = re.match(r"^\s*GPU\[(\d+)\]\s*:\s*(.*)$", line, re.I)
        if match:
            cards.setdefault(match[1], "Unknown")
            series = re.fullmatch(r"Card series\s*:\s*(.+?)\s*", match[2], re.I)
            if series and series[1].strip():
                cards[match[1]] = series[1].strip()
    rows.extend({"name": name, "driver": None, "power_limit_w": None, "max_sm_mhz": None} for name in cards.values())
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


def active_external_clients(port):
    """Count established non-loopback TCP connections to local `port` (best-effort; 0 if tools unavailable)."""
    if not port:
        return 0
    try:
        p = int(port)
    except (TypeError, ValueError):
        return 0
    if p <= 0:
        return 0

    def _is_local_addr(addr):
        h = addr.strip()
        if h.startswith("[") and "]" in h:
            h = h[1:h.index("]")]
        else:
            h = h.rsplit(":", 1)[0]
        h = h.lower()
        return h in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost", "0.0.0.0", "::")

    out = sh(["ss", "-tnH", "state", "established", f"sport = :{p}"], timeout=5)
    if out is not None:
        count = 0
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 4 and not _is_local_addr(parts[3]):
                count += 1
        return count

    out = sh(["lsof", "-nP", f"-iTCP:{p}", "-sTCP:ESTABLISHED"], timeout=5)
    if out is not None:
        count = 0
        for line in out.splitlines()[1:]:
            if "->" in line:
                peer = line.split("->", 1)[1].split()[0]
                if not _is_local_addr(peer):
                    count += 1
        return count

    out = sh(["netstat", "-ano", "-p", "tcp"], timeout=5)
    if out is not None:
        count = 0
        for line in out.splitlines():
            if "ESTABLISHED" not in line.upper():
                continue
            parts = line.split()
            if len(parts) >= 4 and parts[1].endswith(f":{p}") and not _is_local_addr(parts[2]):
                count += 1
        return count

    return 0


def idle_proof(server_port):
    return {"at": now(), "server_port": server_port, "listening": listening_ports(), "gpu_processes": gpu_processes()}


def kernel_errors(since=None):
    cmd = ["journalctl", "-k", "-p", "err", "-b"]
    since_iso = None
    if since:
        try:
            dt = datetime.fromisoformat(str(since).replace("Z", "+00:00"))
            cmd.append(f"--since=@{int(dt.timestamp())}")
            since_iso = str(since)
        except ValueError:
            pass
    cmd.extend(["--no-pager", "-q", "-o", "short-iso"])
    out = sh(cmd, timeout=20)
    if out is not None:
        raw_lines = [x for x in out.strip().splitlines()[-200:] if x.strip() and not x.strip().startswith("-- No entries")]
        res = {"available": True, "source": "journalctl -k -p err", "lines": [kernel_line(x) for x in raw_lines]}
        if since_iso:
            res["since"] = since_iso
        return res
    out = sh(["dmesg", "--level=emerg,alert,crit,err"], timeout=20)
    if out is not None:
        raw_lines = [x for x in out.strip().splitlines()[-200:] if x.strip()]
        return {"available": True, "source": "dmesg", "lines": [scrub_text(x) for x in raw_lines]}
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
    candidate = base if count == 1 else f"{base}-{count}x"
    return candidate if candidate in HARDWARE_CLASSES else "custom"


def detect_hardware_class(nodes, gpu_list=None):
    if gpu_list is None:
        gpu_list = gpus()
    count = len(gpu_list)
    names = {g["name"].strip().upper() for g in gpu_list}
    if len(names) > 1 or any(name.lower() in UNKNOWN_GPU_NAMES for name in names):
        return "custom"
    upper = next(iter(names), "")
    if "7900 XTX" in upper:
        return _multi_tier("amd-7900-xtx", count)
    if "MI300X" in upper:
        return _multi_tier("amd-mi300x", count)
    if "8060S" in upper or "STRIX HALO" in upper:
        return _multi_tier("amd-strix-halo", count)
    if "GB10" in upper:
        return f"spark-{nodes}x" if nodes in (1, 2, 3, 4) else "custom"
    if "PRO" in upper and "BLACKWELL" in upper:
        return _multi_tier("rtx-pro-blackwell", count)
    for key, base in [("5090", "rtx-5090"), ("4090", "rtx-4090"), ("3090", "rtx-3090")]:
        if key in upper:
            return _multi_tier(base, count)
    if count > 1:
        return "custom"
    if "6000 ADA" in upper:
        return "rtx-6000-ada"
    if "A6000" in upper:
        return "rtx-a6000"
    if "H100" in upper:
        return "h100"
    if "L40S" in upper:
        return "l40s"
    if "5080" in upper:
        return "rtx-5080"
    if "5070 TI" in upper:
        return "rtx-5070-ti"
    if "4080" in upper:
        return "rtx-4080"
    if "4070 TI" in upper:
        return "rtx-4070-ti"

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

    # Compatibility for unindexed product reports. Never replace a known
    # inventory with a substring count from the full report.
    if gpu_list:
        return "custom"
    amd_out = (sh(["rocm-smi", "--showproductname"]) or "").upper()
    if "MI300X" in amd_out:
        return "amd-mi300x"
    if "7900 XTX" in amd_out:
        xtx_count = amd_out.count("7900 XTX")
        return _multi_tier("amd-7900-xtx", xtx_count)
    if "8060S" in amd_out or "STRIX" in amd_out:
        return "amd-strix-halo"

    return "custom"


def parse_qsfp_eeprom(text, speed_gbps=None):
    """Extract cable transceiver type and length from `ethtool -m` or `mlxlink -m` output."""
    if not text:
        return None
    low = text.lower()
    if "passive copper" in low or "copper pigtail" in low or "cr4" in low or "dac" in low:
        kind = "Passive Copper DAC"
    elif "active copper" in low or "acc" in low:
        kind = "Active Copper ACC"
    elif "optical" in low or "aoc" in low or "fiber" in low or "sr4" in low or "dr4" in low:
        kind = "Optical AOC"
    else:
        kind = None

    length = None
    for pat in (
        r"Length\s*\([^)]*(?:Copper|Active|OM|SMF|cable)[^)]*\)\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*m",
        r"Cable Length\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*m",
    ):
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            length = f"{m.group(1)}m"
            break

    form = "QSFP"
    if "osfp" in low:
        form = "OSFP"
    elif "qsfp-dd" in low or "qsfpdd" in low:
        form = "QSFP-DD"
    elif "qsfp56" in low:
        form = "QSFP56"
    elif "qsfp28" in low:
        form = "QSFP28"

    if not kind and not length:
        return None
    parts = [form]
    if speed_gbps:
        parts.append(f"{int(speed_gbps)}G")
    if kind:
        parts.append(kind)
    if length:
        parts.append(length)
    return " ".join(parts)


def detect_docker_container(port=None, host="localhost"):
    """Auto-match a running Docker container serving the target port or known inference engine."""
    out = sh(["docker", "ps", "--format", "{{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Command}}"], timeout=5)
    if not out:
        return None
    engine_re = re.compile(r"vllm|sglang|llama|ollama|exllama|tabby|tensorfold|mlx|serve", re.IGNORECASE)
    ignore_re = re.compile(r"sparkdash|dashboard|grafana|prometheus|caddy|nginx|traefik|postgres|redis", re.IGNORECASE)
    candidates = []
    published = []
    bindings = {"localhost", "0.0.0.0", "127.0.0.1", "::", "::1"} if host == "localhost" else {
        host, "::" if ":" in host else "0.0.0.0",
    }
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 2:
            continue
        name = parts[0].strip()
        image = parts[1].strip()
        ports = parts[2].strip() if len(parts) > 2 else ""
        cmd = parts[3].strip() if len(parts) > 3 else ""
        if not name:
            continue
        if port and ports:
            # Match the published TCP port, never the container-side port.
            for mapping in ports.split(","):
                match = re.fullmatch(rf"(.+):{port}->\d+/tcp", mapping.strip())
                if match and match[1].strip("[]") in bindings:
                    published.append(name)
                    break
            continue
        hay = f"{name} {image} {cmd}"
        if ignore_re.search(name + " " + image):
            continue
        if engine_re.search(hay):
            candidates.append(name)
    if published:
        return published[0] if len(published) == 1 else None
    # Host-network containers have no published mappings.
    return candidates[0] if len(candidates) == 1 else None


def detect_cluster_info(port=None, host="localhost"):
    """Auto-detect multi-box cluster size (DGX Spark 2x-4x), interconnect speed, QSFP cable, and Docker container."""
    info = {"nodes": None, "interconnect": None, "cable": None, "container": None}
    info["container"] = detect_docker_container(port=port, host=host)

    # 1. Check Ray cluster status for active node count (common for multi-node vLLM / SGLang on DGX Spark).
    ray_out = sh(["ray", "status"], timeout=5)
    if ray_out:
        m = re.search(r"Active:\s*\n((?:\s+\d+\s+\S+\n)+)", ray_out)
        if m:
            total = sum(int(x) for x in re.findall(r"^\s*(\d+)\s+", m.group(1), re.MULTILINE))
            if 2 <= total <= 4:
                info["nodes"] = total

    # 2. On Linux, inspect high-speed (>=100G) NICs / ConnectX-7 InfiniBand/RoCE links and QSFP EEPROM.
    if platform.system().lower() == "linux":
        from pathlib import Path
        net_dir = Path("/sys/class/net")
        best_speed = 0
        best_iface = None
        peer_count = 0
        if net_dir.is_dir():
            for iface_dir in sorted(net_dir.iterdir()):
                iface = iface_dir.name
                if iface == "lo":
                    continue
                try:
                    oper = (iface_dir / "operstate").read_text().strip().lower()
                    if oper != "up":
                        continue
                    speed_mbps = int((iface_dir / "speed").read_text().strip())
                except Exception:
                    continue
                if speed_mbps >= 100000:
                    gbps = speed_mbps // 1000
                    if gbps > best_speed:
                        best_speed = gbps
                        best_iface = iface
                    neigh = sh(["ip", "neigh", "show", "dev", iface], timeout=3) or ""
                    for nline in neigh.splitlines():
                        if any(st in nline for st in ("REACHABLE", "STALE", "DELAY", "PROBE")):
                            peer_count += 1

        if best_speed >= 100:
            info["interconnect"] = f"{best_speed}GbE ConnectX"
            if not info["nodes"] and peer_count >= 1:
                info["nodes"] = min(4, peer_count + 1)
            if best_iface:
                eeprom = sh(["ethtool", "-m", best_iface], timeout=5) or sh(["mlxlink", "-d", "mlx5_0", "-m"], timeout=5)
                cable = parse_qsfp_eeprom(eeprom, speed_gbps=best_speed)
                if cable:
                    info["cable"] = cable

        ib_dir = Path("/sys/class/infiniband")
        if ib_dir.is_dir() and not info["interconnect"]:
            for rate_file in sorted(ib_dir.glob("*/ports/*/rate")):
                try:
                    state_file = rate_file.parent / "state"
                    if "ACTIVE" in state_file.read_text().upper():
                        rate = rate_file.read_text().strip().split("(")[0].strip()
                        info["interconnect"] = f"InfiniBand/RoCE {rate}"
                        break
                except Exception:
                    continue

    return info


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
    "http://127.0.0.1:8888",   # TensorFold / Spark default
    "http://127.0.0.1:11434",  # Ollama
    "http://127.0.0.1:1234",   # LM Studio
    "http://127.0.0.1:30000",  # SGLang
)

_SKIP_PROBE_PORTS = frozenset({3000, 3306, 3493, 5353, 5432, 5555, 6379, 9173, 27017})


def _infer_engine(item, server_header=""):
    """Infer engine enum from a /v1/models entry and HTTP Server header."""
    if str(item.get("owned_by") or "").lower() == "tensorfold":
        return "tensorfold"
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
    if "tensorfold" in hay:
        return "other"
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


_QUANT_PATTERNS = (
    # Unsloth dynamic GGUFs (e.g. UD-Q4_K_XL, UD-IQ2_XXS)
    re.compile(r"\b(UD-(?:IQ|Q)\d_[A-Z0-9_]+)\b", re.I),
    # Standard GGUF & I-quants (e.g. Q4_K_M, IQ4_XS, Q8_0, MXFP4_MOE)
    re.compile(r"\b((?:IQ|Q)\d(?:_[A-Z0-9]+)+|MXFP4(?:_MOE)?|NVFP4)\b", re.I),
    # ExLlamaV2/V3 (e.g. EXL3-3.0bpw, EXL2-4.25bpw)
    re.compile(r"\b(EXL[23][-_]?\d+(?:\.\d+)?bpw|\d+(?:\.\d+)?bpw)\b", re.I),
    # MLX / AWQ / GPTQ / FP8 / BF16 / FP16 / INT8 / INT4
    re.compile(r"\b(MLX[-_]?[48]bit|AWQ[-_]?4bit|GPTQ[-_]?4bit|FP8[-_]?E4M3|FP8|BF16|FP16|INT8|INT4|AWQ|GPTQ)\b", re.I),
)

# GGUF general.file_type enum -> ReceiptBench quant label
_GGUF_FILE_TYPES = {
    0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0",
    8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M",
    13: "Q3_K_L", 14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M",
    18: "Q6_K", 19: "IQ2_XXS", 20: "IQ2_XS", 21: "Q2_K_S", 22: "IQ3_XS",
    23: "IQ3_XXS", 24: "IQ1_S", 25: "IQ4_NL", 26: "IQ3_S", 27: "IQ3_M",
    28: "IQ2_S", 29: "IQ2_M", 30: "IQ4_XS", 31: "IQ1_M", 32: "BF16",
    36: "TQ1_0", 37: "TQ2_0", 38: "MXFP4",
}

_GGUF_SCALAR_SIZES = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}


def infer_quant(*texts):
    """Extract a normalized quantization label from model IDs, filenames, flags, or repo names."""
    for raw in texts:
        if not raw:
            continue
        s = str(raw)
        for pat in _QUANT_PATTERNS:
            m = pat.search(s)
            if m:
                val = m.group(1)
                if re.match(r"^(?:ud-|iq|q\d|mxfp|nvfp|fp|bf|int|awq|gptq)", val, re.I):
                    return val.upper().replace("BIT", "bit")
                return val
    return None


def read_gguf_quant(path):
    """Read general.file_type from a local GGUF file header (pure Python, reads only metadata header)."""
    import struct
    try:
        with open(path, "rb") as f:
            if f.read(4) != b"GGUF":
                return None
            version, _n_tensors, n_kv = struct.unpack("<IQQ", f.read(20))
            if version not in (2, 3) or n_kv > 2048:
                return None

            def skip_val(vtype):
                if vtype in _GGUF_SCALAR_SIZES:
                    f.seek(_GGUF_SCALAR_SIZES[vtype], 1)
                elif vtype == 8:  # string
                    n = struct.unpack("<Q", f.read(8))[0]
                    f.seek(n, 1)
                elif vtype == 9:  # array
                    et, n = struct.unpack("<IQ", f.read(12))
                    if et in _GGUF_SCALAR_SIZES:
                        f.seek(_GGUF_SCALAR_SIZES[et] * n, 1)
                    else:
                        for _ in range(min(n, 100000)):
                            skip_val(et)
                else:
                    raise ValueError("unknown gguf type")

            for _ in range(n_kv):
                klen = struct.unpack("<Q", f.read(8))[0]
                if klen > 512:
                    return None
                key = f.read(klen).decode("utf-8", errors="ignore")
                vtype = struct.unpack("<I", f.read(4))[0]
                if key == "general.file_type" and vtype == 4:
                    ft = struct.unpack("<I", f.read(4))[0]
                    return _GGUF_FILE_TYPES.get(ft)
                skip_val(vtype)
    except Exception:
        return None
    return None


def _split_cmdline(cmdline):
    import shlex
    try:
        return shlex.split(cmdline, posix=(platform.system() != "Windows"))
    except ValueError:
        return cmdline.split()


_HF_CACHE_RE = re.compile(
    r"models--([A-Za-z0-9][A-Za-z0-9._-]*)--([A-Za-z0-9._-]+)(?:[\\/]snapshots[\\/]([0-9a-f]{40}))?",
    re.I,
)


def parse_hf_cache_path(text):
    """Extract (org/repo, revision_sha_or_none) from a standard Hugging Face Hub cache path."""
    if not isinstance(text, str) or "models--" not in text:
        return None, None
    m = _HF_CACHE_RE.search(text)
    if not m:
        return None, None
    org, repo, rev = m.group(1), m.group(2), m.group(3)
    return f"{org}/{repo}", (rev.lower() if rev else None)


def _parse_engine_cmdline(args_list, allow_generic_hf=False):
    """Extract safe metadata (ports, engine, model_repo, revision, quant, ctx, tp, spec, launch_args) from a local engine command line."""
    import os
    from .redact import ALLOWED_FLAGS, redact_args

    if not args_list:
        return {}
    exe = os.path.basename(args_list[0]).lower()
    joined = " ".join(args_list[:6]).lower()
    engine = None
    if "llama-server" in exe or "llama-swap" in exe or "llama_cpp" in joined:
        engine = "llamacpp"
    elif "vllm" in exe or "vllm" in joined:
        engine = "vllm"
    elif "sglang" in exe or "sglang" in joined:
        engine = "sglang"
    elif "ollama" in exe:
        engine = "ollama"
    elif "tabby" in exe or "exllama" in joined:
        engine = "exllama"
    elif "mlx_lm" in exe or "mlx_lm" in joined:
        engine = "mlx"

    if not engine and not allow_generic_hf:
        return {}

    ports = []
    model_path = None
    quant = None
    ctx = None
    tp = None
    spec = None

    i = 1
    n = len(args_list)
    while i < n:
        a = args_list[i]
        flag, eq, val = a.partition("=")
        nxt = val if eq else (args_list[i + 1] if i + 1 < n and not args_list[i + 1].startswith("-") else "")
        step = 1 if eq else (2 if nxt else 1)

        if flag in ("--port", "-p") and nxt.isdigit():
            ports.append(int(nxt))
        elif flag in ("-listen", "--listen") and nxt:
            m = re.search(r":(\d+)$", nxt)
            if m:
                ports.append(int(m.group(1)))
        elif flag in ("--model", "--model-path", "--model-dir", "serve") and nxt:
            model_path = nxt
        elif flag == "-m" and nxt and not (i == 1 and exe.startswith("python")):
            model_path = nxt
        elif i == 1 and not a.startswith("-") and parse_hf_cache_path(a)[0]:
            model_path = a
        elif flag in ("--quantization", "-q", "--dtype") and nxt:
            quant = infer_quant(nxt) or quant
        elif flag in ("-c", "--ctx-size", "--max-model-len", "--context-length", "--context") and nxt.isdigit():
            ctx = int(nxt)
        elif flag in ("-tp", "--tp", "--tensor-parallel-size") and nxt.isdigit() and int(nxt) >= 1:
            tp = f"TP{int(nxt)}"
        elif flag in ("--spec-type", "--speculative-algorithm") and nxt:
            low = nxt.lower()
            if "mtp" in low:
                spec = "mtp"
            elif "eagle" in low:
                spec = "eagle"
            elif "ngram" in low:
                spec = "ngram"
            elif "draft" in low:
                spec = "draft"
        elif flag in ("-md", "--model-draft", "--draft-model", "--speculative-model") and nxt:
            spec = spec or "draft"

        i += step

    # Draft weights, adapters and tokenizers may have their own cache paths.
    # Only a primary model argument can identify the benchmarked snapshot.
    hf_repo, hf_rev = parse_hf_cache_path(model_path)
    if not engine:
        if not ports or not hf_repo:
            return {}
        engine = "other"

    if not quant and model_path:
        base = os.path.basename(model_path)
        quant = infer_quant(base)
        if not quant and model_path.lower().endswith(".gguf") and os.path.isfile(model_path):
            quant = read_gguf_quant(model_path)
        if not quant and base.lower().endswith(".gguf"):
            # Fallback for custom mix filenames like Foo-Mix-33G.gguf
            stem = re.sub(r"\.gguf$", "", base, flags=re.I)
            m = re.search(r"((?:Mix|Custom)[-_][A-Za-z0-9.]+)", stem, re.I)
            if m:
                quant = m.group(1)
    if not quant and hf_repo:
        quant = infer_quant(hf_repo)

    raw_redacted = redact_args(args_list[1:])
    clean_launch = []
    j = 0
    while j < len(raw_redacted):
        tok = raw_redacted[j]
        flag_name = tok.partition("=")[0]
        if flag_name not in ALLOWED_FLAGS:
            # Skip non-allowlisted flags and their immediate value if any
            if tok.startswith("-") and "=" not in tok and j + 1 < len(raw_redacted) and not raw_redacted[j + 1].startswith("-"):
                j += 2
            else:
                j += 1
            continue
        if tok.endswith("=<redacted>"):
            j += 1
            continue
        if "=" not in tok and j + 1 < len(raw_redacted) and raw_redacted[j + 1] == "<redacted>":
            j += 2
            continue
        clean_launch.append(tok)
        if "=" not in tok and j + 1 < len(raw_redacted) and not raw_redacted[j + 1].startswith("-"):
            clean_launch.append(raw_redacted[j + 1])
            j += 2
        else:
            j += 1

    return {
        "engine": engine,
        "ports": ports,
        "model_repo": hf_repo,
        "model_revision": hf_rev,
        "quant": quant,
        "context_window": ctx,
        "parallelism": tp,
        "spec_decoding": spec,
        "launch_args": clean_launch,
    }


def inspect_local_processes(port=None):
    """Inspect local inference server processes (read-only, paths scrubbed) for ports, HF cache repo, quant, flags, and spec decoding."""
    cmdlines = []
    if platform.system() == "Windows":
        ps = sh([
            "powershell", "-NoProfile", "-Command",
            "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'llama|vllm|ollama|sglang|tabby|mlx' -or ($_.Name -match '^python' -and $_.CommandLine -match 'vllm|sglang|exllama|mlx_lm|llama_cpp') -or ($_.CommandLine -match 'models--' -and $_.CommandLine -match '--port|--listen|-p ') } | ForEach-Object { $_.CommandLine }",
        ], timeout=6)
        if ps:
            cmdlines = [line.strip() for line in ps.splitlines() if line.strip()]
    else:
        ps = sh(["ps", "-eo", "args="], timeout=5)
        if ps:
            for line in ps.splitlines():
                low = line.lower()
                is_known = any(k in low for k in ("llama-server", "llama-swap", "vllm", "sglang", "ollama", "tabby", "exllama", "mlx_lm"))
                is_hf_srv = "models--" in line and any(f in low for f in ("--port", "--listen", " -p "))
                if is_known or is_hf_srv:
                    cmdlines.append(line.strip())

    parsed_list = []
    for cl in cmdlines:
        parsed = _parse_engine_cmdline(_split_cmdline(cl), allow_generic_hf=True)
        if parsed:
            parsed_list.append(parsed)

    # The unscoped call is for port discovery only. Never combine two servers' settings.
    if port is not None:
        matches = [p for p in parsed_list if port in p["ports"]]
        return matches[0] if len(matches) == 1 else {}
    if len(parsed_list) == 1:
        return parsed_list[0]
    return {"ports": list(dict.fromkeys(port for p in parsed_list for port in p["ports"]))}


def _get_json(url, timeout=1.5):
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as r:
            if getattr(r, "status", 200) >= 400:
                return None
            return json.loads(r.read(256 * 1024).decode("utf-8"))
    except Exception:
        return None


def normalize_openai_base_url(base_url):
    """Ensure base_url ends with /v1 so harnesses like sparklab never hit root /chat/completions 404s."""
    raw = (base_url or "").strip().rstrip("/")
    if not raw:
        return ""
    return raw if raw.endswith("/v1") else raw + "/v1"


def inspect_openai_endpoint(base_url, timeout=10, *, served_model=None, model_repo=None, choose_model=None):
    """Fast preflight check + rich metadata extraction from /v1/models and engine-native status endpoints.

    Returns dict: {"url", "model_ids", "engine", "engine_version", "quant", "context_window", "parallelism", "spec_decoding"}.
    """
    root = base_url.rstrip("/")
    origin = root[:-3] if root.endswith("/v1") else root
    models_url = origin + "/v1/models"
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
            items = [x for x in payload["data"] if isinstance(x, dict)
                     and isinstance(x.get("id"), str) and x["id"].strip()]
    except (ValueError, UnicodeDecodeError):
        pass

    # Match the requested ID before preferring loaded models (llama-swap / LM Studio).
    requested = served_model or model_repo
    items.sort(key=lambda x: (x["id"].strip() != requested,
                              not (isinstance(x.get("status"), dict) and x["status"].get("value") == "loaded")))
    if choose_model and not requested and len(items) > 1:
        served_model = choose_model([x["id"].strip() for x in items])
        items.sort(key=lambda x: x["id"].strip() != served_model)
    model_ids = [x["id"].strip() for x in items]
    primary = items[0] if items and (not served_model or served_model == model_ids[0]) else {}
    # Server-wide defaults cannot identify a specific model on a multi-model endpoint.
    single = len(items) <= 1 and (not items or bool(primary))
    engine = _infer_engine(primary, server_header) if primary or server_header else None
    ctx = _infer_context_window(primary) if primary else None
    quant = infer_quant(primary.get("id"), primary.get("root"), json.dumps(primary.get("meta") or "")) if primary else None
    model_repo, model_revision = parse_hf_cache_path(primary.get("root")) if primary else (None, None)
    engine_version = "tensorfold" if str(primary.get("owned_by") or "").lower() == "tensorfold" else None
    parallelism = None
    spec = None

    # Probe lightweight engine-native metadata endpoints (all optional, 1.5s timeout).
    props = _get_json(origin + "/props")
    if isinstance(props, dict):
        engine = engine or "llamacpp"
        if isinstance(props.get("build_info"), str) and not engine_version:
            engine_version = props["build_info"][:80]
        if single and isinstance(props.get("model_path"), str):
            if not quant:
                quant = infer_quant(props["model_path"])
            if not model_repo:
                model_repo, model_revision = parse_hf_cache_path(props["model_path"])
        dgs = props.get("default_generation_settings")
        if single and isinstance(dgs, dict) and isinstance(dgs.get("n_ctx"), int) and not ctx:
            ctx = dgs["n_ctx"]

    if engine in (None, "ollama") or origin.endswith(":11434"):
        ps = _get_json(origin + "/api/ps")
        if isinstance(ps, dict) and isinstance(ps.get("models"), list) and ps["models"]:
            engine = engine or "ollama"
            target = served_model or primary.get("id")
            m0 = next((m for m in ps["models"] if isinstance(m, dict) and target
                       and target in (m.get("name"), m.get("model"))), None)
            if m0 is None and single and len(ps["models"]) == 1 and not target:
                m0 = ps["models"][0]
            if isinstance(m0, dict):
                det = m0.get("details") or {}
                if isinstance(det, dict) and det.get("quantization_level") and not quant:
                    quant = infer_quant(det["quantization_level"]) or str(det["quantization_level"])
                if isinstance(m0.get("context_length"), int) and not ctx:
                    ctx = m0["context_length"]
        ver = _get_json(origin + "/api/version")
        if isinstance(ver, dict) and isinstance(ver.get("version"), str) and not engine_version:
            engine_version = ver["version"][:40]

    if engine in (None, "vllm"):
        vver = _get_json(origin + "/version")
        if isinstance(vver, dict) and isinstance(vver.get("version"), str) and not engine_version:
            engine_version = vver["version"][:40]
            engine = engine or "vllm"

    if engine in (None, "sglang"):
        sg = _get_json(origin + "/get_server_info")
        if isinstance(sg, dict):
            engine = engine or "sglang"
            if isinstance(sg.get("version"), str) and not engine_version:
                engine_version = sg["version"][:40]
            if single and isinstance(sg.get("tp_size"), int) and sg["tp_size"] >= 1 and not parallelism:
                parallelism = f"TP{sg['tp_size']}"
            if single and sg.get("quantization") and not quant:
                quant = infer_quant(sg["quantization"]) or str(sg["quantization"])
            if single and isinstance(sg.get("context_length"), int) and not ctx:
                ctx = sg["context_length"]

    return {
        "url": models_url,
        "single_model": single,
        "model_ids": model_ids,
        "model_repo": model_repo,
        "model_revision": model_revision,
        "engine": engine,
        "engine_version": engine_version,
        "quant": quant,
        "context_window": ctx,
        "parallelism": parallelism,
        "spec_decoding": spec,
    }


def check_openai_endpoint(base_url, timeout=10):
    """Fast preflight check that returns (models_url, model_ids)."""
    info = inspect_openai_endpoint(base_url, timeout=timeout)
    return info["url"], info["model_ids"]


def check_chat_completion(base_url, model, api_key=None, timeout=30):
    """Check the streaming chat contract before starting the benchmark."""
    import urllib.error

    url = normalize_openai_base_url(base_url) + "/chat/completions"
    body = json.dumps({
        "model": model,
        "messages": [{"role": "user", "content": "Say ok"}],
        "max_tokens": 4,
        "stream": True,
        "stream_options": {"include_usage": True},
    }).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "text/event-stream"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status = getattr(r, "status", 200)
            if status >= 400:
                raise RuntimeError(f"Chat preflight failed: {url} returned HTTP {status}.")
            # A proxy can return HTML or an SSE error with HTTP 200. Check the
            # whole short stream, including errors after the initial role event.
            saw_text = False
            remaining = 65536
            while True:
                line = r.readline(remaining + 1)
                if not line:
                    break
                remaining -= len(line)
                if remaining < 0:
                    raise RuntimeError("Chat preflight failed: the short streaming response exceeded 64 KiB.")
                if not line.startswith(b"data:"):
                    continue
                data = line[5:].strip()
                if data == b"[DONE]":
                    break
                try:
                    event = json.loads(data)
                except (ValueError, RecursionError) as exc:
                    raise RuntimeError("Chat preflight failed: invalid streaming JSON. Check --base-url.") from exc
                if not isinstance(event, dict) or event.get("error") is not None:
                    raise RuntimeError("Chat preflight failed: streaming error. Check --served-model and the server log.")
                choices = event.get("choices")
                if not isinstance(choices, list):
                    continue
                for choice in choices:
                    delta = choice.get("delta") if isinstance(choice, dict) else None
                    if isinstance(delta, dict) and any(
                        isinstance(delta.get(key), str) and delta[key].strip()
                        for key in ("content", "reasoning_content", "reasoning")
                    ):
                        saw_text = True
            if not saw_text:
                raise RuntimeError("Chat preflight failed: no streamed text or reasoning. Check --served-model and streaming support.")
            return url
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read(300).decode("utf-8", "replace").strip()
        except Exception:
            pass
        suffix = f" ({detail})" if detail else ""
        raise RuntimeError(
            f"Chat preflight failed: POST {url} returned HTTP {e.code} for model {model!r}{suffix}. "
            "Check --base-url and --served-model before running the benchmark."
        ) from e
    except RuntimeError:
        raise
    except Exception as e:
        raise RuntimeError(
            f"Chat preflight failed: POST {url} failed ({type(e).__name__}: {e}). "
            "Check that your server accepts streaming /v1/chat/completions."
        ) from e


def discover_local_server(urls=COMMON_LOCAL_URLS, timeout=1.5, extra_ports=(), probe_listening=True):
    """Probe process-discovered ports, common ports, and listening local TCP ports for an OpenAI /v1/models server."""
    ordered = []
    for p in extra_ports:
        u = f"http://127.0.0.1:{p}"
        if u not in ordered:
            ordered.append(u)
    for u in urls:
        if u not in ordered:
            ordered.append(u)
    for base in ordered:
        try:
            _, ids = check_openai_endpoint(base, timeout=timeout)
            if ids:
                return normalize_openai_base_url(base), ids
        except RuntimeError:
            continue
    if probe_listening:
        lp = listening_ports()
        for p in (lp.get("ports") or []):
            if not (1024 <= p <= 49151) or p in _SKIP_PROBE_PORTS:
                continue
            base = f"http://127.0.0.1:{p}"
            if base in ordered:
                continue
            try:
                _, ids = check_openai_endpoint(base, timeout=min(timeout, 0.7))
                if ids:
                    return normalize_openai_base_url(base), ids
            except RuntimeError:
                continue
    return None, []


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


def format_markdown_receipt(result):
    """Render a copy-ready Reddit/GitHub Markdown summary table for a completed run."""
    m = result.get("metrics") or {}
    hw = result.get("hardware") or {}
    sw = result.get("software") or {}
    fmt = lambda v, d=1: f"{v:.{d}f}" if isinstance(v, (int, float)) else "n/a"
    is_quick = bool(result.get("quick"))
    run_id = result.get("run_id", "")
    url = f"https://receiptbench.dev/run/{run_id}" if run_id else "https://receiptbench.dev"
    title = (
        f"### ReceiptBench Quick Check (Unranked) — `{result.get('model_repo', '')}` ({result.get('quant', '')})"
        if is_quick
        else f"### ReceiptBench Receipt — `{result.get('model_repo', '')}` ({result.get('quant', '')})"
    )
    footer = (
        'Tier 1 local check (unranked, 15s window). To run Certified and review a public submission '
        f'(20–35 min or more), use `uvx --from "receiptbench[hub]=={__version__}" receiptbench run --submit`'
        if is_quick
        else f"Revision: `{(result.get('model_revision') or '')[:12]}` · Receipt: {url}"
    )
    fid = result.get("fidelity_tier")
    fid_str = f" · Fidelity: `{fid}`" if fid else ""
    replay_parts = []
    if isinstance(m.get("prefill_32k_toks"), (int, float)):
        replay_parts.append(f"32K prefill `{fmt(m.get('prefill_32k_toks'), 0)} tok/s`")
    if isinstance(m.get("replay_32k_ttft_ms"), (int, float)):
        sp = f" ({fmt(m.get('replay_32k_speedup_x'), 1)}x)" if isinstance(m.get("replay_32k_speedup_x"), (int, float)) else ""
        replay_parts.append(f"32K replay `{fmt(m.get('replay_32k_ttft_ms'), 0)} ms`{sp}")
    if isinstance(m.get("fidelity_nll"), (int, float)):
        replay_parts.append(f"NLL `{fmt(m.get('fidelity_nll'), 4)}`")
    extra_line = (" · ".join(replay_parts)) if replay_parts else ""
    lines = [
        title,
        "",
        "| Hardware | Engine | C1 tok/s | C4 tok/s | TTFT ms | Tool-Eval |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
        f"| `{hw.get('hardware_class') or 'unclassified'}` | `{sw.get('engine', '')}` | {fmt(m.get('c1_draftable_toks'), 1)} | {fmt(m.get('c4_agg_toks'), 1)} | {fmt(m.get('ttft_ms_p50'), 0)} | {fmt(m.get('quality_score'), 1)} |",
        "",
        *([extra_line, ""] if extra_line else []),
        footer + fid_str,
    ]
    return "\n".join(lines)


def _num(s):
    try:
        return float(s) if "." in s else int(s)
    except (TypeError, ValueError):
        return None
