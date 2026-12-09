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
    if out is None:
        return {"at": now(), **unavailable("nvidia-smi not found")}
    keys = ["index", "sm_mhz", "mem_mhz", "max_sm_mhz", "temp_c", "power_w"]
    return {"at": now(), "available": True, "gpus": [dict(zip(keys, [_num(x.strip()) for x in line.split(",")])) for line in out.strip().splitlines()]}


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
    return unavailable("no ss or lsof")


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


def detect_hardware_class(nodes):
    names = " ".join(g["name"] for g in gpus())
    upper = names.upper()
    if "GB10" in upper:
        return f"spark-{max(1, min(nodes, 4))}x"
    if "PRO" in upper and "BLACKWELL" in upper:
        return "rtx-pro-blackwell"
    for key, cls in [("5090", "rtx-5090"), ("4090", "rtx-4090"), ("3090", "rtx-3090")]:
        if key in upper:
            return cls
    cpu = system()["cpu"]
    for key, cls in [("M3 Ultra", "mac-m3-ultra"), ("M4 Max", "mac-m4-max"), ("M3 Max", "mac-m3-max"), ("M4 Pro", "mac-m4-pro")]:
        if key in cpu:
            return cls
    return None


def hf_weight_hashes(repo, revision, timeout=20):
    url = f"https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.load(r)
    except Exception as e:
        return unavailable(f"hf api: {type(e).__name__}")
    files = {s["rfilename"]: s["lfs"]["sha256"] for s in data.get("siblings", []) if s.get("lfs")}
    return {"available": True, "source": "hf-api", "sha": data.get("sha"), "files": files}


def _num(s):
    try:
        return float(s) if "." in s else int(s)
    except (TypeError, ValueError):
        return None
