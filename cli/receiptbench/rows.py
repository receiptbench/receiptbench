"""Build a runs.jsonl row from an allowlist of result.json fields, with type, range and length checks.

A submitter signs their own bundle, so every field in result.json is attacker-controlled. The row the
bot publishes must only contain known fields of the right type, and never verification claims.
"""
import json
import math
import re
from datetime import datetime

from . import disclosure, lineage
from .pins import BUNDLE_FORMAT, ENGINES, FIDELITY_TIERS, HARDWARE_CLASSES, START_STATES

MAX_RESULT_BYTES = 64 * 1024
MAX_NOTES = 1000
MAX_STR = 200
MAX_SHORT = 100
MAX_ARGS = 64
MAX_LIST = 16
MAX_REPEATS = 50

RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
SUBMITTER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9])?$")
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$")
SHA40 = re.compile(r"^[0-9a-f]{40}$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
KEY_ID = re.compile(r"^ed25519:[0-9a-f]{16}$")
REPO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9._-]{1,96}$")
RECIPE_URL = re.compile(r"^https://[A-Za-z0-9][A-Za-z0-9.-]{0,120}(?:/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]*)?$")
QUANT = re.compile(r"^[A-Za-z0-9._+-]{1,32}$")
UUID4 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
TEST_RUN_ID = re.compile(r"^test-[A-Za-z0-9][A-Za-z0-9._-]{0,94}$")
VERSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.+_-]{0,31}$")
SPEC = ("none", "ngram", "draft", "eagle", "mtp")
METRIC_KEYS = ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "quality_score")
OPTIONAL_METRIC_BOUNDS = {
    "fidelity_nll": (0.0, 50.0),
    "prefill_32k_toks": (0.0, 1e7),
    "cold_32k_ttft_ms": (0.0, 1e7),
    "replay_32k_ttft_ms": (0.0, 1e7),
    "replay_32k_speedup_x": (0.0, 1e6),
    "ttft_p95_ms": (0.0, 1e7),
    "itl_chunk_p99_c1_ms": (0.0, 1e7),
    "itl_chunk_p95_c8_ms": (0.0, 1e7),
    "staggered_c4_max_gap_ms": (0.0, 1e7),
    "replay_reuse_ratio": (0.0, 1.0001),
    "ttfat_ms": (0.0, 1e7),
}
ERROR_COMPONENT_KEYS = (
    "requests_err",
    "truncated_streams",
    "malformed_sse_lines",
    "ungraded_tool_eval_think",
    "ungraded_tool_eval_no_think",
)
BUNDLE2_METRIC_KEYS = frozenset({
    "ttft_p95_ms",
    "itl_chunk_p99_c1_ms",
    "itl_chunk_p95_c8_ms",
    "staggered_c4_max_gap_ms",
    "replay_reuse_ratio",
    "replay_parity_match",
    "ttfat_ms",
    *ERROR_COMPONENT_KEYS,
})
REPEAT_KEYS = ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50")
HARNESS_NAMES = ("sparklab", "tool-eval-bench")


class RowError(ValueError):
    pass


def _bad(field, why):
    raise RowError(field + " " + why)


def _str(v, field, max_len=MAX_STR, pattern=None, required=True):
    if v is None and not required:
        return None
    if not isinstance(v, str):
        _bad(field, "must be text")
    if len(v) > max_len:
        _bad(field, "is longer than " + str(max_len) + " characters")
    if any(ord(c) < 32 and c not in "\n\t" for c in v) or any(0x7F <= ord(c) <= 0x9F for c in v):
        _bad(field, "contains control characters")
    if pattern and not pattern.fullmatch(v):
        _bad(field, "has an unexpected format")
    return v


def _text(v, field, max_len=MAX_STR):
    """Declared free text (GPU names, kernel, engine version): printable ASCII only, scrubbed."""
    s = _str(v, field, max_len)
    if any(ord(c) < 32 or ord(c) > 126 for c in s):
        _bad(field, "must be printable ASCII")
    from .redact import scrub_text
    return scrub_text(s)


def run_id_ok(run_id, test_dataset):
    """uuid4 everywhere; test-* ids only on a test dataset."""
    if not isinstance(run_id, str):
        return False
    return bool(UUID4.fullmatch(run_id)) or (test_dataset and bool(TEST_RUN_ID.fullmatch(run_id)))


def raw_hashes(members):
    """sha256 of every raw data file, so copied data can be recognised (B1).

    For CSV files a second entry "parsed:<name>" holds the hash of the parsed rows (columns sorted, line endings
    and quoting ignored), so the same data saved with different formatting is still recognised as a copy.
    """
    import csv
    import io
    from .util import sha256_bytes
    out = {n: sha256_bytes(v) for n, v in sorted(members.items()) if n.startswith("raw/")}
    for n, v in sorted(members.items()):
        if n.startswith("raw/") and n.endswith(".csv"):
            try:
                text = v.decode("utf-8-sig")
                table = list(csv.reader(io.StringIO(text, newline="")))
            except (UnicodeDecodeError, csv.Error):
                continue
            table = [row for row in table if any(c.strip() for c in row)]
            if not table:
                continue
            header = table[0]
            order = sorted(range(len(header)), key=lambda i: header[i])
            canon = [[row[i] if i < len(row) else "" for i in order] for row in table]
            # Row order does not matter either: sort the data rows (the header stays first).
            canon = canon[:1] + sorted(canon[1:])
            out["parsed:" + n] = sha256_bytes(json.dumps(canon, ensure_ascii=False, separators=(",", ":")).encode())
    return out


def _num(v, field, lo=0.0, hi=1e9, integer=False, required=False):
    if v is None and not required:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        _bad(field, "must be a number")
    if isinstance(v, float) and not math.isfinite(v):
        _bad(field, "must be finite")
    if integer and not isinstance(v, int):
        _bad(field, "must be a whole number")
    if not lo <= v <= hi:
        _bad(field, "is out of range")
    return v


def _iso(v, field):
    s = _str(v, field, 40, ISO)
    try:
        datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        _bad(field, "is not a valid date")
    return s


def _enum(v, field, allowed):
    if v not in allowed:
        _bad(field, "is not one of: " + ", ".join(allowed))
    return v


def _obj(v, field):
    if not isinstance(v, dict):
        _bad(field, "must be an object")
    return v


def _str_list(v, field, max_items, max_len=MAX_STR):
    if v is None:
        return None
    if not isinstance(v, list) or len(v) > max_items:
        _bad(field, "must be a list of at most " + str(max_items) + " items")
    return [_str(x, field + "[]", max_len) for x in v]


def _launch_args(args):
    return _str_list(args, "software.launch_args", MAX_ARGS, 300)


def _gpu_inventory(names):
    names = _str_list(names, "hardware.gpus", MAX_LIST)
    return None if names is None else [_text(name, "hardware.gpus[]") for name in names]


def check_result_size(members):
    data = members.get("result.json")
    if data is not None and len(data) > MAX_RESULT_BYTES:
        raise RowError("result.json is larger than " + str(MAX_RESULT_BYTES // 1024) + " KiB")


def validate_run_metadata(
    *,
    model_repo,
    model_revision,
    quant,
    engine,
    hardware_class,
    submitter="",
    context_window=None,
    draft_model_repo=None,
    draft_model_revision=None,
    recipe_url=None,
    parallelism=None,
    interconnect=None,
    cable=None,
    engine_version=None,
    launch_args=None,
    gpus=None,
    spec_decoding="none",
    clock_cap_mhz=None,
    ambient_c=None,
    wall_watts=None,
    wall_watts_idle=None,
    start_state=None,
    fidelity_tier=None,
):
    """Validate CLI inputs against the exact same rules build_row() enforces in the submission bot."""
    _str(model_repo, "model_repo", 193, REPO)
    _str(model_revision, "model_revision", 40, SHA40)
    try:
        _str(quant, "quant", 32, QUANT)
    except RowError as e:
        raise RowError(f"{e} (use 1-32 chars of A-Za-z0-9._+- with no spaces, e.g. EXL3-4bpw or Q4_K_M)") from None
    if submitter:
        _str(submitter, "submitter", 96, SUBMITTER)
    if context_window is not None:
        _num(context_window, "context_window", 1, 100_000_000, integer=True)
    if draft_model_repo:
        _str(draft_model_repo, "draft_model_repo", 193, REPO)
    if draft_model_revision:
        _str(draft_model_revision, "draft_model_revision", 40, SHA40)
    if recipe_url:
        try:
            _str(recipe_url, "recipe_url", 300, RECIPE_URL)
        except RowError as e:
            raise RowError(f"{e} (must be an https:// URL up to 300 chars)") from None
    _enum(hardware_class, "hardware.hardware_class", tuple(HARDWARE_CLASSES))
    _gpu_inventory(gpus)
    for k, val in (("parallelism", parallelism), ("interconnect", interconnect), ("cable", cable)):
        if val not in (None, ""):
            _text(val, "hardware." + k)
    if clock_cap_mhz is not None:
        _num(clock_cap_mhz, "hardware.clock_cap_mhz", 0, 10000)
    if ambient_c is not None:
        _num(ambient_c, "hardware.ambient_c", -100, 100)
    if wall_watts is not None:
        _num(wall_watts, "hardware.wall_watts", 0.1, 50000)
    if wall_watts_idle is not None:
        _num(wall_watts_idle, "hardware.wall_watts_idle", 0.1, 50000)
    if start_state not in (None, ""):
        _enum(start_state, "hardware.start_state", START_STATES)
    _enum(engine, "software.engine", ENGINES)
    _launch_args(launch_args)
    if engine_version not in (None, ""):
        _text(engine_version, "software.engine_version", MAX_SHORT)
    if spec_decoding is not None:
        _enum(spec_decoding, "software.spec_decoding", SPEC)
    if fidelity_tier is not None:
        _enum(fidelity_tier, "fidelity_tier", FIDELITY_TIERS)


def build_row(result, name, sha, pr_num, author, accepted_at):
    """Return a clean row, or raise RowError with the reason."""
    r = _obj(result, "result.json")
    row = {
        "run_id": _str(r.get("run_id"), "run_id", 100, RUN_ID),
        "submitter": _str(author, "submitter", 96, SUBMITTER),
        "submitted_at": _iso(r.get("submitted_at"), "submitted_at"),
        "spec_version": _str(r.get("spec_version"), "spec_version", 32, VERSION),
        "harness_version": _str(r.get("harness_version"), "harness_version", 32, VERSION),
        "model_repo": _str(r.get("model_repo"), "model_repo", 193, REPO),
        "model_revision": _str(r.get("model_revision"), "model_revision", 40, SHA40),
        "quant": _str(r.get("quant"), "quant", 32, QUANT),
    }
    if "model_lineage" in r:
        try:
            row["model_lineage"] = lineage.checked(r)
        except ValueError as e:
            _bad("model_lineage", str(e))
    if r.get("signer_key_id") is not None:
        row["signer_key_id"] = _str(r.get("signer_key_id"), "signer_key_id", 32, KEY_ID)
    if r.get("cli_version") is not None:
        row["cli_version"] = _str(r.get("cli_version"), "cli_version", 32, VERSION)
    cw = _num(r.get("context_window"), "context_window", 1, 100_000_000, integer=True)
    if cw is not None:
        row["context_window"] = cw
    for k in ("draft_model_repo",):
        if r.get(k):
            row[k] = _str(r.get(k), k, 193, REPO)
    if r.get("draft_model_revision"):
        row["draft_model_revision"] = _str(r.get("draft_model_revision"), "draft_model_revision", 40, SHA40)
    if r.get("recipe_url"):
        row["recipe_url"] = _str(r.get("recipe_url"), "recipe_url", 300, RECIPE_URL)
    if r.get("fidelity_tier") is not None:
        row["fidelity_tier"] = _enum(r.get("fidelity_tier"), "fidelity_tier", FIDELITY_TIERS)

    hw_in = _obj(r.get("hardware"), "hardware")
    hw = {"hardware_class": _enum(hw_in.get("hardware_class"), "hardware.hardware_class", tuple(HARDWARE_CLASSES))}
    for k in ("parallelism", "interconnect", "cable", "kernel", "driver_cuda"):
        if hw_in.get(k) not in (None, ""):
            hw[k] = _text(hw_in.get(k), "hardware." + k)
    for k, lo, hi in (
        ("clock_cap_mhz", 0, 10000),
        ("power_limit_w", 0, 10000),
        ("ambient_c", -100, 100),
        ("wall_watts", 0.1, 50000),
        ("wall_watts_idle", 0.1, 50000),
    ):
        v = _num(hw_in.get(k), "hardware." + k, lo, hi)
        if v is not None:
            hw[k] = v
    if hw_in.get("start_state") not in (None, ""):
        hw["start_state"] = _enum(hw_in.get("start_state"), "hardware.start_state", START_STATES)
    gpus = _gpu_inventory(hw_in.get("gpus"))
    if gpus is not None:
        hw["gpus"] = gpus
    row["hardware"] = hw

    sw_in = _obj(r.get("software"), "software")
    sw = {"engine": _enum(sw_in.get("engine"), "software.engine", ENGINES)}
    if sw_in.get("engine_version") not in (None, ""):
        sw["engine_version"] = _text(sw_in.get("engine_version"), "software.engine_version", MAX_SHORT)
    if sw_in.get("stack_hash"):
        sw["stack_hash"] = _str(sw_in.get("stack_hash"), "software.stack_hash", 64, SHA256)
    if sw_in.get("spec_decoding") is not None:
        sw["spec_decoding"] = _enum(sw_in.get("spec_decoding"), "software.spec_decoding", SPEC)
    args = _launch_args(sw_in.get("launch_args"))
    if args is not None:
        from .redact import redact_args
        # Re-apply the launch_args allowlist on the bot side: the bundle may come from an old CLI.
        sw["launch_args"] = redact_args(args, hostname="")
    row["software"] = sw

    m_in = _obj(r.get("metrics"), "metrics")
    metrics = {}
    for k in METRIC_KEYS:
        v = _num(m_in.get(k), "metrics." + k, 0, 100 if k == "quality_score" else 1e7)
        if v is not None:
            metrics[k] = v
    for k, (lo, hi) in OPTIONAL_METRIC_BOUNDS.items():
        v = _num(m_in.get(k), "metrics." + k, lo, hi)
        if v is not None:
            metrics[k] = v
    for k, hi in (("repeats", 1000), ("error_count", 1_000_000), *((ek, 1_000_000) for ek in ERROR_COMPONENT_KEYS)):
        v = _num(m_in.get(k), "metrics." + k, 0, hi, integer=True)
        if v is not None:
            metrics[k] = v
    rpm = m_in.get("replay_parity_match")
    if rpm is not None:
        if not isinstance(rpm, bool):
            _bad("metrics.replay_parity_match", "must be a boolean")
        metrics["replay_parity_match"] = rpm
    scores = m_in.get("tool_eval_hard_score")
    if isinstance(scores, dict):
        metrics["tool_eval_hard_score"] = {
            mode: _num(scores[mode], "metrics.tool_eval_hard_score." + mode, 0, 100)
            for mode in ("think", "no_think") if mode in scores
        }
    row["metrics"] = metrics

    rv_in = r.get("repeat_values")
    if rv_in is not None:
        rv_in = _obj(rv_in, "repeat_values")
        rv = {}
        for k in REPEAT_KEYS:
            v = rv_in.get(k)
            if v is None:
                continue
            if not isinstance(v, list) or len(v) > MAX_REPEATS:
                _bad("repeat_values." + k, "must be a list of at most " + str(MAX_REPEATS) + " numbers")
            rv[k] = [_num(x, "repeat_values." + k, 0, 1e7, required=True) for x in v]
        row["repeat_values"] = rv

    h_in = r.get("harnesses")
    if h_in is not None:
        h_in = _obj(h_in, "harnesses")
        hs = {}
        for n in HARNESS_NAMES:
            h = h_in.get(n)
            if isinstance(h, dict) and h.get("head") is not None:
                hs[n] = {"head": _str(h.get("head"), "harnesses." + n + ".head", 40, SHA40)}
                if isinstance(h.get("clean"), bool):
                    hs[n]["clean"] = h["clean"]
        row["harnesses"] = hs

    # The bot sets cert_level and verified bundle/2 fields after its acceptance checks.
    # Never copy cert_level, verifications, division, disclosure, or full provenance from result.json.
    row["bundle_path"] = name
    row["bundle_sha256"] = sha
    row["pr"] = pr_num
    row["accepted_at"] = accepted_at
    return row


def _read_member_obj(members, name):
    try:
        obj = json.loads(members[name])
    except (KeyError, ValueError, RecursionError, UnicodeDecodeError):
        return None
    return obj if isinstance(obj, dict) else None


def _opt_num(val, lo, hi, integer=False):
    if val is None or isinstance(val, bool):
        return None
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        return None
    if integer and not isinstance(val, int):
        return None
    return val if lo <= val <= hi else None


_RANK_NAME_RE = re.compile(r"^provenance/ranks/rank-([0-9]|1[0-5])\.json$")


def attach_bundle2_fields(row, members, result, bundle_format, csv_rows=None):
    """Attach server-verified bundle/2 metadata, telemetry, and division to a published row.

    Reads strictly from already-validated signed archive members, never from untrusted
    client-supplied summary claims or free-text fields. Strips bundle/2-only metric keys
    for bundle/1 rows.
    """
    if bundle_format != BUNDLE_FORMAT or not isinstance(members, dict):
        if isinstance(row.get("metrics"), dict):
            for k in BUNDLE2_METRIC_KEYS:
                row["metrics"].pop(k, None)
        return row

    disc = _read_member_obj(members, "disclosure.json")
    if disc is None or disclosure.validate_disclosure(disc, result_recipe_url=row.get("recipe_url")):
        return row

    smooth = _read_member_obj(members, "probes/smoothness.json")
    stag = _read_member_obj(members, "probes/staggered_c4.json")
    rep_p = _read_member_obj(members, "probes/prefix_replay.json")
    bp = _read_member_obj(members, "probes/batch_parity.json")
    vis = _read_member_obj(members, "probes/vision.json")
    ctx = _read_member_obj(members, "probes/context.json")
    think_rep = _read_member_obj(members, "raw/tool-eval-think.json")
    no_think_rep = _read_member_obj(members, "raw/tool-eval-no_think.json")

    rank_indices = sorted(
        int(m.group(1))
        for n in members
        for m in (_RANK_NAME_RE.fullmatch(n),)
        if m is not None
    )
    valid_ranks = 0
    if rank_indices == list(range(len(rank_indices))):
        for idx in rank_indices:
            entry = _read_member_obj(members, f"provenance/ranks/rank-{idx}.json")
            if entry is not None and not disclosure.validate_rank_entry(entry, idx):
                valid_ranks += 1
            else:
                valid_ranks = 0
                break
    hw = row.get("hardware") or {}
    min_ranks = disclosure.expected_min_ranks(hw.get("hardware_class"), hw.get("gpus"))
    all_ranks = valid_ranks >= min_ranks

    bp_passed = bp.get("passed") if isinstance(bp, dict) and bp.get("status") in ("passed", "failed") else None
    sha = disc.get("served_weights_sha256")
    w_count = disc.get("weights_file_count") or 0
    weights_ok = isinstance(sha, str) and bool(disclosure.SHA256_RE.fullmatch(sha)) and type(w_count) is int and w_count >= 1
    pruning_flags = [
        f for f in (disc.get("pruning_flags") or ())
        if isinstance(f, str) and disclosure.PRUNING_FLAG_RE.fullmatch(f)
    ][:disclosure.MAX_PRUNING_FLAGS]

    clean_disc = {
        "schema_version": 1,
        "routing_exact": disc.get("routing_exact") if isinstance(disc.get("routing_exact"), bool) else None,
        "pruning_flags": pruning_flags,
        "batch_parity_passed": bp_passed if isinstance(bp_passed, bool) else None,
        "setup_completeness": disc.get("setup_completeness"),
        "served_weights_verified": weights_ok,
        "served_weights_sha256": sha if weights_ok else None,
        "weights_file_count": int(w_count) if weights_ok else 0,
        "all_ranks_captured": all_ranks,
        "rank_count": valid_ranks,
        "spec_decoding_mode": disc.get("spec_decoding_mode"),
        "kv_cache_dtype": disc.get("kv_cache_dtype"),
        "single_mode_model": disc.get("single_mode_model") if isinstance(disc.get("single_mode_model"), bool) else None,
    }

    div, div_evidence = disclosure.compute_division(bundle_format, disc, bp, result, all_ranks)

    tel = {}
    sm_sum = smooth.get("summary") if isinstance(smooth, dict) and smooth.get("available") is True and isinstance(smooth.get("summary"), dict) else None
    if sm_sum:
        for tk, sk, hi in (
            ("ttft_p95_ms", "ttft_p95_c4_c8_ms", 1e7),
            ("ttft_p99_ms", "ttft_p99_ms", 1e7),
            ("itl_chunk_p50_ms", "itl_chunk_p50_ms", 1e7),
            ("itl_chunk_p95_ms", "itl_chunk_p95_ms", 1e7),
            ("itl_chunk_p99_c1_ms", "itl_chunk_p99_c1_ms", 1e7),
            ("itl_chunk_p95_c8_ms", "itl_chunk_p95_c8_ms", 1e7),
            ("itl_chunk_max_ms", "itl_chunk_max_ms", 1e7),
            ("tbt_ms_mean", "tbt_ms_mean", 1e7),
            ("tbt_ms_p95", "tbt_ms_p95", 1e7),
            ("burst_ratio", "burst_ratio", 1e6),
        ):
            v = _opt_num(sm_sum.get(sk), 0.0, hi)
            if v is not None:
                tel[tk] = v
        if isinstance(sm_sum.get("buffered_sse"), bool):
            tel["buffered_sse"] = sm_sum["buffered_sse"]
    if isinstance(stag, dict) and stag.get("available") is True and stag.get("status") == "measured":
        for tk, sk in (
            ("staggered_c4_max_gap_ms", "max_gap_ms"),
            ("staggered_c4_wall_s_median", "wall_s_median"),
            ("staggered_c4_p99_itl_ms", "p99_itl_ms"),
        ):
            v = _opt_num(stag.get(sk), 0.0, 1e7)
            if v is not None:
                tel[tk] = v
    if isinstance(rep_p, dict) and rep_p.get("available") is True:
        pt_rep = _opt_num(rep_p.get("prompt_tokens"), 1, 10_000_000, integer=True)
        if pt_rep is not None:
            tel["replay_prompt_tokens"] = pt_rep
        min_ok = rep_p.get("prompt_tokens_min_ok")
        short_replay = (min_ok is False) or (pt_rep is not None and pt_rep < 28_000)
        if isinstance(min_ok, bool):
            tel["prefix_replay_min_ok"] = bool(min_ok and not (pt_rep is not None and pt_rep < 28_000))
        elif pt_rep is not None and pt_rep < 28_000:
            tel["prefix_replay_min_ok"] = False
        if not short_replay:
            cr = _opt_num(rep_p.get("cached_tokens_reused"), 0, 10_000_000, integer=True)
            if cr is not None:
                tel["replay_cached_tokens_reused"] = cr
            rr = _opt_num(rep_p.get("reuse_ratio"), 0.0, 1.0001)
            if rr is not None:
                tel["replay_reuse_ratio"] = rr
            if isinstance(rep_p.get("greedy_parity_match"), bool):
                tel["replay_parity_match"] = rep_p["greedy_parity_match"]
    if isinstance(bp, dict) and bp.get("status") in ("passed", "failed"):
        r1 = _opt_num(bp.get("top1_match_rate"), 0.0, 1.0)
        if r1 is not None:
            tel["batch_parity_top1_match_rate"] = r1
        kl = _opt_num(bp.get("mean_kl"), 0.0, 1e6)
        if kl is not None:
            tel["batch_parity_mean_kl"] = kl
        pc_bp = _opt_num(bp.get("prompt_count"), 1, 64, integer=True)
        if pc_bp is not None:
            tel["batch_parity_prompt_count"] = pc_bp
        if isinstance(bp_passed, bool):
            tel["batch_parity_passed"] = bp_passed
    if isinstance(ctx, dict) and ctx.get("status") == "measured" and ctx.get("boundary_accepted") is True:
        pc = _opt_num(ctx.get("probed_ctx"), 1, 100_000_000, integer=True)
        nc = _opt_num(ctx.get("native_ctx"), 1, 100_000_000, integer=True)
        src = ctx.get("probed_ctx_source")
        if src in ("usage", "estimated"):
            tel["probed_ctx_source"] = src
        if pc is not None:
            tel["probed_context_window"] = pc
            if src == "usage":
                row["probed_context_window"] = pc
        if nc is not None:
            tel["native_context_window"] = nc
            row["native_context_window"] = nc
        if isinstance(ctx.get("over_limit_rejected"), bool):
            tel["over_limit_rejected"] = ctx["over_limit_rejected"]
    elif isinstance(ctx, dict):
        nc = _opt_num(ctx.get("native_ctx"), 1, 100_000_000, integer=True)
        if nc is not None:
            row["native_context_window"] = nc

    err_counts = disclosure.build_error_counts(csv_rows or (), smooth, think_rep, no_think_rep)
    tel["requests_err"] = err_counts["requests_err"]
    tel["truncated_streams"] = err_counts["truncated_streams"]
    tel["malformed_sse_lines"] = err_counts["malformed_sse_lines"]

    ttfat = disclosure.extract_ttfat_ms(think_rep)
    if ttfat is not None:
        tel["ttfat_ms"] = ttfat

    if isinstance(disc.get("single_mode_model"), bool):
        tel["single_mode_model"] = disc["single_mode_model"]
        row["single_mode_model"] = disc["single_mode_model"]

    # Synchronize metrics summary keys strictly from verified bundle/2 probes.
    m = row.setdefault("metrics", {})
    for k in ("ttft_p95_ms", "itl_chunk_p99_c1_ms", "itl_chunk_p95_c8_ms", "staggered_c4_max_gap_ms", "replay_reuse_ratio", "replay_parity_match", "ttfat_ms"):
        if k in tel:
            m[k] = tel[k]
        else:
            m.pop(k, None)
    if csv_rows:
        for k, v in err_counts.items():
            m[k] = v

    row["bundle_format"] = BUNDLE_FORMAT
    row["disclosure"] = clean_disc
    row["division"] = div
    row["division_evidence"] = div_evidence
    row["bundle2_telemetry"] = tel
    if disc.get("setup_completeness") in disclosure.SETUP_COMPLETENESS:
        row["setup_completeness"] = disc["setup_completeness"]
    if isinstance(vis, dict) and vis.get("status") in disclosure.VISION_STATUSES:
        row["vision_status"] = vis["status"]
    tot_p = _opt_num(disc.get("model_total_params_b"), 1e-6, 100_000)
    act_p = _opt_num(disc.get("model_active_params_b"), 1e-6, 100_000)
    if tot_p is not None:
        row["model_total_params_b"] = tot_p
    if act_p is not None:
        row["model_active_params_b"] = act_p
    return row


_EVENT_NAME_RE = re.compile(r"^[a-z0-9_]{1,48}$")


def sanitize_thermal(t):
    """Allowlist and bounds-check a bot-reconstructed thermal summary for runs.jsonl."""
    if not isinstance(t, dict) or not t.get("available"):
        return None
    out = {
        "has_gpu_telemetry": bool(t.get("has_gpu_telemetry")),
        "scope": "sampled_gpu",
        "thermal_slowdown": bool(t.get("thermal_slowdown")),
    }
    if t.get("throttle_malformed"):
        out["throttle_malformed"] = True
    for k, lo, hi in (
        ("before_temp_c", -50, 200),
        ("after_temp_c", -50, 200),
        ("peak_temp_c", -50, 200),
        ("before_power_w", 0, 5000),
        ("after_power_w", 0, 5000),
        ("sustained_power_w", 0, 5000),
        ("peak_power_w", 0, 5000),
        ("min_sm_clock_mhz", 0, 10000),
        ("c1_draft_drift_pct", -100, 1000),
        ("worst_spread_pct", 0, 1000),
    ):
        v = _num(t.get(k), "thermal." + k, lo, hi)
        if v is not None:
            out[k] = v
    ev = t.get("clock_events")
    if isinstance(ev, list):
        out["clock_events"] = [x for x in ev[:16] if isinstance(x, str) and _EVENT_NAME_RE.fullmatch(x)]
    raw_series = t.get("series")
    if isinstance(raw_series, list):
        clean_series = []
        for s in raw_series[:12]:
            if not isinstance(s, dict):
                continue
            wl = s.get("workload")
            c = _num(s.get("concurrency"), "thermal.series.concurrency", 1, 256, integer=True)
            if not isinstance(wl, str) or wl not in ("draftable", "adversarial") or c is None:
                continue
            item = {
                "workload": wl,
                "concurrency": c,
                "repeats": _num(s.get("repeats"), "thermal.series.repeats", 0, MAX_REPEATS, integer=True) or 0,
                "thermal_slowdown": bool(s.get("thermal_slowdown")),
            }
            for sk, lo, hi in (
                ("drift_pct", -100, 1000),
                ("spread_pct", 0, 1000),
                ("temp_c_max", -50, 200),
                ("power_w_mean_max", 0, 5000),
                ("power_w_peak", 0, 5000),
                ("sm_clock_min_mhz", 0, 10000),
            ):
                sv = _num(s.get(sk), "thermal.series." + sk, lo, hi)
                if sv is not None:
                    item[sk] = sv
            temps = s.get("temp_c_by_repeat")
            if isinstance(temps, list) and len(temps) <= MAX_REPEATS:
                item["temp_c_by_repeat"] = [_num(x, "thermal.series.temp_c_by_repeat", -50, 200, required=True) for x in temps]
            samps = s.get("gpu_samples_by_repeat")
            if isinstance(samps, list) and len(samps) <= MAX_REPEATS:
                item["gpu_samples_by_repeat"] = [_num(x, "thermal.series.gpu_samples_by_repeat", 0, 1_000_000, integer=True, required=True) for x in samps]
            sev = s.get("clock_events")
            if isinstance(sev, list):
                item["clock_events"] = [x for x in sev[:16] if isinstance(x, str) and _EVENT_NAME_RE.fullmatch(x)]
            if s.get("throttle_malformed"):
                item["throttle_malformed"] = True
            clean_series.append(item)
        out["series"] = clean_series
    return out
