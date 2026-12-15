"""Read bounded model metadata. Only process arguments and pinned cache IDs can select files."""
import json
import os
from pathlib import Path
import re
import stat
import struct

from .lineage import MAX_BASES, valid_repo


_SHA = re.compile(r"[0-9a-fA-F]{40}")
_CONFIG_BYTES = 256 * 1024
_GGUF_SCALAR_SIZES = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}


def _redirect(info):
    return stat.S_ISLNK(info.st_mode) or (
        os.name == "nt" and info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def _regular_file(path):
    """Reject redirects and special files, except HF snapshot links to this repo's blobs."""
    if not path.is_absolute() or len(path.parts) > 64 or ".." in path.parts or str(path).startswith(("//", "\\\\")):
        return None
    if os.name == "nt" and any(":" in part for part in path.parts[1:]):
        return None
    # Check from root down, before following a symlink or Windows junction.
    for parent in reversed(path.parents[:-1]):
        info = parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or _redirect(info):
            return None
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode):
        snapshot = next((p for p in path.parents if _SHA.fullmatch(p.name) and p.parent.name == "snapshots"), None)
        if not snapshot or not snapshot.parent.parent.name.startswith("models--"):
            return None
        blobs = snapshot.parent.parent / "blobs"
        target = Path(os.path.normpath(path.parent / path.readlink()))
        if target.parent != blobs or not re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", target.name):
            return None
        folder = blobs.lstat()
        if not stat.S_ISDIR(folder.st_mode) or _redirect(folder):
            return None
        path, info = target, target.lstat()
    if stat.S_ISREG(info.st_mode) and not _redirect(info):
        return path
    return None


def _config_bases(directory):
    bases = []
    for name in ("config.json", "adapter_config.json"):
        try:
            path = _regular_file(directory / name)
            if not path:
                continue
            with path.open("rb") as f:
                raw = f.read(_CONFIG_BYTES + 1)
            if len(raw) > _CONFIG_BYTES:
                continue
            data = json.loads(raw)
        except (OSError, ValueError, RecursionError):
            continue
        if not isinstance(data, dict):
            continue
        # Metadata strings are identifiers only. Never open a path mentioned in a config.
        for key in ("base_model_name_or_path", "base_model", "_name_or_path"):
            values = data.get(key)
            if isinstance(values, list) and (len(values) > MAX_BASES or not all(map(valid_repo, values))):
                return []
            values = values if isinstance(values, list) else [values]
            for value in values:
                if valid_repo(value) and value not in bases:
                    bases.append(value)
                    if len(bases) > MAX_BASES:
                        return []
    return bases


def cached_lineage_bases(repo, revision):
    """Read only the requested commit's local Hub config. Never resolve HEAD or download."""
    if not valid_repo(repo) or not isinstance(revision, str) or not _SHA.fullmatch(revision):
        return []
    try:
        cache = os.environ.get("HF_HUB_CACHE") or os.environ.get("HUGGINGFACE_HUB_CACHE")
        if not cache:
            home = os.environ.get("HF_HOME")
            if not home:
                home = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "huggingface"
            cache = Path(home) / "hub"
        root = Path(cache).expanduser() / ("models--" + repo.replace("/", "--"))
        return _config_bases(root / "snapshots" / revision.lower())
    except (OSError, RuntimeError, ValueError):
        return []


def _gguf_header(f):
    """Collect quant and explicit base repo URLs in one pass without reading tensors."""
    file_type = None
    bases = {}
    count = None

    remaining = 4 * 1024 * 1024

    def take(n):
        nonlocal remaining
        remaining -= n
        if remaining < 0:
            raise ValueError("GGUF metadata limit")
        data = f.read(n)
        if len(data) != n:
            raise ValueError("short GGUF header")
        return data

    def string():
        size, = struct.unpack("<Q", take(8))
        if size > 512:
            raise ValueError("oversize GGUF key or URL")
        return take(size).decode("utf-8")

    try:
        if take(4) != b"GGUF":
            return None, []
        version, _, n_kv = struct.unpack("<IQQ", take(20))
        if version not in (2, 3) or n_kv > 2048:
            return None, []
        for _ in range(n_kv):
            key = string()
            kind, = struct.unpack("<I", take(4))
            if key == "general.file_type" and kind == 4:
                file_type, = struct.unpack("<I", take(4))
            elif key == "general.base_model.count" and kind == 4:
                count, = struct.unpack("<I", take(4))
            elif (match := re.fullmatch(r"general\.base_model\.(\d+)\.(?:repo_url|url)", key)) and kind == 8:
                index = int(match[1])
                url = re.fullmatch(r"https://huggingface\.co/([^/]+/[^/]+)/?", string())
                choices = bases.setdefault(index, set())
                if url and valid_repo(url[1]):
                    choices.add(url[1])
            elif kind in _GGUF_SCALAR_SIZES:
                take(_GGUF_SCALAR_SIZES[kind])
            elif kind == 8:
                take(struct.unpack("<Q", take(8))[0])
            elif kind == 9:
                element, length = struct.unpack("<IQ", take(12))
                if element in _GGUF_SCALAR_SIZES:
                    take(length * _GGUF_SCALAR_SIZES[element])
                elif element == 8 and length <= 4096:
                    for _ in range(length):
                        take(struct.unpack("<Q", take(8))[0])
                elif element == 8 and key.startswith("tokenizer."):
                    # Large tokenizer arrays follow the general metadata.
                    break
                else:
                    return file_type, []
            else:
                return file_type, []
    except (OSError, ValueError, struct.error):
        return file_type, []
    # Do not promote a partial list of a merge's bases to a single candidate.
    expected = count if count is not None else len(bases)
    if expected > MAX_BASES or set(bases) != set(range(expected)) or any(len(b) != 1 for b in bases.values()):
        return file_type, []
    return file_type, list(dict.fromkeys(next(iter(bases[i])) for i in range(expected)))


def local_model_metadata(model_path, *, explicit_gguf=False):
    """Return (GGUF file type or None, candidate repos) for the primary model path."""
    try:
        path = Path(model_path)
        if explicit_gguf:
            # The existing read_gguf_quant API also accepts relative paths and
            # extensionless files. Never resolve a server's path against our CWD.
            path = path.absolute()
        elif path.suffix.lower() != ".gguf":
            return None, _config_bases(path)
        file = _regular_file(path)
        if file:
            with file.open("rb") as f:
                return _gguf_header(f)
    except (OSError, ValueError, TypeError):
        pass
    return None, []
