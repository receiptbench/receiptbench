"""Structured disclosure.json, served weight hashing, all-rank provenance, and division resolution."""
import hashlib
import json
import math
import os
import platform
import re
import stat
import statistics
from pathlib import Path
from urllib.parse import urlparse

from .local_lineage import _redirect, _regular_file
from .metrics import decode_throttle_mask, finite_number
from .pins import BUNDLE_FORMAT, TOOL_EVAL_SCENARIOS
from .redact import (
    ALLOWED_ENV_VARS,
    R,
    SAFE_ENV_VALUE,
    SECRET_ENV_NAME,
    looks_secret,
    redact_env_vars,
    scrub_text,
)
from .util import sh, sha256_bytes

SETUP_COMPLETENESS = ("full", "partial", "private")
VISION_STATUSES = ("verified", "failed", "unsupported", "not_applicable", "error")
RANK_VENDORS = ("nvidia", "amd", "apple", "cpu", "other")
RANK_SOURCES = ("nvidia-smi", "rocm-smi", "sysctl", "platform", "peer_file")
_THROTTLE_EVENT_RE = re.compile(r"^[a-z0-9_]{1,48}$")
MAX_RANKS = 16
SPEC_MODES = ("none", "ngram", "draft", "eagle", "mtp")
DIVISIONS = ("exact", "approximate", "undisclosed")

SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
REPO_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9._-]{1,96}$")
RECIPE_URL_RE = re.compile(r"^https://[A-Za-z0-9][A-Za-z0-9.-]{0,120}(?:/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]*)?\Z")
_CTRL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
PRUNING_FLAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:=/-]{0,63}$")
KV_DTYPE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
UUID_HASH_RE = re.compile(r"^[0-9a-f]{16}$")
RAW_UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)

WEIGHT_EXTENSIONS = frozenset({
    ".safetensors", ".gguf", ".bin", ".pt", ".pth", ".exl2", ".exl3", ".npz",
})
MAX_WEIGHT_FILES = 2048
MAX_ENV_FILE_BYTES = 128 * 1024
MAX_RANK_FILE_BYTES = 256 * 1024
MAX_PRUNING_FLAGS = 32
_HASH_CHUNK = 4 * 1024 * 1024
_TOOL_EVAL_INFRA = frozenset({"timeout", "connection_error", "server_error"})

# Mirrors lib/divisions.ts PRUNING_TOKEN_RE and NEGATION_RE.
PRUNING_TOKEN_RE = re.compile(
    r"(?:^|[^A-Z0-9])(COAL(?:MAX|\d+)|EXPERT[_-]?TOPP|TOP[_-]?P[_-]?PRUN(?:E|ED|ING)|COALESC(?:ED|ING)|EXPERT[_-]?PRUN(?:E|ED|ING)|PRUNED)(?=[^A-Z0-9]|$)",
    re.I,
)
NEGATION_RE = re.compile(
    r"(?:^|[^A-Z0-9])(?:NO|NOT|NON|WITHOUT|ZERO|NEVER|DISABLE[DS]?)(?:[ \t]*[-_][ \t]*|[ \t]+)(?:RUNTIME[ \t_-]+)?(?:MOE[ \t_-]+)?(?:(?:EXPERT|TOKEN|HEAD|TOP[_-]?P)[ \t_-]+)?$",
    re.I,
)


def has_pruning_token(value):
    if not isinstance(value, str) or not value:
        return False
    for match in PRUNING_TOKEN_RE.finditer(value):
        token = match.group(1)
        token_start = match.start() + (len(match.group(0)) - len(token))
        prefix = value[max(0, token_start - 40):token_start]
        if not NEGATION_RE.search(prefix):
            return True
    return False


def validate_recipe_url(value):
    """Validate an optional recipe URL: https:// only, no credentials or whitespace/control chars."""
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ValueError("recipe_url must be a string")
    if value != value.strip() or _CTRL_CHAR_RE.search(value):
        raise ValueError("recipe_url must not contain leading/trailing whitespace or control characters")
    if len(value) > 300:
        raise ValueError("recipe_url must be at most 300 characters")
    parsed = urlparse(value)
    if parsed.scheme != "https" or not parsed.hostname or "@" in (parsed.netloc or ""):
        raise ValueError("recipe_url must be an https:// URL without credentials")
    if not RECIPE_URL_RE.fullmatch(value):
        raise ValueError("recipe_url contains disallowed characters")
    return value


def _read_bounded_regular(path, max_bytes):
    try:
        p = Path(path).expanduser().absolute()
        reg = _regular_file(p)
        if reg is None:
            raise ValueError(f"refusing to read missing, non-regular, or symlinked file: {path}")
        with reg.open("rb") as f:
            data = f.read(max_bytes + 1)
    except OSError as e:
        raise ValueError(f"failed to read file {path}: {e}") from None
    if len(data) > max_bytes:
        raise ValueError(f"file exceeds {max_bytes} byte limit: {path}")
    return data


def parse_env_file(path):
    """Parse KEY=VAL lines from a bounded, non-symlinked env file."""
    raw = _read_bounded_regular(path, MAX_ENV_FILE_BYTES).decode("utf-8", errors="replace")
    pairs = []
    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("export ") and "=" in s:
            s = s[7:].strip()
        if "=" not in s:
            continue
        k, v = s.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
            v = v[1:-1]
        pairs.append((k.strip(), v))
    return pairs


def collect_env_vars(cli_pairs=None, env_file=None, hostname=None):
    """Combine --disclose-env KEY=VAL items and optional --env-file through the strict allowlist."""
    combined = {}
    if env_file:
        for k, v in parse_env_file(env_file):
            combined[k] = v
    for item in (cli_pairs or ()):
        if not isinstance(item, str) or "=" not in item:
            raise ValueError(f"expected KEY=VALUE for --disclose-env, got {item!r}")
        k, v = item.split("=", 1)
        combined[k.strip()] = v.strip()
    return redact_env_vars(combined, hostname=hostname)


def hash_weights_dir(weights_dir):
    """Stream-hash local weight files and return (manifest_sha256_hex, file_count).

    Uses local_lineage._regular_file, which rejects symlinks and symlinked ancestor
    directories (preventing symlink-escape traversal) except verified Hugging Face
    snapshots/<sha>/... -> blobs/<digest> links. Never records local directory paths.
    """
    root = Path(weights_dir).expanduser().absolute()
    try:
        info = root.lstat()
    except OSError as e:
        raise ValueError(f"weights directory is not readable: {e}") from None
    if not stat.S_ISDIR(info.st_mode) or _redirect(info):
        raise ValueError("weights directory must be a real directory (not a symlink or file)")

    targets = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dp = Path(dirpath)
        # Skip hidden dirs and symlinked subdirs.
        kept_dirs = []
        for d in sorted(dirnames):
            if d.startswith("."):
                continue
            try:
                if _redirect((dp / d).lstat()):
                    continue
            except OSError:
                continue
            kept_dirs.append(d)
        dirnames[:] = kept_dirs
        for fname in sorted(filenames):
            if fname.startswith("."):
                continue
            fp = dp / fname
            if fp.suffix.lower() not in WEIGHT_EXTENSIONS:
                continue
            try:
                reg = _regular_file(fp)
            except OSError as e:
                raise ValueError(f"failed to inspect weight file {fp.name}: {e}") from None
            if reg is None:
                continue
            rel = fp.relative_to(root).as_posix()
            targets.append((rel, reg))
            if len(targets) > MAX_WEIGHT_FILES:
                raise ValueError(f"weights directory exceeds {MAX_WEIGHT_FILES} weight files")

    if not targets:
        raise ValueError("no supported weight files found in --weights-dir")

    file_hashes = {}
    for rel, reg in sorted(targets, key=lambda x: x[0]):
        h = hashlib.sha256()
        try:
            with reg.open("rb") as f:
                while True:
                    chunk = f.read(_HASH_CHUNK)
                    if not chunk:
                        break
                    h.update(chunk)
        except OSError as e:
            raise ValueError(f"failed to read weight file {rel}: {e}") from None
        file_hashes[rel] = h.hexdigest()

    canonical = json.dumps({"files": file_hashes}, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return sha256_bytes(canonical), len(file_hashes)


def build_disclosure(
    *,
    routing_exact=None,
    pruning_flags=None,
    env_vars=None,
    served_weights_sha256=None,
    weights_file_count=0,
    spec_decoding_mode="none",
    draft_model_repo=None,
    kv_cache_dtype=None,
    model_total_params_b=None,
    model_active_params_b=None,
    recipe_url=None,
    setup_completeness=None,
    single_mode_model=None,
):
    """Build a canonical disclosure.json object for bundle/2."""
    clean_flags = []
    for f in (pruning_flags or ()):
        s = str(f).strip()
        if s and s not in clean_flags:
            clean_flags.append(s)
    clean_env, _ = redact_env_vars(env_vars or {}, hostname="")
    comp = (setup_completeness or "partial").strip().lower()
    kv = str(kv_cache_dtype).strip() if kv_cache_dtype not in (None, "") else None
    draft = str(draft_model_repo).strip() if draft_model_repo not in (None, "") else None
    spec = (spec_decoding_mode or "none").strip().lower()
    url = validate_recipe_url(recipe_url)
    return {
        "schema_version": 1,
        "routing_exact": routing_exact if isinstance(routing_exact, bool) else None,
        "pruning_flags": clean_flags,
        "env_vars": dict(sorted(clean_env.items())),
        "served_weights_sha256": served_weights_sha256 if served_weights_sha256 else None,
        "weights_file_count": int(weights_file_count) if served_weights_sha256 else 0,
        "spec_decoding_mode": spec,
        "draft_model_repo": draft,
        "kv_cache_dtype": kv,
        "model_total_params_b": round(float(model_total_params_b), 4) if model_total_params_b is not None else None,
        "model_active_params_b": round(float(model_active_params_b), 4) if model_active_params_b is not None else None,
        "recipe_url": url,
        "setup_completeness": comp,
        "single_mode_model": single_mode_model if isinstance(single_mode_model, bool) else None,
    }


_UNSET = object()


def validate_disclosure(data, result_recipe_url=_UNSET):
    """Return a list of validation errors for disclosure.json (empty when valid)."""
    if not isinstance(data, dict):
        return ["disclosure.json must be a JSON object"]
    errs = []
    if data.get("schema_version") != 1 or isinstance(data.get("schema_version"), bool):
        errs.append("schema_version must be 1")
    re_val = data.get("routing_exact")
    if re_val is not None and not isinstance(re_val, bool):
        errs.append("routing_exact must be boolean or null")
    sm_val = data.get("single_mode_model")
    if sm_val is not None and not isinstance(sm_val, bool):
        errs.append("single_mode_model must be boolean or null")
    flags = data.get("pruning_flags")
    if not isinstance(flags, list) or len(flags) > MAX_PRUNING_FLAGS:
        errs.append(f"pruning_flags must be a list of at most {MAX_PRUNING_FLAGS} strings")
    elif not all(isinstance(f, str) and PRUNING_FLAG_RE.fullmatch(f) for f in flags):
        errs.append("pruning_flags contains invalid flag syntax")
    env = data.get("env_vars")
    if not isinstance(env, dict) or len(env) > len(ALLOWED_ENV_VARS):
        errs.append("env_vars must be an object of allowlisted serving flags")
    else:
        for k, v in env.items():
            if not isinstance(k, str) or k not in ALLOWED_ENV_VARS or SECRET_ENV_NAME.search(k):
                errs.append(f"env_vars key {k!r} is not allowlisted")
                break
            if not isinstance(v, str) or len(v) > 64:
                errs.append(f"env_vars[{k!r}] must be a short string")
                break
            if v != R and (
                any(ch in v for ch in ("/", "\\", "@", "~", "\r", "\n", "\x00"))
                or not SAFE_ENV_VALUE.fullmatch(v)
                or looks_secret(v)
                or scrub_text(v, hostname="") != v
            ):
                errs.append(f"env_vars[{k!r}] contains unsafe or unredacted value")
                break
    sha = data.get("served_weights_sha256")
    cnt = data.get("weights_file_count")
    if sha is not None:
        if not isinstance(sha, str) or not SHA256_RE.fullmatch(sha):
            errs.append("served_weights_sha256 must be a 64-character lowercase hex SHA-256")
        if type(cnt) is not int or not (1 <= cnt <= MAX_WEIGHT_FILES):
            errs.append("weights_file_count must be >= 1 when served_weights_sha256 is present")
    else:
        if cnt not in (None, 0) or isinstance(cnt, bool):
            errs.append("weights_file_count must be 0 when served_weights_sha256 is null")
    if data.get("spec_decoding_mode") not in SPEC_MODES:
        errs.append("spec_decoding_mode must be one of: " + ", ".join(SPEC_MODES))
    draft = data.get("draft_model_repo")
    if draft is not None and (not isinstance(draft, str) or not REPO_RE.fullmatch(draft)):
        errs.append("draft_model_repo must be org/model or null")
    kv = data.get("kv_cache_dtype")
    if kv is not None and (not isinstance(kv, str) or not KV_DTYPE_RE.fullmatch(kv)):
        errs.append("kv_cache_dtype has invalid format")
    tot = data.get("model_total_params_b")
    act = data.get("model_active_params_b")
    for label, val in (("model_total_params_b", tot), ("model_active_params_b", act)):
        if val is not None:
            if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val) or not (0 < val <= 100_000):
                errs.append(f"{label} must be in (0, 100000] or null")
    if isinstance(tot, (int, float)) and not isinstance(tot, bool) and isinstance(act, (int, float)) and not isinstance(act, bool):
        if act > tot:
            errs.append("model_active_params_b cannot exceed model_total_params_b")
    try:
        rurl = validate_recipe_url(data.get("recipe_url"))
    except ValueError as e:
        errs.append(str(e))
        rurl = None
    if result_recipe_url is not _UNSET:
        try:
            norm_res = validate_recipe_url(result_recipe_url)
        except ValueError:
            norm_res = result_recipe_url
        if rurl != norm_res:
            errs.append("disclosure.recipe_url must match result.json recipe_url")
    if data.get("setup_completeness") not in SETUP_COMPLETENESS:
        errs.append("setup_completeness must be one of: " + ", ".join(SETUP_COMPLETENESS))
    return errs


def _num_or_none(raw):
    s = str(raw).strip() if raw is not None else ""
    if not s or s.lower() in ("n/a", "[n/a]", "not supported", "[not supported]", "unknown", "none"):
        return None
    v = finite_number(s)
    if v is None:
        return None
    return int(v) if v.is_integer() else round(v, 2)


def _hash_gpu_uuid(raw_uuid):
    if not isinstance(raw_uuid, str):
        return None
    s = raw_uuid.strip()
    if not s or s.lower() in ("n/a", "unknown", "none"):
        return None
    return sha256_bytes(s.encode("utf-8"))[:16]


def parse_nvidia_smi_ranks(csv_text):
    """Parse multi-GPU nvidia-smi CSV rows into privacy-scrubbed rank dicts."""
    ranks = []
    for line in (csv_text or "").strip().splitlines():
        if not line.strip():
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 12:
            continue
        idx = _num_or_none(parts[0])
        throttle_raw = parts[12] if len(parts) >= 13 else ""
        decoded = decode_throttle_mask(throttle_raw)
        ranks.append({
            "schema_version": 1,
            "rank": len(ranks),
            "gpu_index": int(idx) if idx is not None else len(ranks),
            "vendor": "nvidia",
            "name": scrub_text(parts[1], hostname=None)[:160],
            "gpu_uuid_sha256_16": _hash_gpu_uuid(parts[2]),
            "driver_version": scrub_text(parts[3], hostname=None)[:64] or None,
            "sm_clock_mhz": _num_or_none(parts[4]),
            "mem_clock_mhz": _num_or_none(parts[5]),
            "max_sm_clock_mhz": _num_or_none(parts[6]),
            "temp_c": _num_or_none(parts[7]),
            "power_draw_w": _num_or_none(parts[8]),
            "power_limit_w": _num_or_none(parts[9]),
            "memory_used_mib": _num_or_none(parts[10]),
            "memory_total_mib": _num_or_none(parts[11]),
            "throttle_events": decoded["events"],
            "thermal_slowdown": bool(decoded["thermal_slowdown"]),
            "source": "nvidia-smi",
        })
    return ranks


def _sanitize_peer_rank(entry, rank_idx):
    if not isinstance(entry, dict):
        raise ValueError("rank provenance entry must be a JSON object")
    vendor = str(entry.get("vendor") or "other").strip().lower()
    if vendor not in RANK_VENDORS:
        vendor = "other"
    raw_uuid = entry.get("uuid") or entry.get("gpu_uuid")
    uuid_hash = entry.get("gpu_uuid_sha256_16")
    if isinstance(raw_uuid, str) and raw_uuid.strip():
        uuid_hash = _hash_gpu_uuid(raw_uuid)
    elif isinstance(uuid_hash, str) and UUID_HASH_RE.fullmatch(uuid_hash.strip()):
        uuid_hash = uuid_hash.strip()
    else:
        uuid_hash = None
    name = scrub_text(str(entry.get("name") or "Unknown"), hostname=None)[:160]
    drv = entry.get("driver_version")
    drv_clean = scrub_text(str(drv), hostname=None)[:64] if drv not in (None, "") else None
    ev_raw = entry.get("throttle_events")
    if isinstance(ev_raw, list):
        events = [str(e).strip().lower() for e in ev_raw[:16] if isinstance(e, str) and re.fullmatch(r"[a-z0-9_]{1,48}", e.strip().lower())]
    else:
        events = decode_throttle_mask(entry.get("throttle_reasons") or entry.get("throttle_mask"))["events"]
    return {
        "schema_version": 1,
        "rank": int(rank_idx),
        "gpu_index": int(_num_or_none(entry.get("gpu_index")) or 0),
        "vendor": vendor,
        "name": name,
        "gpu_uuid_sha256_16": uuid_hash,
        "driver_version": drv_clean,
        "sm_clock_mhz": _num_or_none(entry.get("sm_clock_mhz")),
        "mem_clock_mhz": _num_or_none(entry.get("mem_clock_mhz")),
        "max_sm_clock_mhz": _num_or_none(entry.get("max_sm_clock_mhz")),
        "temp_c": _num_or_none(entry.get("temp_c")),
        "power_draw_w": _num_or_none(entry.get("power_draw_w")),
        "power_limit_w": _num_or_none(entry.get("power_limit_w")),
        "memory_used_mib": _num_or_none(entry.get("memory_used_mib")),
        "memory_total_mib": _num_or_none(entry.get("memory_total_mib")),
        "throttle_events": events,
        "thermal_slowdown": bool(entry.get("thermal_slowdown", False)),
        "source": "peer_file",
    }


def collect_rank_provenance(extra_files=None):
    """Capture per-GPU provenance for every local GPU plus optional peer-rank JSON files."""
    ranks = []
    base_fields = "index,name,uuid,driver_version,clocks.sm,clocks.mem,clocks.max.sm,temperature.gpu,power.draw,power.limit,memory.used,memory.total"
    out = sh(["nvidia-smi", f"--query-gpu={base_fields},clocks_event_reasons.active", "--format=csv,noheader,nounits"])
    if out is None:
        out = sh(["nvidia-smi", f"--query-gpu={base_fields},clocks_throttle_reasons.active", "--format=csv,noheader,nounits"])
    if out is not None and out.strip():
        ranks.extend(parse_nvidia_smi_ranks(out))

    if len(ranks) > MAX_RANKS:
        raise ValueError(f"at most {MAX_RANKS} rank provenance entries are supported")

    if not ranks:
        rocm = sh(["rocm-smi", "--showproductname", "--showtemp", "--showpower", "--showclocks", "--json"])
        if rocm:
            try:
                parsed = json.loads(rocm)
                if isinstance(parsed, dict):
                    for key in sorted(parsed):
                        card = parsed[key]
                        if not isinstance(card, dict):
                            continue
                        name = scrub_text(str(card.get("Card series") or card.get("Card model") or "AMD GPU"), hostname=None)[:160]
                        ranks.append({
                            "schema_version": 1,
                            "rank": len(ranks),
                            "gpu_index": len(ranks),
                            "vendor": "amd",
                            "name": name,
                            "gpu_uuid_sha256_16": _hash_gpu_uuid(card.get("Unique ID")),
                            "driver_version": None,
                            "sm_clock_mhz": _num_or_none(card.get("sclk clock speed:")),
                            "mem_clock_mhz": _num_or_none(card.get("mclk clock speed:")),
                            "max_sm_clock_mhz": None,
                            "temp_c": _num_or_none(card.get("Temperature (Sensor edge) (C)")),
                            "power_draw_w": _num_or_none(card.get("Average Graphics Package Power (W)")),
                            "power_limit_w": None,
                            "memory_used_mib": None,
                            "memory_total_mib": None,
                            "throttle_events": [],
                            "thermal_slowdown": False,
                            "source": "rocm-smi",
                        })
            except ValueError:
                pass

    if len(ranks) > MAX_RANKS:
        raise ValueError(f"at most {MAX_RANKS} rank provenance entries are supported")

    peer_files = list(extra_files or ())
    if not ranks and not peer_files:
        sys_name = platform.system()
        if sys_name == "Darwin":
            brand = (sh(["sysctl", "-n", "machdep.cpu.brand_string"]) or "Apple Silicon").strip()
            vendor = "apple" if "apple" in brand.lower() else "cpu"
            ranks.append({
                "schema_version": 1,
                "rank": 0,
                "gpu_index": 0,
                "vendor": vendor,
                "name": scrub_text(brand, hostname=None)[:160],
                "gpu_uuid_sha256_16": None,
                "driver_version": None,
                "sm_clock_mhz": None,
                "mem_clock_mhz": None,
                "max_sm_clock_mhz": None,
                "temp_c": None,
                "power_draw_w": None,
                "power_limit_w": None,
                "memory_used_mib": None,
                "memory_total_mib": None,
                "throttle_events": [],
                "thermal_slowdown": False,
                "source": "sysctl",
            })
        else:
            cpu = (platform.processor() or platform.machine() or "CPU").strip()
            ranks.append({
                "schema_version": 1,
                "rank": 0,
                "gpu_index": 0,
                "vendor": "cpu",
                "name": scrub_text(cpu, hostname=None)[:160],
                "gpu_uuid_sha256_16": None,
                "driver_version": None,
                "sm_clock_mhz": None,
                "mem_clock_mhz": None,
                "max_sm_clock_mhz": None,
                "temp_c": None,
                "power_draw_w": None,
                "power_limit_w": None,
                "memory_used_mib": None,
                "memory_total_mib": None,
                "throttle_events": [],
                "thermal_slowdown": False,
                "source": "platform",
            })

    for path in peer_files:
        if len(ranks) >= MAX_RANKS:
            raise ValueError(f"at most {MAX_RANKS} rank provenance entries are supported")
        raw = _read_bounded_regular(path, MAX_RANK_FILE_BYTES)
        try:
            loaded = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError, RecursionError) as e:
            raise ValueError(f"invalid JSON in --rank-provenance {path}: {e}") from None
        entries = loaded if isinstance(loaded, list) else [loaded]
        for entry in entries:
            if len(ranks) >= MAX_RANKS:
                raise ValueError(f"at most {MAX_RANKS} rank provenance entries are supported")
            ranks.append(_sanitize_peer_rank(entry, len(ranks)))

    for i, r in enumerate(ranks):
        r["rank"] = i
    return ranks


def validate_rank_entry(entry, expected_rank):
    """Validate one provenance/ranks/rank-N.json object. Returns list of errors."""
    if not isinstance(entry, dict):
        return ["rank provenance must be a JSON object"]
    errs = []
    if entry.get("schema_version") != 1 or isinstance(entry.get("schema_version"), bool):
        errs.append("rank.schema_version must be 1")
    if entry.get("rank") != expected_rank or isinstance(entry.get("rank"), bool):
        errs.append(f"rank field must equal {expected_rank}")
    gidx = entry.get("gpu_index")
    if type(gidx) is not int or not (0 <= gidx <= 1024):
        errs.append("rank.gpu_index must be a non-negative integer")
    if entry.get("vendor") not in RANK_VENDORS:
        errs.append("rank vendor must be one of: " + ", ".join(RANK_VENDORS))
    name = entry.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 200:
        errs.append("rank name must be a non-empty string")
    elif RAW_UUID_RE.search(name):
        errs.append("rank name must not contain a raw UUID")
    drv = entry.get("driver_version")
    if drv is not None:
        if not isinstance(drv, str) or len(drv) > 64 or RAW_UUID_RE.search(drv):
            errs.append("rank.driver_version must be a bounded string without raw UUIDs")
    uh = entry.get("gpu_uuid_sha256_16")
    if uh is not None and (not isinstance(uh, str) or not UUID_HASH_RE.fullmatch(uh)):
        errs.append("gpu_uuid_sha256_16 must be 16 lowercase hex chars or null")
    if "uuid" in entry or "gpu_uuid" in entry:
        errs.append("raw GPU UUID field must not be stored; use gpu_uuid_sha256_16")
    tev = entry.get("throttle_events")
    if not isinstance(tev, list) or len(tev) > 16 or not all(isinstance(e, str) and _THROTTLE_EVENT_RE.fullmatch(e) for e in tev):
        errs.append("rank.throttle_events must be a list of valid event names")
    if not isinstance(entry.get("thermal_slowdown"), bool):
        errs.append("rank.thermal_slowdown must be a boolean")
    if entry.get("source") not in RANK_SOURCES:
        errs.append("rank.source must be one of: " + ", ".join(RANK_SOURCES))
    for k, lo, hi in (
        ("sm_clock_mhz", 0, 20_000),
        ("mem_clock_mhz", 0, 50_000),
        ("max_sm_clock_mhz", 0, 20_000),
        ("temp_c", -50, 200),
        ("power_draw_w", 0, 10_000),
        ("power_limit_w", 0, 10_000),
        ("memory_used_mib", 0, 10_000_000),
        ("memory_total_mib", 0, 10_000_000),
    ):
        v = entry.get(k)
        if v is not None:
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not (lo <= v <= hi):
                errs.append(f"rank.{k} out of range")
    return errs


def expected_min_ranks(hardware_class, gpus=None):
    gpu_count = len(gpus) if isinstance(gpus, list) else 0
    mult = 1
    if isinstance(hardware_class, str):
        m = re.search(r"-(\d+)x$", hardware_class)
        if m:
            mult = max(1, int(m.group(1)))
    return max(1, gpu_count, mult)


def extract_ungraded_count(report):
    """Count ungraded scenarios (109 - graded) in a Tool-Eval JSON report without mutating it."""
    if not isinstance(report, dict):
        return 0
    scores = report.get("scores")
    if not isinstance(scores, dict):
        return 0
    outcomes = scores.get("scenario_results")
    if not isinstance(outcomes, list):
        excl = scores.get("excluded_scenarios")
        return len(excl) if isinstance(excl, list) else 0
    excluded = set()
    for outcome in outcomes:
        if not isinstance(outcome, dict):
            continue
        sid = outcome.get("scenario_id")
        if outcome.get("status") == "fail" and outcome.get("failure_kind") in _TOOL_EVAL_INFRA and isinstance(sid, str):
            excluded.add(sid)
    excl_list = scores.get("excluded_scenarios")
    if isinstance(excl_list, list):
        for sid in excl_list:
            if isinstance(sid, str) and sid in TOOL_EVAL_SCENARIOS:
                excluded.add(sid)
    return len(excluded)


def extract_ttfat_ms(think_report):
    """Extract median time-to-first-answer-token (ms) from tool-eval-think.json when emitted."""
    if not isinstance(think_report, dict):
        return None
    for container in (
        think_report,
        think_report.get("scores"),
        think_report.get("metrics"),
        think_report.get("summary"),
        think_report.get("metadata"),
    ):
        if not isinstance(container, dict):
            continue
        for key in ("ttfat_ms_median", "ttfat_ms_p50", "ttfat_ms"):
            val = container.get(key)
            if not isinstance(val, bool) and isinstance(val, (int, float)) and math.isfinite(val) and 0 <= val <= 1e7:
                return round(float(val), 3)
    scores = think_report.get("scores")
    outcomes = scores.get("scenario_results") if isinstance(scores, dict) else None
    if isinstance(outcomes, list):
        vals = []
        for outcome in outcomes:
            if not isinstance(outcome, dict):
                continue
            for key in ("ttfat_ms", "time_to_first_answer_token_ms"):
                val = outcome.get(key)
                if not isinstance(val, bool) and isinstance(val, (int, float)) and math.isfinite(val) and 0 <= val <= 1e7:
                    vals.append(float(val))
                    break
        if vals:
            return round(statistics.median(vals), 3)
    return None


def build_error_counts(csv_rows, smoothness_data=None, think_report=None, no_think_report=None):
    """Compute explicit bundle/2 error components and their sum `error_count`."""
    rows = list(csv_rows or ())
    req_err = sum(int(finite_number(r.get("requests_err")) or 0) for r in rows)
    has_csv_trunc = any(r.get("truncated_streams") not in (None, "") for r in rows)
    sm_summary = smoothness_data.get("summary") if isinstance(smoothness_data, dict) else None
    if has_csv_trunc:
        trunc = sum(int(finite_number(r.get("truncated_streams")) or 0) for r in rows)
    elif isinstance(sm_summary, dict) and type(sm_summary.get("truncated_streams")) is int:
        trunc = max(0, sm_summary["truncated_streams"])
    else:
        trunc = 0
    if (
        isinstance(smoothness_data, dict)
        and smoothness_data.get("available") is True
        and smoothness_data.get("source") == "sse_observer"
        and isinstance(sm_summary, dict)
        and type(sm_summary.get("malformed_sse_lines")) is int
    ):
        malformed = max(0, sm_summary["malformed_sse_lines"])
    else:
        malformed = 0
    ug_think = extract_ungraded_count(think_report)
    ug_no_think = extract_ungraded_count(no_think_report)
    return {
        "requests_err": req_err,
        "truncated_streams": trunc,
        "malformed_sse_lines": malformed,
        "ungraded_tool_eval_think": ug_think,
        "ungraded_tool_eval_no_think": ug_no_think,
        "error_count": req_err + trunc + malformed + ug_think + ug_no_think,
    }


def compute_division(bundle_format, disclosure, batch_parity, result, all_ranks_captured):
    """Server-side routing division resolution using verified bundle/2 evidence only.

    Returns (division, evidence_tokens). Never echoes untrusted free text.
    """
    sw = result.get("software") if isinstance(result.get("software"), dict) else {}
    launch_args = sw.get("launch_args") if isinstance(sw.get("launch_args"), list) else []
    if (
        has_pruning_token(result.get("quant"))
        or has_pruning_token(sw.get("engine_version"))
        or any(has_pruning_token(a) for a in launch_args)
        or has_pruning_token(result.get("notes"))
    ):
        return "approximate", ["pruning_token_in_metadata"]

    if bundle_format != BUNDLE_FORMAT or not isinstance(disclosure, dict):
        return "undisclosed", ["legacy_or_missing_disclosure"]

    flags = disclosure.get("pruning_flags") or []
    approx_reasons = []
    if disclosure.get("routing_exact") is False:
        approx_reasons.append("routing_exact_false")
    if isinstance(flags, list) and len(flags) > 0:
        approx_reasons.append("pruning_flags_present")
    bp_passed = batch_parity.get("passed") if isinstance(batch_parity, dict) else None
    bp_status = batch_parity.get("status") if isinstance(batch_parity, dict) else None
    if bp_passed is False or bp_status == "failed":
        approx_reasons.append("batch_parity_failed")
    if approx_reasons:
        return "approximate", approx_reasons

    sha = disclosure.get("served_weights_sha256")
    w_count = disclosure.get("weights_file_count") or 0
    weights_ok = isinstance(sha, str) and bool(SHA256_RE.fullmatch(sha)) and type(w_count) is int and w_count >= 1
    try:
        recipe_ok = validate_recipe_url(result.get("recipe_url")) is not None and disclosure.get("recipe_url") == result.get("recipe_url")
    except ValueError:
        recipe_ok = False

    missing = []
    if disclosure.get("routing_exact") is not True:
        missing.append("missing_routing_exact")
    bp_count = batch_parity.get("prompt_count") if isinstance(batch_parity, dict) else 0
    if not (bp_status == "passed" and bp_passed is True and type(bp_count) is int and bp_count >= 8):
        missing.append("missing_batch_parity_pass")
    if not weights_ok:
        missing.append("missing_weights_sha256")
    if not recipe_ok:
        missing.append("missing_recipe_url")
    if disclosure.get("setup_completeness") != "full":
        missing.append("missing_setup_full")
    if not all_ranks_captured:
        missing.append("missing_all_ranks")

    if not missing:
        return "exact", [
            "bundle_v2",
            "routing_exact_true",
            "no_pruning_flags",
            "batch_parity_passed",
            "weights_sha256_present",
            "recipe_url_present",
            "setup_full",
            "all_ranks_captured",
        ]
    return "undisclosed", missing
