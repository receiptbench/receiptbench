"""Scrub host-identifying data before anything goes into a bundle.

Bundles are public. They must not carry hostnames, MAC addresses, interface GUIDs,
home directory names, full process paths, or secrets passed on an engine command line.
"""
import os
import platform
import re

R = "<redacted>"
MAC = re.compile(r"\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b")
UUID = re.compile(r"\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\b")
GUID = re.compile(r"\b(?:[0-9A-Fa-f]{4}:){3}[0-9A-Fa-f]{4}\b")
HEXID = re.compile(r"\b0x[0-9A-Fa-f]{12,}\b")
HOME = re.compile(r"(?:/home/|/Users/|[A-Za-z]:\\Users\\)[^/\\\s'\"=]+")
SECRET_NAME = re.compile(r"(api[-_]?key|token|secret|passw(or)?d|auth|credential|bearer)", re.I)
PREFIXED = re.compile(r"^(hf_|sk-|sk_|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|AKIA|AIza|glpat-)[A-Za-z0-9_\-]{8,}$")
LONG = re.compile(r"^[A-Za-z0-9_\-]{32,}$")


def _hosts(hostname=None):
    h = platform.node() if hostname is None else hostname
    out = [x for x in {h, h.split(".")[0]} if x and len(x) >= 3]
    return sorted(out, key=len, reverse=True)


def scrub_text(s, hostname=None):
    if not s:
        return s
    s = MAC.sub(R, s)
    s = UUID.sub(R, s)
    s = GUID.sub(R, s)
    s = HEXID.sub(R, s)
    s = HOME.sub("~", s)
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


def redact_args(args, hostname=None):
    """Redact secret flag values, token-like values and home paths in an engine command line."""
    out = []
    hide_next = False
    for a in args or []:
        a = str(a)
        if hide_next and not a.startswith("-"):
            out.append(R)
            hide_next = False
            continue
        hide_next = False
        if "=" in a:
            name, value = a.split("=", 1)
            if SECRET_NAME.search(name) or looks_secret(value):
                out.append(name + "=" + R)
                continue
        elif a.startswith("-") and SECRET_NAME.search(a):
            out.append(a)
            hide_next = True
            continue
        elif looks_secret(a):
            out.append(R)
            continue
        out.append(scrub_text(a, hostname))
    return out


def kernel_line(line, hostname=None):
    """journalctl short-iso lines are 'TIME HOST kernel: ...'. Drop the host field, then scrub."""
    m = re.match(r"^(\S+)\s+\S+\s+(kernel(\[\d+\])?:.*)$", line)
    if m:
        line = m.group(1) + " " + m.group(2)
    return scrub_text(line, hostname)


def process_name(name):
    name = (name or "").strip().replace("\\", "/")
    return os.path.basename(name) or name
