"""Unit tests for ReceiptBench v0.3 fidelity tier, optional NLL probe, and 32K prefix-cache replay."""
import io
import json
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from receiptbench import bundle, fidelity, hfbot, metrics, prefix_replay, rows as row_schema, validate
from receiptbench.fixture import make_fixture


class _FakeHTTPResp:
    def __init__(self, body_bytes, status=200):
        self._buf = io.BytesIO(body_bytes)
        self.status = status

    def read(self, n=-1):
        return self._buf.read(n)

    def __iter__(self):
        return iter(self._buf.getvalue().splitlines(keepends=True))

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FidelityTests(unittest.TestCase):
    def test_infer_fidelity_tier_covers_common_quants_and_kv(self):
        self.assertEqual(fidelity.infer_fidelity_tier("BF16"), "lossless")
        self.assertEqual(fidelity.infer_fidelity_tier("FP16"), "lossless")
        self.assertEqual(fidelity.infer_fidelity_tier("BF16", launch_args=["--kv-cache-dtype", "fp8"]), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("BF16", launch_args=["--kv-cache-dtype=int4"]), "lossy")
        self.assertEqual(fidelity.infer_fidelity_tier("FP8"), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("NVFP4-FP8Spine-RoCE"), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("EXL3-4bpw-M1e"), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("Q4_K_M"), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("UD-Q8_K_XL"), "calibrated")
        self.assertEqual(fidelity.infer_fidelity_tier("EXL3-3.0bpw"), "lossy")
        self.assertEqual(fidelity.infer_fidelity_tier("EAQ-2.16bpw"), "lossy")
        self.assertEqual(fidelity.infer_fidelity_tier("IQ3_XXS"), "lossy")
        self.assertEqual(fidelity.infer_fidelity_tier("Q2_K"), "lossy")
        self.assertEqual(fidelity.infer_fidelity_tier("FP8", launch_args=["-ctk", "q4_0"]), "lossy")

    def test_teacher_forced_nll_happy_path(self):
        payload = json.dumps({
            "choices": [{"logprobs": {"token_logprobs": [None, -1.0, -2.0, -1.5, -0.5, -1.0]}}]
        }).encode("utf-8")

        def fake_urlopen(req, timeout=45):
            return _FakeHTTPResp(payload)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = fidelity.probe_teacher_forced_nll("http://127.0.0.1:8000/v1", "test-model")
        self.assertTrue(res["available"])
        self.assertEqual(res["status"], "measured")
        self.assertEqual(res["corpus_version"], fidelity.CORPUS_VERSION)
        self.assertAlmostEqual(res["mean_nll"], 1.2, places=5)
        self.assertEqual(res["tokens_scored"], 5 * len(fidelity.CORPUS_PASSAGES))

    def test_teacher_forced_nll_retries_max_tokens_one_on_400(self):
        calls = []
        payload = json.dumps({
            "choices": [{"logprobs": {"token_logprobs": [None, -1.0, -1.0, -1.0, -1.0, -9.9]}}]
        }).encode("utf-8")

        def fake_urlopen(req, timeout=45):
            body = json.loads(req.data.decode("utf-8"))
            calls.append(body["max_tokens"])
            if body["max_tokens"] == 0:
                raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, None)
            return _FakeHTTPResp(payload)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = fidelity.probe_teacher_forced_nll("http://127.0.0.1:8000/v1", "test-model")
        self.assertTrue(res["available"])
        # Last token (-9.9) is dropped because max_tokens=1 generated it.
        self.assertAlmostEqual(res["mean_nll"], 1.0, places=5)
        self.assertEqual(calls[0], 0)
        self.assertIn(1, calls)

    def test_teacher_forced_nll_graceful_unverified_on_404(self):
        def fake_urlopen(req, timeout=45):
            raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = fidelity.probe_teacher_forced_nll("http://127.0.0.1:8000/v1", "test-model")
        self.assertFalse(res["available"])
        self.assertEqual(res["status"], "unverified")
        self.assertIn("404", res["reason"])


class PrefixReplayTests(unittest.TestCase):
    def test_skips_when_context_below_34k(self):
        res = prefix_replay.probe_prefix_replay("http://127.0.0.1:8000/v1", "test-model", context_window=16384)
        self.assertFalse(res["available"])
        self.assertTrue(res["skipped"])

    def test_happy_path_cold_and_warm_replay(self):
        prompts = []
        times = iter([100.0, 106.0, 106.05, 200.0, 200.08, 200.09])

        def fake_urlopen(req, timeout=180):
            body = json.loads(req.data.decode("utf-8"))
            prompts.append(body["messages"])
            sse = (
                'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n'
                'data: {"choices":[],"usage":{"prompt_tokens":32768,"completion_tokens":4}}\n\n'
                "data: [DONE]\n\n"
            ).encode("utf-8")
            return _FakeHTTPResp(sse)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen), \
             mock.patch("time.monotonic", side_effect=lambda: next(times)):
            res = prefix_replay.probe_prefix_replay(
                "http://127.0.0.1:8000/v1", "test-model", context_window=131072, salt="deadbeef1234", target_chars=4000
            )
        self.assertTrue(res["available"])
        self.assertEqual(res["prompt_tokens"], 32768)
        self.assertEqual(res["prompt_tokens_source"], "usage")
        # Shared system prefix must be byte-identical across cold and warm requests.
        self.assertEqual(prompts[0][0]["role"], "system")
        self.assertEqual(prompts[0][0]["content"], prompts[1][0]["content"])
        self.assertNotEqual(prompts[0][1]["content"], prompts[1][1]["content"])
        self.assertAlmostEqual(res["cold_ttft_ms"], 6000.0, places=1)
        self.assertAlmostEqual(res["replay_ttft_ms"], 80.0, places=1)
        self.assertAlmostEqual(res["replay_speedup_x"], 75.0, places=1)
        self.assertGreater(res["prefill_32k_toks"], 5000.0)

    def test_both_passes_require_real_tokens_and_no_stream_errors(self):
        ok = b'data: {"choices":[{"delta":{"content":"OK"}}]}\n'
        for bad in (b"", b"data: [DONE]\n", b'data: {"choices":[{"delta":{"role":"assistant"}}]}\n',
                    b'data: {"choices":[{"delta":{"content":true}}]}\n',
                    ok + b'data: {"error":{"message":"server details"}}\n'):
            for pair in ((bad, ok), (ok, bad)):
                with self.subTest(pair=pair), mock.patch("urllib.request.urlopen", side_effect=map(_FakeHTTPResp, pair)):
                    result = prefix_replay.probe_prefix_replay("http://mock.invalid", "test", target_chars=1000)
                    self.assertFalse(result["available"])
                    self.assertNotIn("server details", result["reason"])
                    self.assertNotIn("prefill_32k_toks", result)

    def test_role_is_ignored_and_reasoning_counts(self):
        data = (b'data: {"choices":[{"delta":{"role":"assistant"}}]}\n'
                b'data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\n')
        with mock.patch("urllib.request.urlopen", return_value=_FakeHTTPResp(data)), \
             mock.patch("time.monotonic", side_effect=[0.0, 0.001, 0.25]):
            elapsed, _ = prefix_replay._stream_once("http://mock.invalid", "test", [])
        self.assertEqual(elapsed, 250)

    def test_graceful_fallback_on_server_error(self):
        def fake_urlopen(req, timeout=180):
            raise urllib.error.HTTPError(req.full_url, 500, "Internal Error", {}, None)

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            res = prefix_replay.probe_prefix_replay(
                "http://127.0.0.1:8000/v1", "test-model", context_window=131072, target_chars=1000
            )
        self.assertFalse(res["available"])
        self.assertIn("500", res["reason"])


class RowAndBundleValidationTests(unittest.TestCase):
    def test_build_row_accepts_and_validates_v03_fields(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "fixture.rbz"
            key = bundle.keygen(Path(tmp) / "k.pem")
            res = make_fixture(out, run_id="test-v03-row", key=key, submitter="alice")

            # Legacy v0.1 result without v0.3 fields still builds cleanly.
            legacy_row = row_schema.build_row(res, "submissions/test-v03-row.rbz", "a" * 64, 1, "alice", "2026-12-11T00:00:00Z")
            self.assertNotIn("fidelity_tier", legacy_row)

            # v0.3 fields are copied cleanly when valid.
            v03 = json.loads(json.dumps(res))
            v03["fidelity_tier"] = "calibrated"
            v03["metrics"]["fidelity_nll"] = 1.425
            v03["metrics"]["prefill_32k_toks"] = 5320.5
            v03["metrics"]["cold_32k_ttft_ms"] = 6158.0
            v03["metrics"]["replay_32k_ttft_ms"] = 95.4
            v03["metrics"]["replay_32k_speedup_x"] = 64.55
            row = row_schema.build_row(v03, "submissions/test-v03-row.rbz", "a" * 64, 1, "alice", "2026-12-11T00:00:00Z")
            self.assertEqual(row["fidelity_tier"], "calibrated")
            self.assertEqual(row["metrics"]["prefill_32k_toks"], 5320.5)
            self.assertEqual(row["metrics"]["replay_32k_speedup_x"], 64.55)
            self.assertEqual(row["metrics"]["fidelity_nll"], 1.425)

            # Hostile/invalid fidelity_tier or out-of-range NLL is rejected.
            bad_tier = json.loads(json.dumps(v03))
            bad_tier["fidelity_tier"] = "ultra-lossless"
            with self.assertRaises(row_schema.RowError):
                row_schema.build_row(bad_tier, "submissions/test-v03-row.rbz", "a" * 64, 1, "alice", "2026-12-11T00:00:00Z")

            bad_nll = json.loads(json.dumps(v03))
            bad_nll["metrics"]["fidelity_nll"] = 999.0
            with self.assertRaises(row_schema.RowError):
                row_schema.build_row(bad_nll, "submissions/test-v03-row.rbz", "a" * 64, 1, "alice", "2026-12-11T00:00:00Z")

    def test_validate_catches_tampered_prefix_replay_or_nll(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "fixture.rbz"
            key = bundle.keygen(Path(tmp) / "k.pem")
            make_fixture(out, run_id="test-v03-val", key=key, submitter="alice")
            members = bundle.read(out)
            files = {k: v for k, v in members.items() if k not in (bundle.MANIFEST, bundle.SIGNATURE)}
            res = json.loads(files["result.json"])
            res["fidelity_tier"] = "calibrated"
            res["metrics"]["fidelity_nll"] = 1.5
            res["metrics"]["prefill_32k_toks"] = 5000.0
            res["metrics"]["cold_32k_ttft_ms"] = 6400.0
            res["metrics"]["replay_32k_ttft_ms"] = 80.0
            res["metrics"]["replay_32k_speedup_x"] = 80.0
            files["result.json"] = json.dumps(res).encode("utf-8")
            files["provenance/fidelity.json"] = json.dumps({"available": True, "mean_nll": 1.5, "tier": "calibrated"}).encode("utf-8")
            files["provenance/prefix_replay.json"] = json.dumps({
                "available": True,
                "prefill_32k_toks": 5000.0,
                "cold_ttft_ms": 6400.0,
                "replay_ttft_ms": 80.0,
                "replay_speedup_x": 80.0,
            }).encode("utf-8")

            good_rbz = Path(tmp) / "good.rbz"
            bundle.write(files, good_rbz, key, res["submitted_at"])
            rep, _ = validate.validate_members(bundle.read(good_rbz))
            self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

            # Now tamper with prefill_32k_toks in result.json without matching provenance.
            tampered_res = json.loads(files["result.json"])
            tampered_res["metrics"]["prefill_32k_toks"] = 99999.0
            files["result.json"] = json.dumps(tampered_res).encode("utf-8")
            bad_rbz = Path(tmp) / "bad.rbz"
            bundle.write(files, bad_rbz, key, res["submitted_at"])
            rep2, _ = validate.validate_members(bundle.read(bad_rbz))
            self.assertNotEqual(rep2.level, "valid")


class ThermalAndSpreadTests(unittest.TestCase):
    def test_decode_throttle_mask_nvml_and_multigpu_malformed(self):
        self.assertEqual(metrics.decode_throttle_mask("none"), {"events": [], "thermal_slowdown": False, "malformed": False})
        # 0x1 is gpu_idle (ignored); 0x400 is reliability_policy_limit (not thermal slowdown).
        idle_rel = metrics.decode_throttle_mask("0x401")
        self.assertEqual(idle_rel["events"], ["reliability_policy_limit"])
        self.assertFalse(idle_rel["thermal_slowdown"])
        self.assertFalse(idle_rel["malformed"])
        # 0x20 and 0x40 are thermal slowdown.
        sw_th = metrics.decode_throttle_mask("0x20")
        self.assertEqual(sw_th["events"], ["sw_thermal_slowdown"])
        self.assertTrue(sw_th["thermal_slowdown"])
        hw_th = metrics.decode_throttle_mask("0x44")
        self.assertEqual(hw_th["events"], ["hw_thermal_slowdown", "sw_power_cap"])
        self.assertTrue(hw_th["thermal_slowdown"])
        # Unknown future NVML bit preserved cleanly.
        unk = metrics.decode_throttle_mask("0x80000")
        self.assertEqual(unk["events"], ["unknown_0x80000"])
        self.assertFalse(unk["thermal_slowdown"])
        # Multi-GPU SparkLab sampler contamination (e.g. second GPU wattage mixed in) -> malformed, not thermal.
        bad = metrics.decode_throttle_mask("54.1 W")
        self.assertTrue(bad["malformed"])
        self.assertFalse(bad["thermal_slowdown"])

    def test_summarize_thermal_matches_real_drift_and_spread(self):
        csv_rows = [
            {"workload": "draftable", "concurrency": "1", "repeat": "1", "per_stream_wall_tok_s_median": "72.65", "temp_c_max": "62.0", "power_w_mean": "54.1", "power_w_max": "57.4", "sm_clock_min": "2444.0", "throttle_seen": "none", "gpu_samples": "10"},
            {"workload": "draftable", "concurrency": "1", "repeat": "2", "per_stream_wall_tok_s_median": "69.67", "temp_c_max": "70.0", "power_w_mean": "56.3", "power_w_max": "59.8", "sm_clock_min": "2489.0", "throttle_seen": "none", "gpu_samples": "10"},
            {"workload": "draftable", "concurrency": "1", "repeat": "3", "per_stream_wall_tok_s_median": "68.56", "temp_c_max": "72.0", "power_w_mean": "59.0", "power_w_max": "61.2", "sm_clock_min": "2437.0", "throttle_seen": "none", "gpu_samples": "10"},
            {"workload": "draftable", "concurrency": "4", "repeat": "1", "per_stream_wall_tok_s_median": "27.62", "temp_c_max": "70.0", "power_w_mean": "60.1", "power_w_max": "62.7", "sm_clock_min": "2476.0", "throttle_seen": "none", "gpu_samples": "10"},
            {"workload": "draftable", "concurrency": "4", "repeat": "2", "per_stream_wall_tok_s_median": "31.11", "temp_c_max": "72.0", "power_w_mean": "61.0", "power_w_max": "64.8", "sm_clock_min": "2450.0", "throttle_seen": "none", "gpu_samples": "10"},
            {"workload": "draftable", "concurrency": "4", "repeat": "3", "per_stream_wall_tok_s_median": "28.18", "temp_c_max": "73.0", "power_w_mean": "61.5", "power_w_max": "64.2", "sm_clock_min": "2440.0", "throttle_seen": "none", "gpu_samples": "10"},
        ]
        cb = {"available": True, "gpus": [{"index": 0, "temp_c": 50, "power_w": 48.77}]}
        ca = {"available": True, "gpus": [{"index": 0, "temp_c": 70, "power_w": 68.03}]}
        t = metrics.summarize_thermal(csv_rows, cb, ca)
        self.assertTrue(t["available"])
        self.assertTrue(t["has_gpu_telemetry"])
        self.assertEqual(t["before_temp_c"], 50.0)
        self.assertEqual(t["peak_temp_c"], 73.0)
        self.assertEqual(t["before_power_w"], 48.8)
        self.assertEqual(t["peak_power_w"], 64.8)
        self.assertEqual(t["min_sm_clock_mhz"], 2437.0)
        self.assertAlmostEqual(t["c1_draft_drift_pct"], -5.63, places=2)
        self.assertGreater(t["worst_spread_pct"], 5.0)
        self.assertFalse(t["thermal_slowdown"])

        clean = row_schema.sanitize_thermal(t)
        self.assertEqual(clean["peak_temp_c"], 73.0)
        self.assertEqual(len(clean["series"]), 2)

    def test_missing_gpu_telemetry_and_env_declarations(self):
        # Apple Silicon / AMD without nvidia-smi CSV columns still produces clean drift/spread summary.
        csv_rows = [
            {"workload": "draftable", "concurrency": "1", "repeat": "1", "per_stream_wall_tok_s_median": "50.0"},
            {"workload": "draftable", "concurrency": "1", "repeat": "2", "per_stream_wall_tok_s_median": "49.5"},
        ]
        t = metrics.summarize_thermal(csv_rows, {"available": False}, {"available": False})
        self.assertTrue(t["available"])
        self.assertFalse(t["has_gpu_telemetry"])
        self.assertAlmostEqual(t["c1_draft_drift_pct"], -1.0, places=2)

        # Environmental declarations validate strictly.
        row_schema.validate_run_metadata(
            model_repo="org/model",
            model_revision="a" * 40,
            quant="FP8",
            engine="vllm",
            hardware_class="spark-2x",
            ambient_c=22.5,
            wall_watts=185.0,
            wall_watts_idle=32.0,
            start_state="cold",
            fidelity_tier="calibrated",
        )
        with self.assertRaises(row_schema.RowError):
            row_schema.validate_run_metadata(
                model_repo="org/model",
                model_revision="a" * 40,
                quant="FP8",
                engine="vllm",
                hardware_class="spark-2x",
                start_state="hot",
            )
        with self.assertRaises(row_schema.RowError):
            row_schema.validate_run_metadata(
                model_repo="org/model",
                model_revision="a" * 40,
                quant="FP8",
                engine="vllm",
                hardware_class="spark-2x",
                wall_watts=-5.0,
            )

    def test_hfbot_comment_preserves_over_5pct_warning(self):
        rep = validate.Report()
        rep.add("rank", "Throughput repeat noise at or below 10%", True, "worst 5.9%, flagged over 5%")
        body = hfbot.comment(rep, "submissions/x.rbz", "published", "a" * 40, "b" * 40, "accepted")
        self.assertIn("flagged over 5%", body)


if __name__ == "__main__":
    unittest.main()
