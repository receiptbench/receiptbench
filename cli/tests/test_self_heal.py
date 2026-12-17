import argparse
from contextlib import ExitStack, redirect_stderr, redirect_stdout
import csv
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from receiptbench import bundle, capture, cli, harness, metrics, retok
from receiptbench.fixture import tool_eval_fixture
from receiptbench.pins import BUNDLE_FORMAT_V1, HARNESSES, MEASURE_SECONDS, NOISE_FAIL, SPARKLAB_SAMPLING, SPEC_VERSION
from receiptbench.validate import validate_members


class _FakeEncoding:
    def __init__(self, n):
        self.ids = list(range(n))


class _FixedCountTokenizer:
    def __init__(self, counts):
        self._counts = iter(counts)

    def encode(self, _text, add_special_tokens=False):
        return _FakeEncoding(next(self._counts))


class _RespBytes(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def _write_sparklab_csv(path, workload, c1_vals, c4_vals=None, c8_vals=None, use_wall=False, errs=0):
    c4_vals = c4_vals or [200.0, 201.0, 199.0]
    c8_vals = c8_vals or [320.0, 322.0, 318.0]
    fields = [
        "model", "git_hash", "engine", *SPARKLAB_SAMPLING, "workload", "concurrency", "repeat", "window_s",
        "requests_ok", "requests_err", "aggregate_tok_s",
        "per_stream_wall_tok_s_median", "ttft_p50_ms", "token_source",
    ]
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=fields)
    w.writeheader()
    for rep_idx in range(len(c1_vals)):
        for c, series in ((1, c1_vals), (4, c4_vals), (8, c8_vals)):
            val = series[rep_idx]
            w.writerow({
                "model": "org/model",
                "git_hash": HARNESSES["sparklab"]["commit"][:7],
                "engine": "vllm",
                **SPARKLAB_SAMPLING,
                "workload": workload,
                "concurrency": c,
                "repeat": rep_idx + 1,
                "window_s": MEASURE_SECONDS,
                "requests_ok": 10,
                "requests_err": errs,
                "aggregate_tok_s": 100.0 * c if use_wall else val,
                "per_stream_wall_tok_s_median": round(val / c, 4),
                "ttft_p50_ms": 40.0,
                "token_source": "usage",
            })
    path.write_text(buf.getvalue(), encoding="utf-8")


class SelfHealingRetokTests(unittest.TestCase):
    def _mock_responses(self, reported_counts):
        seq = iter(reported_counts)

        def fake_post(_url, _body, _api_key, _timeout):
            rep = next(seq)
            return {
                "choices": [{"message": {"reasoning_content": "thought ", "content": "answer"}}],
                "usage": {"completion_tokens": rep},
            }

        return fake_post

    def test_reasoning_model_two_token_diff_passes(self):
        # Exact Qwen4 PR #8 pattern: 128/128, 128/127, 128/128, 128/126 (diff=2 <= tol=4).
        tok = _FixedCountTokenizer([128, 127, 128, 126])
        with patch.object(retok, "_tokenizer", return_value=(tok, "Qwen/Qwen4-35B-A3B-FP8@main", None)), \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res = retok.recount("http://127.0.0.1:8000", "qwen4", "Qwen/Qwen4-35B-A3B-FP8", "a" * 40)

        self.assertTrue(res["available"])
        self.assertTrue(res["match"])
        self.assertEqual(len(res["samples"]), 4)
        self.assertEqual(res["samples"][3]["reported"], 128)
        self.assertEqual(res["samples"][3]["recounted"], 126)
        self.assertEqual(res["samples"][3]["diff"], 2)
        self.assertEqual(res["samples"][3]["tolerance"], 4)
        self.assertTrue(res["samples"][3]["match"])

    def test_tolerance_boundary_four_passes_five_fails(self):
        tok_ok = _FixedCountTokenizer([128, 128, 128, 124])
        with patch.object(retok, "_tokenizer", return_value=(tok_ok, "org/m@main", None)), \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res_ok = retok.recount("http://127.0.0.1:8000", "m", "org/m", "a" * 40)
        self.assertTrue(res_ok["match"])

        tok_bad = _FixedCountTokenizer([128, 128, 128, 123])
        with patch.object(retok, "_tokenizer", return_value=(tok_bad, "org/m@main", None)), \
             patch.object(retok, "_base_model_from_hf", return_value=None), \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res_bad = retok.recount("http://127.0.0.1:8000", "m", "org/m", "a" * 40)
        self.assertFalse(res_bad["match"])
        self.assertEqual(res_bad["samples"][3]["diff"], 5)
        self.assertEqual(res_bad["samples"][3]["tolerance"], 4)

    def test_fake_inflated_token_counter_still_fails(self):
        # Reported 128 vs recounted 100 (28 tokens off, >3% tolerance) MUST still fail.
        tok = _FixedCountTokenizer([100, 100, 100, 100])
        with patch.object(retok, "_tokenizer", return_value=(tok, "org/m@main", None)), \
             patch.object(retok, "_base_model_from_hf", return_value=None), \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res = retok.recount("http://127.0.0.1:8000", "m", "org/m", "a" * 40)

        self.assertTrue(res["available"])
        self.assertFalse(res["match"])
        self.assertEqual(res["samples"][0]["diff"], 28)
        self.assertEqual(res["samples"][0]["tolerance"], 4)
        self.assertIn("reported=128", res.get("reason", ""))
        self.assertIn("recounted=100", res.get("reason", ""))

    def test_base_model_tokenizer_self_heals_on_primary_mismatch(self):
        bad_primary = _FixedCountTokenizer([95, 92, 96, 94])
        good_base = _FixedCountTokenizer([128, 127, 128, 126])
        post_calls = []

        def counting_post(url, body, api_key, timeout):
            post_calls.append(body)
            return {
                "choices": [{"message": {"content": "hello world"}}],
                "usage": {"completion_tokens": 128},
            }

        def fake_tok(repo, revision, tokenizer_repo=None):
            if repo == "QuantOrg/Qwen4-35B-A3B-FP8":
                return bad_primary, "QuantOrg/Qwen4-35B-A3B-FP8@aaaaaaaaaaaa", None
            if repo == "Qwen/Qwen4-35B-A3B":
                return good_base, "Qwen/Qwen4-35B-A3B@main", None
            raise AssertionError(f"unexpected tokenizer lookup {repo}")

        with patch.object(retok, "_tokenizer", side_effect=fake_tok), \
             patch.object(retok, "_base_model_from_hf", return_value="Qwen/Qwen4-35B-A3B"), \
             patch.object(retok, "_post", side_effect=counting_post):
            res = retok.recount("http://127.0.0.1:8000", "qwen4", "QuantOrg/Qwen4-35B-A3B-FP8", "a" * 40)

        self.assertTrue(res["match"])
        self.assertEqual(len(post_calls), 4, "must reuse captured responses instead of querying server twice")
        self.assertIn("Qwen/Qwen4-35B-A3B@main", res["tokenizer_source"])
        self.assertIn("base_model fallback", res["tokenizer_source"])

    def test_explicit_tokenizer_repo_is_not_overridden_by_base_model(self):
        bad_explicit = _FixedCountTokenizer([90, 90, 90, 90])
        with patch.object(retok, "_tokenizer", return_value=(bad_explicit, "Custom/Tok@main", None)), \
             patch.object(retok, "_base_model_from_hf") as base_lookup, \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res = retok.recount(
                "http://127.0.0.1:8000", "qwen4", "QuantOrg/Qwen4-35B-A3B-FP8", "a" * 40,
                tokenizer_repo="Custom/Tok",
            )
        self.assertFalse(res["match"])
        base_lookup.assert_not_called()

    def test_base_model_fallback_still_fails_when_base_also_mismatches(self):
        bad_primary = _FixedCountTokenizer([90, 90, 90, 90])
        bad_base = _FixedCountTokenizer([95, 95, 95, 95])

        def fake_tok(repo, revision, tokenizer_repo=None):
            if repo == "QuantOrg/Fake-FP8":
                return bad_primary, "QuantOrg/Fake-FP8@aaaaaaaaaaaa", None
            return bad_base, "Base/Model@main", None

        with patch.object(retok, "_tokenizer", side_effect=fake_tok), \
             patch.object(retok, "_base_model_from_hf", return_value="Base/Model"), \
             patch.object(retok, "_post", side_effect=self._mock_responses([128, 128, 128, 128])):
            res = retok.recount("http://127.0.0.1:8000", "fake", "QuantOrg/Fake-FP8", "a" * 40)

        self.assertFalse(res["match"])
        self.assertEqual(res["tokenizer_source"], "QuantOrg/Fake-FP8@aaaaaaaaaaaa")
        self.assertEqual(res["samples"][0]["recounted"], 90)


@patch.object(capture, "active_external_clients", new=lambda port: 0)
@patch.object(capture, "gpus", new=lambda: [])
class FailFastAndWarmupTests(unittest.TestCase):
    def test_submit_fails_fast_when_retok_mismatches_before_sparklab(self):
        mismatch = {
            "available": True,
            "tokenizer_source": "org/model@aaaaaaaaaaaa",
            "samples": [{"reported": 128, "recounted": 100, "diff": 28, "tolerance": 4, "match": False}],
            "match": False,
            "reason": "sample 1: reported=128 vs recounted=100 (diff=28, tol=4)",
        }
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), \
             patch.object(cli.hub, "sign_in"), \
             patch.object(cli.hub, "whoami", return_value="alice"), \
             patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8000/v1/models", "model_ids": ["org/model"]}), \
             patch.object(capture, "detect_cluster_info", return_value={}), \
             patch.object(capture, "detect_hardware_class", return_value="rtx-4090"), \
             patch.object(capture, "check_chat_completion", return_value="http://127.0.0.1:8000/v1/chat/completions"), \
             patch.object(retok, "resolve_tokenizer_source", return_value=('{}', "org/model@aaaaaaaaaaaa", None)), \
             patch.object(retok, "recount", return_value=mismatch), \
             patch.object(cli.bundle, "keygen", return_value=Ed25519PrivateKey.generate()), \
             patch.object(cli.harness, "fetch") as mock_fetch, \
             patch.object(cli.harness, "warmup_server") as mock_warmup, \
             patch.object(cli.harness, "run_sparklab") as mock_sparklab:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run", "--submit",
                    "--base-url", "http://127.0.0.1:8000",
                    "--model-repo", "org/model",
                    "--revision", "a" * 40,
                    "--engine", "vllm",
                    "--quant", "FP8",
                    "--cooling", "stock air",
                ])

        msg = str(ctx.exception)
        self.assertIn("reported=128", msg)
        self.assertIn("recounted=100", msg)
        self.assertIn("--tokenizer-repo", msg)
        mock_fetch.assert_not_called()
        mock_warmup.assert_not_called()
        mock_sparklab.assert_not_called()

    def test_submit_fails_fast_when_retok_unavailable(self):
        unavail = {
            "available": False,
            "reason": "tokenizer.json not found on org/gguf or base_model (HTTPError); pass --tokenizer-repo ORG/BASE-MODEL",
            "match": None,
        }
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), \
             patch.object(cli.sys, "stdin", io.StringIO()), \
             patch.object(cli.hub, "sign_in"), \
             patch.object(cli.hub, "whoami", return_value="alice"), \
             patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8000/v1/models", "model_ids": ["org/gguf"]}), \
             patch.object(capture, "detect_cluster_info", return_value={}), \
             patch.object(capture, "detect_hardware_class", return_value="rtx-4090"), \
             patch.object(capture, "check_chat_completion", return_value="http://127.0.0.1:8000/v1/chat/completions"), \
             patch.object(retok, "resolve_tokenizer_source", return_value=(None, None, unavail["reason"])), \
             patch.object(retok, "recount", return_value=unavail), \
             patch.object(cli.bundle, "keygen", return_value=Ed25519PrivateKey.generate()), \
             patch.object(cli.harness, "run_sparklab") as mock_sparklab:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run", "--submit",
                    "--base-url", "http://127.0.0.1:8000",
                    "--model-repo", "org/gguf",
                    "--revision", "a" * 40,
                    "--engine", "llamacpp",
                    "--quant", "Q4_K_M",
                    "--cooling", "stock air",
                ])

        self.assertIn("--tokenizer-repo", str(ctx.exception))
        mock_sparklab.assert_not_called()

    def _enter_certified_mocks(self, stack, tmp, **overrides):
        defaults = [
            patch.object(cli.sys, "stdin", io.StringIO()),
            patch.object(cli.hub, "current_token", return_value=None),
            patch.object(cli.fidelity, "probe_teacher_forced_nll", return_value={"available": False}),
            patch.object(cli.prefix_replay, "probe_prefix_replay", return_value={"available": False, "status": "skipped"}),
            patch.object(cli.probes_v2, "probe_staggered_c4", return_value={"schema_version": 1, "available": False, "skipped": True, "status": "skipped", "repeats": []}),
            patch.object(cli.probes_v2, "probe_batch_parity", return_value={"schema_version": 1, "available": False, "status": "skipped", "passed": None, "tokens_compared": 0, "tokens_matched": 0, "top1_match_rate": None, "mean_kl": None, "per_prompt": []}),
            patch.object(cli.probes_v2, "probe_vision", return_value={"schema_version": 1, "total_count": 3, "available": False, "status": "not_applicable", "passed_count": 0, "checks": []}),
            patch.object(cli.probes_v2, "probe_context_boundary", return_value={"schema_version": 1, "available": False, "skipped": True, "status": "skipped", "boundary_accepted": None, "probed_ctx": None}),
            patch.object(cli.disclosure, "collect_rank_provenance", return_value=[]),
            patch.object(capture, "inspect_local_processes", return_value={}),
            patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8000/v1/models", "model_ids": ["org/model"]}),
            patch.object(capture, "detect_cluster_info", return_value={}),
            patch.object(capture, "detect_hardware_class", return_value="rtx-4090"),
            patch.object(capture, "check_chat_completion", return_value="http://127.0.0.1:8000/v1/chat/completions"),
            patch.object(capture, "clocks", return_value={"available": True}),
            patch.object(capture, "idle_proof", return_value={"listening": {"available": True}}),
            patch.object(capture, "link_state", return_value={"available": False}),
            patch.object(capture, "kernel_errors", return_value={"available": True, "lines": []}),
            patch.object(capture, "container_digest", return_value={"available": False}),
            patch.object(capture, "hf_weight_hashes", return_value={"files": {"m.safetensors": "b" * 64}}),
            patch.object(capture, "gpus", return_value=[]),
            patch.object(capture, "system", return_value={"kernel": "test", "os": "Linux"}),
            patch.object(capture, "cuda_version", return_value=None),
            patch.object(retok, "resolve_tokenizer_source", return_value=('{}', "org/model@main", None)),
            patch.object(cli.bundle, "keygen", return_value=Ed25519PrivateKey.generate()),
            patch.object(cli.harness, "fetch", side_effect=lambda name: (tmp, {"head": HARNESSES[name]["commit"], "clean": True})),
        ]
        for cm in defaults:
            stack.enter_context(cm)
        for cm in overrides.values():
            stack.enter_context(cm)

    def test_certified_run_orders_retok_before_warmup_and_sparklab(self):
        events = []
        tmp = Path(tempfile.mkdtemp())
        d_csv = tmp / "draftable.csv"
        a_csv = tmp / "adversarial.csv"
        _write_sparklab_csv(d_csv, "draftable", [100.0, 101.0, 99.0])
        _write_sparklab_csv(a_csv, "adversarial", [80.0, 81.0, 79.0])
        t_think = tmp / "tool-eval-think.json"
        t_no = tmp / "tool-eval-no_think.json"
        t_think.write_bytes(tool_eval_fixture("org/model", True, 82))
        t_no.write_bytes(tool_eval_fixture("org/model", False, 80))
        out_rbz = tmp / "out.rbz"

        def rec_retok(*a, **kw):
            events.append("retok")
            return {"available": True, "tokenizer_source": "org/model@main", "samples": [], "match": True}

        def rec_warmup(*a, **kw):
            events.append("warmup")
            return 4

        def rec_sparklab(*a, **kw):
            events.append("sparklab")
            return [d_csv, a_csv]

        def rec_tooleval(*a, **kw):
            events.append("tool_eval")
            return {"think": t_think, "no_think": t_no}

        with ExitStack() as stack:
            stack.enter_context(redirect_stdout(io.StringIO()))
            stack.enter_context(redirect_stderr(io.StringIO()))
            self._enter_certified_mocks(
                stack, tmp,
                retok=patch.object(retok, "recount", side_effect=rec_retok),
                warmup=patch.object(cli.harness, "warmup_server", side_effect=rec_warmup),
                sparklab=patch.object(cli.harness, "run_sparklab", side_effect=rec_sparklab),
                tooleval=patch.object(cli.harness, "run_tool_eval", side_effect=rec_tooleval),
            )
            cli.main([
                "run",
                "--base-url", "http://127.0.0.1:8000",
                "--model-repo", "org/model",
                "--revision", "a" * 40,
                "--engine", "vllm",
                "--quant", "FP8",
                "--cooling", "stock air",
                "--out", str(out_rbz),
            ])

        self.assertEqual(events, ["retok", "warmup", "sparklab", "tool_eval"])
        rep, _ = validate_members(bundle.read(out_rbz))
        self.assertEqual(rep.level, "valid")

    def test_non_submit_warns_and_continues_when_retok_mismatches(self):
        tmp = Path(tempfile.mkdtemp())
        d_csv = tmp / "draftable.csv"
        a_csv = tmp / "adversarial.csv"
        _write_sparklab_csv(d_csv, "draftable", [100.0, 101.0, 99.0])
        _write_sparklab_csv(a_csv, "adversarial", [80.0, 81.0, 79.0])
        t_think = tmp / "tool-eval-think.json"
        t_no = tmp / "tool-eval-no_think.json"
        t_think.write_bytes(tool_eval_fixture("org/model", True, 82))
        t_no.write_bytes(tool_eval_fixture("org/model", False, 80))
        out_rbz = tmp / "local.rbz"
        mismatch = {
            "available": True,
            "tokenizer_source": "org/model@main",
            "samples": [{"reported": 128, "recounted": 100, "diff": 28, "tolerance": 4, "match": False}],
            "match": False,
        }
        err_buf = io.StringIO()
        with ExitStack() as stack:
            stack.enter_context(redirect_stdout(io.StringIO()))
            stack.enter_context(redirect_stderr(err_buf))
            self._enter_certified_mocks(
                stack, tmp,
                retok=patch.object(retok, "recount", return_value=mismatch),
                warmup=patch.object(cli.harness, "warmup_server", return_value=4),
                sparklab=patch.object(cli.harness, "run_sparklab", return_value=[d_csv, a_csv]),
                tooleval=patch.object(cli.harness, "run_tool_eval", return_value={"think": t_think, "no_think": t_no}),
            )
            cli.main([
                "run",
                "--base-url", "http://127.0.0.1:8000",
                "--model-repo", "org/model",
                "--revision", "a" * 40,
                "--engine", "vllm",
                "--quant", "FP8",
                "--cooling", "stock air",
                "--out", str(out_rbz),
            ])

        self.assertIn("Warning:", err_buf.getvalue())
        self.assertTrue(out_rbz.exists())
        rep, _ = validate_members(bundle.read(out_rbz))
        self.assertEqual(rep.level, "submitted")

    def test_certified_python_floor_fails_before_sign_in(self):
        args = argparse.Namespace(quick=False, dry_run=False, submit=True)
        with patch.object(cli.sys, "version_info", (3, 10, 0)), patch.object(cli.hub, "sign_in") as sign_in:
            with self.assertRaisesRegex(SystemExit, "Python 3.11 or newer"):
                cli.cmd_run(args)
        sign_in.assert_not_called()

    def test_tool_eval_uses_selected_model_in_both_modes(self):
        args = argparse.Namespace(
            base_url="http://127.0.0.1:8000", served_model="selected-alias", model_repo="org/model",
        )
        tmp = Path(tempfile.mkdtemp())
        with patch.object(harness, "cache_dir", return_value=tmp), patch.object(Path, "exists", return_value=True), \
                patch("subprocess.run") as subprocess_run:
            harness.run_tool_eval(tmp, args, tmp)
        first, second = [call.args[0] for call in subprocess_run.call_args_list]
        for cmd in (first, second):
            self.assertEqual(cmd[cmd.index("--model") + 1], "selected-alias")
        self.assertNotIn("--no-think", first)
        self.assertIn("--no-think", second)

    def test_warmup_server_sends_four_requests_and_is_best_effort(self):
        seen = []

        def fake_open(req, timeout=30):
            payload = json.loads(req.data.decode("utf-8"))
            seen.append((req.full_url, payload, timeout))
            return _RespBytes(b'{"choices":[]}')

        with patch("urllib.request.urlopen", side_effect=fake_open):
            ok = harness.warmup_server("http://127.0.0.1:8000", "qwen4")

        self.assertEqual(ok, 4)
        self.assertEqual(len(seen), 4)
        for url, payload, _t in seen:
            self.assertEqual(url, "http://127.0.0.1:8000/v1/chat/completions")
            self.assertEqual(payload["model"], "qwen4")
            self.assertEqual(payload["max_tokens"], 32)
            self.assertEqual(payload["temperature"], 0)

        with patch("urllib.request.urlopen", side_effect=OSError("connection reset")):
            ok_fail = harness.warmup_server("http://127.0.0.1:8000", "qwen4")
        self.assertEqual(ok_fail, 0)


class WarmRetrySparklabTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.args = argparse.Namespace(
            base_url="http://127.0.0.1:8000",
            served_model="qwen4",
            model_repo="Qwen/Qwen4-35B-A3B-FP8",
            engine="vllm",
        )

    def test_noisy_workload_auto_retries_once_and_keeps_cleaner_warm_csv(self):
        calls = []

        def fake_sub(cmd, check=True):
            wl = cmd[cmd.index("--workload") + 1]
            outdir = Path(cmd[cmd.index("--outdir") + 1])
            calls.append((wl, outdir))
            if wl == "draftable" and sum(1 for w, _ in calls if w == "draftable") == 1:
                # Cold-start repeat 1 matching Qwen4 PR #8 (~11.7% spread > 10% NOISE_FAIL)
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [53.82, 62.22, 66.90])
            elif wl == "draftable":
                # Warm retry (~0.8% spread)
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [65.0, 65.5, 66.0])
            else:
                _write_sparklab_csv(outdir / "adversarial.csv", "adversarial", [60.0, 60.5, 61.0])

        with redirect_stderr(io.StringIO()), patch("subprocess.run", side_effect=fake_sub):
            csvs = harness.run_sparklab(Path("/tmp/spark"), self.args, self.tmp, quick=False)

        self.assertEqual([w for w, _ in calls], ["draftable", "draftable", "adversarial"])
        self.assertEqual(len(csvs), 2)
        d_rows = metrics.parse_csv((self.tmp / "draftable.csv").read_text(encoding="utf-8"))
        self.assertLessEqual(metrics.workload_worst_spread(d_rows), NOISE_FAIL)
        s = metrics.summarize(d_rows)
        self.assertEqual(s["repeat_values"]["c1_draftable_toks"], [65.0, 65.5, 66.0])
        self.assertFalse((self.tmp / "_retry_draftable").exists())

    def test_auto_retry_caps_at_one_and_keeps_lower_spread_attempt(self):
        calls = []

        def fake_sub(cmd, check=True):
            wl = cmd[cmd.index("--workload") + 1]
            outdir = Path(cmd[cmd.index("--outdir") + 1])
            calls.append(wl)
            if wl == "draftable" and calls.count("draftable") == 1:
                # 12% spread
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [88.0, 100.0, 112.0])
            elif wl == "draftable":
                # Even noisier 20% spread -> must NOT retry again and must keep attempt 1!
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [80.0, 100.0, 120.0])
            else:
                _write_sparklab_csv(outdir / "adversarial.csv", "adversarial", [80.0, 80.5, 81.0])

        with redirect_stderr(io.StringIO()), patch("subprocess.run", side_effect=fake_sub):
            csvs = harness.run_sparklab(Path("/tmp/spark"), self.args, self.tmp, quick=False)

        self.assertEqual(calls, ["draftable", "draftable", "adversarial"])
        self.assertEqual(len(csvs), 2)
        d_rows = metrics.parse_csv((self.tmp / "draftable.csv").read_text(encoding="utf-8"))
        self.assertEqual(metrics.summarize(d_rows)["repeat_values"]["c1_draftable_toks"], [88.0, 100.0, 112.0])

    def test_warm_retry_keeps_zero_error_initial_over_errored_retry(self):
        calls = []

        def fake_sub(cmd, check=True):
            wl = cmd[cmd.index("--workload") + 1]
            outdir = Path(cmd[cmd.index("--outdir") + 1])
            calls.append(wl)
            if wl == "draftable" and calls.count("draftable") == 1:
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [88.0, 100.0, 112.0], errs=0)
            elif wl == "draftable":
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [99.0, 100.0, 101.0], errs=1)
            else:
                _write_sparklab_csv(outdir / "adversarial.csv", "adversarial", [80.0, 80.5, 81.0], errs=0)

        with redirect_stderr(io.StringIO()), patch("subprocess.run", side_effect=fake_sub):
            harness.run_sparklab(Path("/tmp/spark"), self.args, self.tmp, quick=False)

        d_rows = metrics.parse_csv((self.tmp / "draftable.csv").read_text(encoding="utf-8"))
        self.assertEqual(metrics.summarize(d_rows)["error_count"], 0)
        self.assertEqual(metrics.summarize(d_rows)["repeat_values"]["c1_draftable_toks"], [88.0, 100.0, 112.0])

    def test_never_retries_in_quick_mode(self):
        calls = []

        def fake_sub(cmd, check=True):
            wl = cmd[cmd.index("--workload") + 1]
            outdir = Path(cmd[cmd.index("--outdir") + 1])
            calls.append(wl)
            # Even if noisy data appeared, quick=True must NEVER retry.
            _write_sparklab_csv(outdir / f"{wl}.csv", wl, [50.0, 100.0, 150.0])

        with redirect_stderr(io.StringIO()), patch("subprocess.run", side_effect=fake_sub):
            csvs = harness.run_sparklab(Path("/tmp/spark"), self.args, self.tmp, quick=True)

        self.assertEqual(calls, ["draftable", "adversarial"])
        self.assertEqual(len(csvs), 2)

    def test_detects_noise_using_per_stream_wall_tok_s_median(self):
        calls = []

        def fake_sub(cmd, check=True):
            wl = cmd[cmd.index("--workload") + 1]
            outdir = Path(cmd[cmd.index("--outdir") + 1])
            calls.append(wl)
            if wl == "draftable" and calls.count("draftable") == 1:
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [53.82, 62.22, 66.90], use_wall=True)
            elif wl == "draftable":
                _write_sparklab_csv(outdir / "draftable.csv", "draftable", [65.0, 65.5, 66.0], use_wall=True)
            else:
                _write_sparklab_csv(outdir / "adversarial.csv", "adversarial", [60.0, 60.5, 61.0], use_wall=True)

        with redirect_stderr(io.StringIO()), patch("subprocess.run", side_effect=fake_sub):
            harness.run_sparklab(Path("/tmp/spark"), self.args, self.tmp, quick=False)

        self.assertEqual(calls, ["draftable", "draftable", "adversarial"])

    def test_validator_still_rejects_over_10_percent_spread(self):
        # Tamper-evident guarantee: validate.py NOISE_FAIL remains strictly 10%.
        key = Ed25519PrivateKey.generate()
        d_path = self.tmp / "d.csv"
        a_path = self.tmp / "a.csv"
        _write_sparklab_csv(d_path, "draftable", [53.82, 62.22, 66.90])
        _write_sparklab_csv(a_path, "adversarial", [60.0, 60.5, 61.0])
        files = {
            "raw/draftable.csv": d_path.read_bytes(),
            "raw/adversarial.csv": a_path.read_bytes(),
            "raw/tool-eval-think.json": tool_eval_fixture("org/model", True, 82),
            "raw/tool-eval-no_think.json": tool_eval_fixture("org/model", False, 80),
        }
        rows = [r for n, v in files.items() if n.endswith(".csv") for r in metrics.parse_csv(v.decode())]
        s = metrics.summarize(rows)
        result = {
            "run_id": "test", "submitter": "alice", "spec_version": SPEC_VERSION, "dry_run": False,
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
            "provenance": {
                "clocks_before": {"available": True}, "clocks_after": {"available": True},
                "idle": {"listening": {"available": True}}, "kernel_errors": {"available": True, "lines": []},
                "weights": {"files": {"model.safetensors": "b" * 64}},
            },
        }
        files["result.json"] = json.dumps(result).encode()
        rbz = self.tmp / "noisy.rbz"
        bundle.write(files, rbz, key, "2026-12-10T00:00:00+00:00", bundle_format=BUNDLE_FORMAT_V1)
        rep, _ = validate_members(bundle.read(rbz))
        self.assertEqual(rep.level, "submitted")
        noise_check = [c for c in rep.checks if "repeat noise" in c["label"].lower()][0]
        self.assertFalse(noise_check["ok"])


if __name__ == "__main__":
    unittest.main()
