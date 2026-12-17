import csv
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from receiptbench import bundle, cli
from receiptbench.fixture import tool_eval_fixture
from receiptbench.metrics import summarize, parse_csv
from receiptbench.pins import BUNDLE_FORMAT_V1, HARNESSES, HARNESS_VERSION, MEASURE_SECONDS, SPARKLAB_SAMPLING, SPEC_VERSION
from receiptbench.validate import check_dataset_rows, compare, validate_members

FIELDS = ["model", "git_hash", "engine", *SPARKLAB_SAMPLING, "workload", "concurrency", "repeat", "window_s", "requests_ok", "requests_err", "aggregate_tok_s",
          "per_stream_wall_tok_s_median", "ttft_p50_ms", "token_source"]


def fixture_csv(workload, scale, window_s=MEASURE_SECONDS, samples=None, commit_length=7):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=FIELDS)
    w.writeheader()
    for rep, (jitter, ttft) in enumerate(samples or [(0.99, 297), (1.0, 300), (1.01, 303)], start=1):
        for c in (1, 4, 8):
            w.writerow({"model": "org/model", "git_hash": HARNESSES["sparklab"]["commit"][:commit_length], "engine": "vllm", **SPARKLAB_SAMPLING,
                        "workload": workload, "concurrency": c, "repeat": rep, "window_s": window_s,
                        "requests_ok": 10, "requests_err": 0, "aggregate_tok_s": round(scale * c * jitter, 3),
                        "per_stream_wall_tok_s_median": round(scale * jitter, 3), "ttft_p50_ms": ttft, "token_source": "usage"})
    return buf.getvalue().encode()


def make_bundle(path, key, submitter="alice", window_s=MEASURE_SECONDS, evidence=None, bundle_format=BUNDLE_FORMAT_V1, **overrides):
    files = {
        "raw/draftable.csv": fixture_csv("draftable", 100, window_s=window_s),
        "raw/adversarial.csv": fixture_csv("adversarial", 80, window_s=window_s),
        "raw/tool-eval-think.json": tool_eval_fixture("org/model", True, 82),
        "raw/tool-eval-no_think.json": tool_eval_fixture("org/model", False, 80),
    }
    files.update(evidence or {})
    s = summarize([r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())])
    result = {
        "run_id": "test", "submitter": submitter, "spec_version": SPEC_VERSION, "dry_run": False,
        "submitted_at": "2026-12-09T00:00:00Z", "harness_version": HARNESS_VERSION, "quant": "FP8",
        "signer_key_id": bundle.key_id(bundle.raw_public(key)),
        "harnesses": {n: {"head": p["commit"], "clean": True} for n, p in HARNESSES.items()},
        "model_repo": "org/model", "model_revision": "a" * 40,
        "software": {"engine": "vllm"},
        "hardware": {"hardware_class": "rtx-4090", "cooling": "air"},
        "metrics": {
            **{k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "repeats", "error_count")},
            "quality_score": 80,
            "tool_eval_hard_score": {"think": 82, "no_think": 80},
        },
        "repeat_values": s["repeat_values"],
        "retokenized": {"match": True},
        "provenance": {"clocks_before": {"available": True}, "clocks_after": {"available": True},
                       "idle": {"listening": {"available": True}}, "kernel_errors": {"available": True, "lines": []},
                       "weights": {"files": {"model.safetensors": "b" * 64}}},
    }
    result.update(overrides)
    files["result.json"] = json.dumps(result).encode()
    bundle.write(files, path, key, "2026-12-09T00:00:00+00:00", bundle_format=bundle_format)
    return result


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.key = Ed25519PrivateKey.generate()

    def test_complete_bundle_is_harness_valid(self):
        make_bundle(self.tmp / "a.rbz", self.key)
        rep, _ = validate_members(bundle.read(self.tmp / "a.rbz"))
        self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

    def test_custom_gpu_proof_follows_inventory_and_platform(self):
        path = self.tmp / "custom.rbz"
        proof = {"idle": {"listening": {"available": True}}, "weights": {"files": {"w": "a" * 64}}}
        for names, system, expected in [
            (["NVIDIA GeForce RTX 4090"] * 3, "Linux", {"GPU clock snapshots before and after", "Kernel error log empty"}),
            (["RTX 4090", "RTX 5090"], "Windows", {"GPU clock snapshots before and after"}),
            (["AMD Radeon RX 7900 XTX"] * 3, "Linux", set()),
        ]:
            with self.subTest(names=names, system=system):
                hw = {"hardware_class": "custom", "gpus": names, "cooling": "air", "system": {"os": system}}
                make_bundle(path, self.key, hardware=hw, provenance=proof)
                report, _ = validate_members(bundle.read(path))
                self.assertEqual({c["label"] for c in report.checks if not c["ok"]}, expected)

    def test_harness_clean_flag_must_be_boolean_true(self):
        path = self.tmp / "dirty.rbz"
        harnesses = {name: {"head": pin["commit"], "clean": True} for name, pin in HARNESSES.items()}
        harnesses["sparklab"]["clean"] = "false"
        make_bundle(path, self.key, harnesses=harnesses)
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "submitted")
        self.assertTrue(any(c["label"] == "Official sparklab at pinned commit" for c in rep.checks if not c["ok"]))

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

    def test_duplicate_repeat_does_not_fill_grid(self):
        draftable = fixture_csv("draftable", 100)
        lines = draftable.splitlines(keepends=True)
        lines[-1] = lines[-4]  # Same C8 repeat occupies two rows.
        path = self.tmp / "duplicate.rbz"
        make_bundle(path, self.key, evidence={"raw/draftable.csv": b"".join(lines)})
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "submitted")
        self.assertTrue(any("distinct repeats" in c["label"] for c in rep.checks if not c["ok"]))

    def test_sparklab_evidence_cannot_exceed_the_published_repeat_cap(self):
        from receiptbench.rows import MAX_REPEATS
        too_many = [(1.0, 300)] * (MAX_REPEATS + 1)
        evidence = {f"raw/{w}.csv": fixture_csv(w, 100, samples=too_many) for w in ("draftable", "adversarial")}
        path = self.tmp / "oversized-grid.rbz"
        make_bundle(path, self.key, evidence=evidence)
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "submitted")
        self.assertTrue(any("SparkLab CSV evidence" in c["label"] for c in rep.checks if not c["ok"]))

    def test_sparklab_settings_must_match_pin_and_signed_result_in_each_row(self):
        cases = [
            ("git_hash", "b0b2f3a", "pinned commit"),
            ("engine", "sglang", "engine matches"),
            ("max_tokens", "128", "sampling settings"),
            ("temperature", "0.5", "sampling settings"),
            ("top_p", "1.0", "sampling settings"),
        ]
        for field, changed, label in cases:
            with self.subTest(field=field):
                rows = parse_csv(fixture_csv("draftable", 100).decode())
                rows[-1][field] = changed
                output = io.StringIO()
                writer = csv.DictWriter(output, fieldnames=FIELDS)
                writer.writeheader()
                writer.writerows(rows)
                path = self.tmp / "sparklab-settings.rbz"
                make_bundle(path, self.key, evidence={"raw/draftable.csv": output.getvalue().encode()})
                rep, _ = validate_members(bundle.read(path))
                self.assertEqual(rep.level, "submitted")
                self.assertTrue(any(label in c["label"] for c in rep.checks if not c["ok"]))

    def test_sparklab_git_commit_abbreviation_matches_pinned_commit(self):
        for length, expected in ((3, "submitted"), (4, "valid"), (5, "valid"), (6, "valid"), (7, "valid"), (40, "valid")):
            with self.subTest(length=length):
                evidence = {
                    "raw/draftable.csv": fixture_csv("draftable", 100, commit_length=length),
                    "raw/adversarial.csv": fixture_csv("adversarial", 80, commit_length=length),
                }
                path = self.tmp / "git-abbreviation.rbz"
                make_bundle(path, self.key, evidence=evidence)
                report, _ = validate_members(bundle.read(path))
                self.assertEqual(report.level, expected, [c for c in report.checks if not c["ok"]])

    def test_invalid_or_missing_window_on_one_repeat_fails_rank(self):
        draftable = fixture_csv("draftable", 100)
        for window in (b"", b"NaN"):
            with self.subTest(window=window):
                path = self.tmp / "missing-window.rbz"
                evidence = {"raw/draftable.csv": draftable.replace(b",45,10,", b"," + window + b",10,", 1)}
                make_bundle(path, self.key, evidence=evidence)
                rep, _ = validate_members(bundle.read(path))
                self.assertEqual(rep.level, "submitted")
                self.assertTrue(any("Measurement window" in c["label"] for c in rep.checks if not c["ok"]))

    def test_throughput_noise_is_checked_before_averaging_workloads(self):
        evidence = {}
        for workload, rates in (("draftable", (80, 100, 120)), ("adversarial", (120, 100, 80))):
            rows = parse_csv(fixture_csv(workload, 100).decode())
            for row in rows:
                if row["concurrency"] == "4":
                    row["per_stream_wall_tok_s_median"] = rates[int(row["repeat"]) - 1]
            output = io.StringIO()
            writer = csv.DictWriter(output, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows(rows)
            evidence[f"raw/{workload}.csv"] = output.getvalue().encode()
        path = self.tmp / "noisy.rbz"
        result = make_bundle(path, self.key, evidence=evidence)
        self.assertEqual(result["repeat_values"]["c4_agg_toks"], [400, 400, 400])
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "submitted")
        self.assertTrue(any("Throughput repeat noise" in c["label"] for c in rep.checks if not c["ok"]))

    def test_tool_eval_rejects_incomplete_wrong_mode_or_wrong_model(self):
        incomplete = json.loads(tool_eval_fixture("org/model", False, 80))
        incomplete["scores"]["scenario_results"].pop()
        for evidence in (
            b"{}",
            json.dumps(incomplete).encode(),
            tool_eval_fixture("org/model", True, 80),
            tool_eval_fixture("org/other", False, 80),
        ):
            with self.subTest(evidence=evidence[:125]):
                path = self.tmp / "tool-eval.rbz"
                make_bundle(path, self.key, evidence={"raw/tool-eval-no_think.json": evidence})
                rep, _ = validate_members(bundle.read(path))
                self.assertEqual(rep.level, "submitted")
                self.assertTrue(any("thinking off" in c["label"] for c in rep.checks if not c["ok"]))

    def test_tool_eval_report_must_match_scenario_points_and_signed_summary(self):
        wrong_total = json.loads(tool_eval_fixture("org/model", False, 80))
        wrong_total["scores"]["total_points"] -= 1
        for evidence in (json.dumps(wrong_total).encode(), tool_eval_fixture("org/model", False, 79)):
            with self.subTest(evidence=evidence[:125]):
                path = self.tmp / "tool-eval-score.rbz"
                make_bundle(path, self.key, evidence={"raw/tool-eval-no_think.json": evidence})
                rep, _ = validate_members(bundle.read(path))
                self.assertEqual(rep.level, "submitted")
                self.assertTrue(any("thinking off" in c["label"] for c in rep.checks if not c["ok"]))

    def test_tool_eval_report_requires_solo_pinned_settings(self):
        cases = [
            ("reviewer", {"model": "org/reviewer"}, "solo Tool-Eval"),
            ("decision_judge", {"model": "org/judge"}, "solo Tool-Eval"),
            ("max_turns", 12, "pinned run settings"),
            ("system_prompt", "A different system prompt", "default prompts"),
        ]
        for field, changed, note in cases:
            with self.subTest(field=field):
                report = json.loads(tool_eval_fixture("org/model", False, 80))
                report["config"][field] = changed
                path = self.tmp / "tool-eval-settings.rbz"
                make_bundle(path, self.key, evidence={"raw/tool-eval-no_think.json": json.dumps(report).encode()})
                rep, _ = validate_members(bundle.read(path))
                self.assertEqual(rep.level, "submitted")
                self.assertTrue(any(note in c["note"] for c in rep.checks if not c["ok"]))

    def test_tool_eval_report_requires_at_least_95_percent_graded(self):
        report = json.loads(tool_eval_fixture("org/model", False, 80))
        scores = report["scores"]
        failed = [outcome for outcome in scores["scenario_results"] if outcome["status"] == "fail"][:6]
        for outcome in failed:
            outcome["failure_kind"] = "timeout"
        scores["excluded_scenarios"] = [outcome["scenario_id"] for outcome in failed]
        scores["max_points"] -= 2 * len(failed)
        scores["final_score"] = report["final_score"] = round(100 * scores["total_points"] / scores["max_points"])
        path = self.tmp / "tool-eval-completion.rbz"
        make_bundle(path, self.key, evidence={"raw/tool-eval-no_think.json": json.dumps(report).encode()})
        rep, _ = validate_members(bundle.read(path))
        self.assertEqual(rep.level, "submitted")
        self.assertTrue(any("at least 95% required" in c["note"] for c in rep.checks if not c["ok"]))

    def test_ttft_jitter_does_not_fail_throughput_repeat_noise(self):
        # Tight throughput repeats (~2% spread), wide KV-cache TTFT swing (150ms vs 600ms) -> still Harness-valid.
        path = self.tmp / "ttft.rbz"
        samples = [(0.99, 600.0), (1.0, 150.0), (1.01, 390.0)]
        make_bundle(path, self.key, evidence={"raw/draftable.csv": fixture_csv("draftable", 100, samples=samples)})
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

    def test_custom_verification_compares_complete_gpu_lists(self):
        a = make_bundle(self.tmp / "a.rbz", self.key)
        b = make_bundle(self.tmp / "b.rbz", Ed25519PrivateKey.generate(), submitter="bob")
        a["hardware"] = {"hardware_class": "custom", "gpus": ["RTX 4090", "RTX 5090"]}
        b["hardware"] = {"hardware_class": "custom", "gpus": ["rtx 5090", " RTX  4090 "]}
        self.assertEqual(compare(a, b).level, "valid")
        for gpus in ([], None, ["RTX 5090"] * 2, ["RTX 4090"], [None]):
            b["hardware"]["gpus"] = gpus
            self.assertEqual(compare(a, b).level, "rejected")
        for name in ("Unknown", "N/A", " Not   available ", ""):
            a["hardware"]["gpus"] = b["hardware"]["gpus"] = ["RTX 5090", name]
            self.assertEqual(compare(a, b).level, "rejected")
        a["hardware"].pop("gpus")
        b["hardware"].pop("gpus")
        self.assertEqual(compare(a, b).level, "rejected")

    def test_custom_amd_verification_with_signed_gpu_names(self):
        from unittest.mock import patch
        from receiptbench import capture
        products = "\n".join(f"GPU[{i}] : Card series: Radeon RX 7900 XTX" for i in range(3))
        with patch.object(capture, "sh", side_effect=[None, products]):
            cards = capture.gpus()
        hw = {"hardware_class": capture.detect_hardware_class(1, cards),
              "gpus": [g["name"] for g in cards], "cooling": "air"}
        self.assertEqual(hw["hardware_class"], "custom")
        paths = [self.tmp / "first.rbz", self.tmp / "second.rbz"]
        for path, author in zip(paths, ("alice", "bob")):
            make_bundle(path, Ed25519PrivateKey.generate(), submitter=author, hardware=hw)
        with redirect_stdout(io.StringIO()) as out, self.assertRaises(SystemExit) as ctx:
            cli.main(["verify", *map(str, paths), "--json"])
        self.assertEqual(ctx.exception.code, 0)
        self.assertEqual(json.loads(out.getvalue())["level"], "valid")

    def test_dataset_rules(self):
        rows = [
            {"run_id": "1", "submitter": "alice", "cert_level": "verified", "verifications": [{"verifier": "alice", "result": "pass"}]},
            {"run_id": "2", "submitter": "alice", "cert_level": "verified", "verifications": [{"verifier": "bob", "result": "pass"}]},
            {"run_id": "3", "submitter": "alice", "cert_level": "valid"},
        ]
        problems = check_dataset_rows(rows)
        self.assertEqual(len(problems), 2)
        self.assertTrue(all(p.startswith("1:") for p in problems))

    def test_verify_requires_two_harness_valid_inputs_even_with_distinct_signers(self):
        original, rerun = self.tmp / "orig.rbz", self.tmp / "rerun.rbz"
        other = Ed25519PrivateKey.generate()
        make_bundle(original, self.key)
        for changes in ({"quick": True}, {"dry_run": True, "metrics": {}}, {"window_s": 15}, {}):
            make_bundle(rerun, other, submitter="bob", **changes)
            for left, right in ((original, rerun), (rerun, original)):
                with self.subTest(changes=changes, first=left), redirect_stdout(io.StringIO()) as out:
                    with self.assertRaises(SystemExit) as ctx:
                        cli.main(["verify", str(left), str(right), "--json"])
                    self.assertEqual(ctx.exception.code, int(bool(changes)))
                    self.assertEqual(json.loads(out.getvalue())["level"], "submitted" if changes else "valid")

    def test_exact_verification_boundaries_are_inclusive_in_both_directions(self):
        a = make_bundle(self.tmp / "a.rbz", self.key)
        b = make_bundle(self.tmp / "b.rbz", Ed25519PrivateKey.generate(), submitter="bob")
        for metric, base, minimum, maximum in (
            ("c1_draftable_toks", 100.8, 95.76, 105.84),
            ("ttft_ms_p50", 102, 91.8, 112.2),
            ("quality_score", 63.9, 62.4, 65.4),
        ):
            a["metrics"][metric] = base
            for reading, valid in ((minimum, True), (maximum, True), (minimum - 0.00001, False),
                                   (maximum + 0.00001, False)):
                with self.subTest(metric=metric, reading=reading):
                    b["metrics"][metric] = reading
                    self.assertEqual(compare(a, b).ok("rank"), valid)
            b["metrics"][metric] = base

    def test_malformed_hardware_and_clock_evidence_give_json_rank_failures(self):
        path = self.tmp / "malformed.rbz"
        for label, kwargs in [
            ("Hardware class recognized", {"hardware": {"hardware_class": [], "cooling": "air"}}),
            *[("Thermal clock snapshot readable", {"evidence": {
                "provenance/thermal.json": b'{"available":true}',
                "provenance/clocks_" + when + ".json": data,
            }}) for when, data in (("before", b"{"), ("after", b"[]"))],
        ]:
            with self.subTest(label=label):
                make_bundle(path, self.key, **kwargs)
                with redirect_stdout(io.StringIO()) as out, self.assertRaises(SystemExit) as ctx:
                    cli.main(["validate", str(path), "--json"])
                self.assertEqual(ctx.exception.code, 2)
                result = json.loads(out.getvalue())
                self.assertEqual(result["level"], "submitted")
                self.assertIn(label, [c["label"] for c in result["checks"] if not c["ok"]])

    def test_compare_missing_measurements_and_identity_never_pass(self):
        a = make_bundle(self.tmp / "a.rbz", self.key)
        b = make_bundle(self.tmp / "b.rbz", Ed25519PrivateKey.generate(), submitter="bob")
        for field in ("submitter", "signer_key_id"):
            self.assertEqual(compare(a, {**b, field: None}).level, "rejected")
        for key in ("ttft_ms_p50", "c4_agg_toks", "quality_score"):
            for missing in (a, b):
                original = missing["metrics"].pop(key)
                self.assertFalse(compare(a, b).ok("rank"))
                missing["metrics"][key] = original
        a["metrics"]["ttft_ms_p50"] = 0
        self.assertFalse(compare(a, b).ok("rank"))
        b["metrics"]["ttft_ms_p50"] = 0
        self.assertEqual(compare(a, b).level, "valid")

    def test_unreadable_bundle_is_a_structured_failure(self):
        missing = str(self.tmp / "missing.rbz")
        for argv in (["validate", missing], ["verify", missing, missing]):
            with redirect_stdout(io.StringIO()) as out, self.assertRaises(SystemExit) as ctx:
                cli.main([*argv, "--json"])
            self.assertEqual(ctx.exception.code, 1)
            report = json.loads(out.getvalue())
            self.assertEqual(report["level"], "rejected")
            self.assertFalse(report["checks"][0]["ok"])
        with redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as ctx:
            cli.main(["submit", missing, "--check"])
        self.assertEqual(ctx.exception.code, 1)

    def test_invalid_dataset_gives_actionable_feedback(self):
        path = self.tmp / "bad.jsonl"
        with self.assertRaisesRegex(SystemExit, "Cannot read"):
            cli.main(["check-dataset", str(path)])
        path.write_text("\n{\n", encoding="utf-8")
        with self.assertRaisesRegex(SystemExit, "line 2"):
            cli.main(["check-dataset", str(path)])
        for row in (None, [], {"verifications": 1}, {"verifications": [None]}, {"submitter": 123}):
            self.assertTrue(check_dataset_rows([row]))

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
