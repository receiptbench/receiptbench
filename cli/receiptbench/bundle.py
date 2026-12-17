import base64
import io
import json
import os
import re
import tarfile
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from .pins import BUNDLE_FORMAT
from .util import sha256_bytes

MAX_BYTES = 100 * 1024 * 1024
MAX_MEMBERS = 64
KIB = 1024
MIB = 1024 * 1024
# Allowed entry names and their uncompressed size caps (B3).
NAME_CAPS = [
    (re.compile(r"^manifest\.json$"), 64 * KIB),
    (re.compile(r"^manifest\.sig$"), 4 * KIB),
    (re.compile(r"^result\.json$"), 64 * KIB),
    (re.compile(r"^disclosure\.json$"), 32 * KIB),
    (re.compile(r"^probes/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.json$"), 256 * KIB),
    (re.compile(r"^provenance/ranks/rank-(?:[0-9]|1[0-5])\.json$"), 32 * KIB),
    (re.compile(r"^provenance/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.json$"), 256 * KIB),
    (re.compile(r"^raw/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.csv$"), 5 * MIB),
    (re.compile(r"^raw/tool-eval-(?:think|no_think)\.json$"), 20 * MIB),
]
MANIFEST = "manifest.json"
SIGNATURE = "manifest.sig"


def key_path():
    return Path(os.environ.get("RECEIPTBENCH_KEY", Path.home() / ".config" / "receiptbench" / "signing_key.pem"))


def keygen(path=None):
    path = Path(path or key_path())
    if path.exists():
        return load_key(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    key = Ed25519PrivateKey.generate()
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(pem)
    return key


def load_key(path=None):
    return serialization.load_pem_private_key(Path(path or key_path()).read_bytes(), password=None)


def raw_public(key):
    return key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def key_id(public_raw):
    return "ed25519:" + sha256_bytes(public_raw)[:16]


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def write(files, out, key, created_at, bundle_format=BUNDLE_FORMAT):
    pub = raw_public(key)
    manifest = {
        "format": bundle_format,
        "created_at": created_at,
        "signer_key_id": key_id(pub),
        "public_key": base64.b64encode(pub).decode(),
        "files": {name: sha256_bytes(data) for name, data in sorted(files.items())},
    }
    body = canonical(manifest)
    entries = dict(files, **{MANIFEST: body, SIGNATURE: base64.b64encode(key.sign(body))})
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(out, "w:gz") as tar:
        for name in sorted(entries):
            info = tarfile.TarInfo(name)
            info.size = len(entries[name])
            info.mode = 0o644
            tar.addfile(info, io.BytesIO(entries[name]))
    return manifest


def _cap_for(name):
    for pat, cap in NAME_CAPS:
        if pat.match(name):
            return cap
    return None


def read(path):
    """Read a bundle in memory. Stops at the first unsafe or oversized entry (B3).

    Rejects: non-regular entries (links, devices, directories), absolute paths, drive letters,
    backslashes, any ".." component, names outside the allowlist, duplicate names, more than
    MAX_MEMBERS entries, entries over their per-type cap, and more than MAX_BYTES uncompressed.
    """
    members = {}
    total = 0
    count = 0
    with tarfile.open(path, "r:gz") as tar:
        for m in tar:
            count += 1
            if count > MAX_MEMBERS:
                raise ValueError("bundle has more than " + str(MAX_MEMBERS) + " entries")
            name = m.name
            if not m.isfile():
                raise ValueError("bundle entry is not a regular file: " + repr(name[:120]))
            if name.startswith("/") or "\\" in name or re.match(r"^[A-Za-z]:", name) or ".." in name.split("/"):
                raise ValueError("unsafe entry in bundle: " + repr(name[:120]))
            cap = _cap_for(name)
            if cap is None:
                raise ValueError("unexpected entry in bundle: " + repr(name[:120]))
            if m.size < 0 or m.size > cap:
                raise ValueError("bundle entry too large: " + name + " (" + str(m.size) + " bytes, limit " + str(cap) + ")")
            total += m.size
            if total > MAX_BYTES:
                raise ValueError("bundle too large")
            if name in members:
                raise ValueError("duplicate entry in bundle: " + name)
            f = tar.extractfile(m)
            data = f.read(cap + 1) if f else b""
            if len(data) != m.size:
                raise ValueError("bundle entry size does not match its header: " + name)
            members[name] = data
    return members


def verify_signature(members):
    body, sig = members.get(MANIFEST), members.get(SIGNATURE)
    if body is None or sig is None:
        return False, "manifest or signature missing", None
    try:
        manifest = json.loads(body)
        pub = base64.b64decode(manifest["public_key"])
        Ed25519PublicKey.from_public_bytes(pub).verify(base64.b64decode(sig), body)
    except InvalidSignature:
        return False, "signature does not match the manifest", None
    except (ValueError, KeyError, TypeError) as e:
        return False, f"manifest unreadable: {e}", None
    if manifest.get("signer_key_id") != key_id(pub):
        return False, "signer_key_id does not match the public key", None
    return True, manifest["signer_key_id"], manifest
