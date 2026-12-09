import hashlib
import shutil
import subprocess


def sh(cmd, timeout=30, cwd=None):
    if shutil.which(cmd[0]) is None:
        return None
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return p.stdout if p.returncode == 0 else None


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()
