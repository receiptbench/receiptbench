import base64
import io
import json
import os
import tarfile
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from .pins import BUNDLE_FORMAT
from .util import sha256_bytes

MAX_BYTES = 512 * 1024 * 1024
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


def write(files, out, key, created_at):
    pub = raw_public(key)
    manifest = {
        "format": BUNDLE_FORMAT,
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


def read(path):
    members = {}
    total = 0
    with tarfile.open(path, "r:gz") as tar:
        for m in tar:
            if not m.isfile() or m.name.startswith("/") or ".." in Path(m.name).parts:
                raise ValueError(f"unsafe entry in bundle: {m.name}")
            total += m.size
            if total > MAX_BYTES:
                raise ValueError("bundle too large")
            if m.name in members:
                raise ValueError(f"duplicate entry in bundle: {m.name}")
            members[m.name] = tar.extractfile(m).read()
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
