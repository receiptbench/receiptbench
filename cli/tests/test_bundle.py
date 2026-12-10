import csv
import io
import json
import tempfile
import unittest
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from receiptbench import bundle
from receiptbench.metrics import summarize, parse_csv
from receiptbench.pins import HARNESSES, MEASURE_SECONDS, SPEC_VERSION
from receiptbench.validate import check_dataset_rows, compare, validate_members

FIELDS = ["workload", "concurrency", "repeat", "window_s", "requests_ok", "requests_err", "aggregate_tok_s", "ttft_p50_ms", "token_source"]


def fixture_csv(workload, scale, window_s=MEASURE_SECONDS):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=FIELDS)
    w.writeheader()
    for rep, jitter in enumerate([0.99, 1.0, 1.01], start=1):
        for c in (1, 4, 8):
            w.writerow({"workload": workload, "concurrency": c, "repeat": rep, "window_s": window_s, "requests_ok": 10, "requests_err": 0,
                        "aggregate_tok_s": round(scale * c * jitter, 3), "ttft_p50_ms": 300 * jitter, "token_source": "usage"})
    return buf.getvalue().encode()


def make_bundle(path, key, submitter="alice", window_s=MEASURE_SECONDS, **overrides):
    if window_s == MEASURE_SECONDS:
        files = {"raw/draftable.csv": fixture_csv("draftable", 100), "raw/adversarial.csv": fixture_csv("adversarial", 80),
                 "raw/tool-eval-think.json": b"{}", "raw/tool-eval-no_think.json": b"{}"}
    else:
        files = {"raw/draftable.csv": fixture_csv("draftable", 100, window_s=window_s), "raw/adversarial.csv": fixture_csv("adversarial", 80, window_s=window_s),
                 "raw/tool-eval-think.json": b"{}", "raw/tool-eval-no_think.json": b"{}"}
    s = summarize([r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())])
    result = {
        "run_id": "test", "submitter": submitter, "spec_version": SPEC_VERSION, "dry_run": False,
        "signer_key_id": bundle.key_id(bundle.raw_public(key)),
        "harnesses": {n: {"head": p["commit"], "clean": True} for n, p in HARNESSES.items()},
        "model_repo": "org/model", "model_revision": "a" * 40,
        "hardware": {"hardware_class": "rtx-4090", "cooling": "air"},
        "metrics": {k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50")},
        "retokenized": {"match": True},
        "provenance": {"clocks_before": {"available": True}, "clocks_after": {"available": True},
                       "idle": {"listening": {"available": True}}, "kernel_errors": {"available": True, "lines": []},
                       "weights": {"files": {"model.safetensors": "b" * 64}}},
    }
    result.update(overrides)
    files["result.json"] = json.dumps(result).encode()
    bundle.write(files, path, key, "2026-12-09T00:00:00+00:00")
    return result


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.key = Ed25519PrivateKey.generate()

    def test_complete_bundle_is_harness_valid(self):
        make_bundle(self.tmp / "a.rbz", self.key)
        rep, _ = validate_members(bundle.read(self.tmp / "a.rbz"))
        self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

    def test_edited_result_fails_integrity(self):
        make_bundle(self.tmp / "a.rbz", self.key)
        members = bundle.read(self.tmp / "a.rbz")
        r = json.loads(members["result.json"])
        r["metrics"]["c4_agg_toks"] *= 2
        members["result.json"] = json.dumps(r).encode()
        rep, _ = validate_members(members)
        self.assertEqual(rep.level, "rejected")

    def test_resigned_inflated_numbers_fail_rank(self):
        make_bundle(self.tmp / "a.rbz", self.key, metrics={"c4_agg_toks": 9999})
        rep, _ = validate_members(bundle.read(self.tmp / "a.rbz"))
        self.assertEqual(rep.level, "submitted")

    def test_forged_signature_fails(self):
        make_bundle(self.tmp / "a.rbz", self.key)
        members = bundle.read(self.tmp / "a.rbz")
        members[bundle.SIGNATURE] = members[bundle.SIGNATURE][::-1]
        rep, _ = validate_members(members)
        self.assertEqual(rep.level, "rejected")

    def test_dry_run_never_ranks(self):
        make_bundle(self.tmp / "a.rbz", self.key, dry_run=True)
        rep, _ = validate_members(bundle.read(self.tmp / "a.rbz"))
        self.assertEqual(rep.level, "submitted")

    def test_quick_run_never_ranks(self):
        make_bundle(self.tmp / "q.rbz", self.key, quick=True)
        rep, _ = validate_members(bundle.read(self.tmp / "q.rbz"))
        self.assertEqual(rep.level, "submitted")

    def test_short_measurement_window_fails_rank(self):
        make_bundle(self.tmp / "short.rbz", self.key, window_s=15)
        rep, _ = validate_members(bundle.read(self.tmp / "short.rbz"))
        self.assertEqual(rep.level, "submitted")
        failed = [c["label"] for c in rep.checks if not c["ok"]]
        self.assertTrue(any("window" in lbl.lower() for lbl in failed), failed)

    def test_ttft_jitter_does_not_fail_throughput_repeat_noise(self):
        # Tight throughput repeats (~2% spread), wide KV-cache TTFT swing (150ms vs 600ms) -> still Harness-valid.
        path = self.tmp / "ttft.rbz"
        buf_d, buf_a = io.StringIO(), io.StringIO()
        for buf, wl, scale in ((buf_d, "draftable", 100), (buf_a, "adversarial", 80)):
            w = csv.DictWriter(buf, fieldnames=FIELDS)
            w.writeheader()
            for rep, (jit, ttft) in enumerate([(0.99, 600.0), (1.0, 150.0), (1.01, 390.0)], start=1):
                for c in (1, 4, 8):
                    w.writerow({"workload": wl, "concurrency": c, "repeat": rep, "window_s": MEASURE_SECONDS,
                                "requests_ok": 10, "requests_err": 0, "aggregate_tok_s": round(scale * c * jit, 3),
                                "ttft_p50_ms": ttft, "token_source": "usage"})
        files = {"raw/draftable.csv": buf_d.getvalue().encode(), "raw/adversarial.csv": buf_a.getvalue().encode(),
                 "raw/tool-eval-think.json": b"{}", "raw/tool-eval-no_think.json": b"{}"}
        s = summarize([r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())])
        result = {
            "run_id": "test", "submitter": "alice", "spec_version": SPEC_VERSION, "dry_run": False,
            "signer_key_id": bundle.key_id(bundle.raw_public(self.key)),
            "harnesses": {n: {"head": p["commit"], "clean": True} for n, p in HARNESSES.items()},
            "model_repo": "org/model", "model_revision": "a" * 40,
            "hardware": {"hardware_class": "rtx-4090", "cooling": "air"},
            "metrics": {k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50")},
            "retokenized": {"match": True},
            "provenance": {"clocks_before": {"available": True}, "clocks_after": {"available": True},
                           "idle": {"listening": {"available": True}}, "kernel_errors": {"available": True, "lines": []},
                           "weights": {"files": {"model.safetensors": "b" * 64}}},
        }
        files["result.json"] = json.dumps(result).encode()
        bundle.write(files, path, self.key, "2026-12-09T00:00:00+00:00")
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

    def test_self_verification_rejected(self):
        a = make_bundle(self.tmp / "a.rbz", self.key)
        b = make_bundle(self.tmp / "b.rbz", Ed25519PrivateKey.generate(), submitter="Alice")
        self.assertFalse(compare(a, b).ok("integrity"))
        c = make_bundle(self.tmp / "c.rbz", self.key, submitter="bob")
        self.assertFalse(compare(a, c).ok("integrity"))
        d = make_bundle(self.tmp / "d.rbz", Ed25519PrivateKey.generate(), submitter="bob")
        rep = compare(a, d)
        self.assertTrue(rep.ok("integrity") and rep.ok("rank"))

    def test_dataset_rules(self):
        rows = [
            {"run_id": "1", "submitter": "alice", "cert_level": "verified", "verifications": [{"verifier": "alice", "result": "pass"}]},
            {"run_id": "2", "submitter": "alice", "cert_level": "verified", "verifications": [{"verifier": "bob", "result": "pass"}]},
            {"run_id": "3", "submitter": "alice", "cert_level": "valid"},
        ]
        problems = check_dataset_rows(rows)
        self.assertEqual(len(problems), 2)
        self.assertTrue(all(p.startswith("1:") for p in problems))

    def test_summarize_prefers_usage_verified_per_stream_wall_toks_over_sse_chunks(self):
        # Simulate MTP / multi-token SSE engine: aggregate_tok_s counts SSE chunks (~36),
        # while per_stream_wall_tok_s_median measures verified usage.completion_tokens / wall_s (~85).
        rows = []
        for wl, c1_wall, c4_wall, c8_wall in (("draftable", 85.0, 44.0, 23.5), ("adversarial", 66.5, 35.0, 22.0)):
            for rep in (1, 2, 3):
                for c, wall, sse_agg in ((1, c1_wall, 36.0), (4, c4_wall, 74.0), (8, c8_wall, 87.0)):
                    rows.append({
                        "workload": wl,
                        "concurrency": str(c),
                        "repeat": str(rep),
                        "window_s": "45",
                        "requests_ok": "10",
                        "requests_err": "0",
                        "aggregate_tok_s": str(sse_agg),
                        "per_stream_wall_tok_s_median": str(wall),
                        "ttft_p50_ms": "318",
                        "token_source": "usage",
                    })
        s = summarize(rows)
        self.assertEqual(s["c1_draftable_toks"], 85.0)
        self.assertEqual(s["c1_adversarial_toks"], 66.5)
        self.assertEqual(s["c4_agg_toks"], 158.0)   # avg(44*4=176, 35*4=140)
        self.assertEqual(s["c8_agg_toks"], 182.0)   # avg(23.5*8=188, 22*8=176)


if __name__ == "__main__":
    unittest.main()
