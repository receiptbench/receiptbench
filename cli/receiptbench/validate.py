import json
import re

from . import bundle
from .metrics import parse_csv, spread, summarize
from .pins import (BUNDLE_FORMAT, HARDWARE_CLASSES, HARNESSES, MEASURE_SECONDS, NOISE_FAIL, NOISE_FLAG,
                   QUALITY_TOLERANCE_POINTS, REPEATS, SPEC_VERSION, TOLERANCE, WORKLOADS)

SHA40 = re.compile(r"^[0-9a-f]{40}$")
MULTI_BOX = {"spark-2x", "spark-3x", "spark-4x"}
LEVELS = ("submitted", "valid", "verified", "reference")
THROUGHPUT_REPEAT_KEYS = ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks")


class Report:
    def __init__(self):
        self.checks = []

    def add(self, kind, label, ok, note=""):
        self.checks.append({"kind": kind, "label": label, "ok": bool(ok), "note": note})

    def ok(self, kind):
        return all(c["ok"] for c in self.checks if c["kind"] == kind)

    @property
    def level(self):
        if not self.ok("integrity"):
            return "rejected"
        return "valid" if self.ok("rank") else "submitted"

    def as_dict(self):
        return {"level": self.level, "checks": self.checks}


def _text(x):
    return x if isinstance(x, str) else ""


def _dict(x):
    """x if it is a dict, else an empty dict, so attacker-shaped JSON can never make .get crash."""
    return x if isinstance(x, dict) else {}


def validate_members(members, registered_keys=None):
    rep = Report()
    sig_ok, note, manifest = bundle.verify_signature(members)
    rep.add("integrity", "Bundle signature valid", sig_ok, "" if sig_ok else note)
    if not manifest:
        return rep, None
    if not isinstance(manifest, dict):
        rep.add("integrity", "manifest.json is an object", False)
        return rep, None
    rep.add("integrity", "Bundle format " + BUNDLE_FORMAT, manifest.get("format") == BUNDLE_FORMAT)
    listed = _dict(manifest.get("files", {}))
    present = set(members) - {bundle.MANIFEST, bundle.SIGNATURE}
    missing = sorted(set(listed) - present)
    extra = sorted(present - set(listed))
    bad = sorted(n for n in set(listed) & present if bundle.sha256_bytes(members[n]) != listed[n])
    problems = [p for p in (missing and "missing " + ", ".join(missing), extra and "unlisted " + ", ".join(extra), bad and "hash mismatch " + ", ".join(bad)) if p]
    rep.add("integrity", "Every file matches the manifest", not problems, "; ".join(problems))
    if registered_keys is not None:
        rep.add("integrity", "Signing key registered to the submitter", manifest["signer_key_id"] in registered_keys)
    try:
        result = json.loads(members["result.json"])
    except (KeyError, ValueError):
        rep.add("integrity", "result.json readable", False)
        return rep, None
    if not isinstance(result, dict):
        rep.add("integrity", "result.json is an object", False)
        return rep, None
    rep.add("integrity", "result.json readable", True)
    rep.add("integrity", "Signer key recorded in result", result.get("signer_key_id") == manifest.get("signer_key_id"))
    check_rank(rep, result, members)
    return rep, result


def check_rank(rep, r, members):
    def add(label, ok, note=""):
        rep.add("rank", label, ok, note)

    add(
        "Full Certified run, not a dry or quick run",
        not r.get("dry_run") and not r.get("quick"),
        "dry runs and --quick checks never rank" if (r.get("dry_run") or r.get("quick")) else "",
    )
    add("Spec version " + SPEC_VERSION, r.get("spec_version") == SPEC_VERSION)
    for name, pin in HARNESSES.items():
        h = _dict(_dict(r.get("harnesses", {})).get(name, {}))
        add(f"Official {name} at pinned commit", h.get("head") == pin["commit"] and h.get("clean"), f"expected {pin['commit'][:12]}")
    add("Model pinned to a commit revision", bool(SHA40.match(_text(r.get("model_revision")))))
    hw = _dict(r.get("hardware", {}))
    add("Hardware class recognized", hw.get("hardware_class") in HARDWARE_CLASSES)
    add("Cooling declared", bool(_text(hw.get("cooling")).strip()), "the only field you type by hand")
    if hw.get("hardware_class") in MULTI_BOX:
        add("Cable declared for a multi-box rig", bool(_text(hw.get("cable")).strip()))
    raw = [v for n, v in members.items() if n.startswith("raw/") and n.endswith(".csv")]
    rows = [row for text in raw for row in parse_csv(text.decode())]
    s = summarize(rows)
    m = _dict(r.get("metrics", {}))
    add(f"{REPEATS}+ repeats", s["repeats"] >= REPEATS, f"found {s['repeats']}")
    min_w = s.get("min_window_s")
    add(
        f"Measurement window >= {MEASURE_SECONDS}s",
        min_w is not None and min_w >= MEASURE_SECONDS,
        f"found {min_w:g}s" if min_w is not None else "missing window_s",
    )
    add("Zero request errors", bool(rows) and s["error_count"] == 0, f"{s['error_count']} errors" if rows else "no raw CSV")
    add("Draftable and adversarial both ran", all(w in s["workloads"] for w in WORKLOADS))
    drift = [k for k in TOLERANCE if not _close(s.get(k), m.get(k))]
    add("Metrics recomputed from raw CSV match", bool(rows) and not drift, ", ".join(drift))
    worst = max((spread(s["repeat_values"].get(k) or []) for k in THROUGHPUT_REPEAT_KEYS), default=0.0)
    add("Throughput repeat noise under 10%", worst <= NOISE_FAIL, f"worst {worst:.1%}" + (", flagged over 5%" if worst > NOISE_FLAG else ""))
    sources = [t for t in s["token_sources"] if t]
    add("Tokens from the API usage field", bool(sources) and all("usage" in t for t in sources), ", ".join(sources))
    retok = _dict(r.get("retokenized", {}))
    add("Tokens re-counted on the client, matched", retok.get("match") is True, retok.get("reason", "") if isinstance(retok.get("reason", ""), str) else "")
    add("Tool-eval Hard Mode ran, thinking on and off", all(f"raw/tool-eval-{k}.json" in members for k in ("think", "no_think")))
    p = _dict(r.get("provenance", {}))
    add("Idle-port proof captured", bool(_dict(_dict(p.get("idle", {})).get("listening", {})).get("available")))
    hw_cls = str(hw.get("hardware_class") or "")
    sys_os = str(_dict(hw.get("system", {})).get("os") or "").lower()
    is_nvidia_class = hw_cls.startswith(("spark-", "rtx-", "h100", "l40s"))
    if is_nvidia_class:
        add("GPU clock snapshots before and after", bool(_dict(p.get("clocks_before", {})).get("available") and _dict(p.get("clocks_after", {})).get("available")))
        if sys_os != "windows":
            k = _dict(p.get("kernel_errors", {}))
            lines = k.get("lines") if isinstance(k.get("lines"), list) else []
            add("Kernel error log empty", bool(k.get("available")) and not lines, (k.get("reason") if isinstance(k.get("reason"), str) else "") or f"{len(lines)} lines")
    add("Weights hashed", bool(_dict(p.get("weights", {})).get("files")))


def _close(a, b, rel=0.005):
    if a is None or b is None:
        return False
    return abs(a - b) <= rel * max(abs(a), 1e-9)


def compare(original, rerun):
    rep = Report()
    same = lambda a, b: (a or "").strip().lower() == (b or "").strip().lower()
    rep.add("integrity", "Verifier is not the submitter", not same(original.get("submitter"), rerun.get("submitter")), "nobody verifies their own runs")
    rep.add("integrity", "Verifier key differs from the submitter key", original.get("signer_key_id") != rerun.get("signer_key_id"))
    rep.add("integrity", "Same model revision", original.get("model_revision") == rerun.get("model_revision"))
    rep.add("integrity", "Same hardware class", original.get("hardware", {}).get("hardware_class") == rerun.get("hardware", {}).get("hardware_class"))
    a, b = original.get("metrics", {}), rerun.get("metrics", {})
    for key, tol in TOLERANCE.items():
        if not a.get(key):
            continue
        delta = abs((b.get(key) or 0) - a[key]) / a[key]
        rep.add("rank", f"{key} within {tol:.0%}", delta <= tol, f"off by {delta:.1%}")
    if a.get("quality_score") is not None:
        d = abs((b.get("quality_score") or 0) - a["quality_score"])
        rep.add("rank", f"quality within {QUALITY_TOLERANCE_POINTS} points", d <= QUALITY_TOLERANCE_POINTS, f"off by {d:.2f}")
    return rep


def check_dataset_rows(rows):
    problems = []
    for r in rows:
        rid = r.get("run_id", "?")
        sub = (r.get("submitter") or "").strip().lower()
        level = r.get("cert_level")
        if level not in LEVELS:
            problems.append(f"{rid}: unknown cert_level {level!r}")
        independent = 0
        for v in r.get("verifications", []):
            who = (v.get("verifier") or "").strip().lower()
            if who == sub or (v.get("signer_key_id") and v.get("signer_key_id") == r.get("signer_key_id")):
                problems.append(f"{rid}: {v.get('verifier')} cannot verify their own run")
            elif v.get("result") == "pass":
                independent += 1
        if level in ("verified", "reference") and not independent:
            problems.append(f"{rid}: {level} needs a passing re-run by someone else")
    return problems
