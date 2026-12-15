import argparse
import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch

from receiptbench import capture, cli, harness


class _FakeResp(io.BytesIO):
    def __init__(self, payload, status=200):
        super().__init__(json.dumps(payload).encode("utf-8"))
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class PreflightAndZeroFormTests(unittest.TestCase):
    def test_resolve_hf_revision_valid(self):
        sha = "a" * 40
        with patch("urllib.request.urlopen", return_value=_FakeResp({"sha": sha})) as m:
            got = capture.resolve_hf_revision("Qwen/Qwen3-32B")
        self.assertEqual(got, sha)
        self.assertEqual(m.call_args[0][0], "https://huggingface.co/api/models/Qwen/Qwen3-32B")

    def test_resolve_hf_revision_rejects_bad_sha(self):
        with patch("urllib.request.urlopen", return_value=_FakeResp({"sha": "short"})):
            with self.assertRaises(RuntimeError):
                capture.resolve_hf_revision("Qwen/Qwen3-32B")

    def test_check_openai_endpoint_normalizes_and_parses_models(self):
        with patch("urllib.request.urlopen", return_value=_FakeResp({"data": [{"id": "qwen3:32b"}]})) as m:
            url, ids = capture.check_openai_endpoint("http://localhost:8000")
        self.assertEqual(url, "http://localhost:8000/v1/models")
        self.assertEqual(ids, ["qwen3:32b"])
        self.assertEqual(m.call_args_list[0][0][0].full_url, "http://localhost:8000/v1/models")

        with patch("urllib.request.urlopen", return_value=_FakeResp({"data": []})) as m2:
            url2, ids2 = capture.check_openai_endpoint("http://localhost:8000/v1/")
        self.assertEqual(url2, "http://localhost:8000/v1/models")
        self.assertEqual(ids2, [])
        self.assertEqual(m2.call_args_list[0][0][0].full_url, "http://localhost:8000/v1/models")

    def test_check_openai_endpoint_fails_fast(self):
        with patch("urllib.request.urlopen", side_effect=OSError("Connection refused")):
            with self.assertRaises(RuntimeError) as ctx:
                capture.check_openai_endpoint("http://127.0.0.1:9999")
        self.assertIn("Preflight failed", str(ctx.exception))

    def test_discover_local_server_picks_first_live_port(self):
        def fake_check(base, timeout=1.5):
            if base.endswith(":11434"):
                return base + "/v1/models", ["qwen3:32b"]
            raise RuntimeError("down")

        with patch.object(capture, "check_openai_endpoint", side_effect=fake_check):
            url, ids = capture.discover_local_server()
        self.assertEqual(url, "http://127.0.0.1:11434/v1")
        self.assertEqual(ids, ["qwen3:32b"])

    def test_discovery_skips_servers_with_no_models(self):
        with patch.object(capture, "check_openai_endpoint", side_effect=[("", []), ("", ["ready"])]):
            self.assertEqual(capture.discover_local_server(["http://empty", "http://ready"], probe_listening=False),
                             ("http://ready/v1", ["ready"]))

    def test_explicit_model_controls_metadata_even_when_another_model_is_loaded(self):
        target = "org/second-Q4_K_M"
        payload = {"data": [
            {"id": "org/first-FP8", "context_window": 1024, "status": {"value": "loaded"}},
            {"id": target, "owned_by": "tensorfold", "context_window": 65536},
        ]}
        for flag in ("--served-model", "--model-repo"):
            with self.subTest(flag=flag), patch.object(cli, "cmd_run") as run, \
                 patch("urllib.request.urlopen", return_value=_FakeResp(payload)), \
                 patch.object(capture, "_get_json", return_value=None), \
                 patch.object(capture, "inspect_local_processes") as inspect:
                cli.main(["run", "--quick", "--base-url", "http://localhost:1234", flag, target])
                args = run.call_args.args[0]
                cli._fill_run_args(args, interactive=False)
                self.assertEqual(args.model_repo, target)
                self.assertEqual(args.engine, "tensorfold")
                self.assertEqual(args.quant, "Q4_K_M")
                self.assertEqual(args.context_window, 65536)
                inspect.assert_not_called()

    def test_snapshot_repo_takes_priority_over_slash_alias_unless_overridden(self):
        sha = "b" * 40
        payload = {"data": [{"id": "vendor/alias", "root": "/fake/models--org--real-BF16/snapshots/" + sha}]}
        for override in (False, True):
            with self.subTest(override=override), patch.object(cli, "cmd_run") as run, \
                 patch("urllib.request.urlopen", return_value=_FakeResp(payload)), \
                 patch.object(capture, "_get_json", return_value=None), \
                 patch.object(capture, "resolve_hf_revision", return_value="a" * 40) as resolve:
                extra = ["--model-repo", "manual/repo"] if override else []
                cli.main(["run", "--base-url", "http://mock.invalid", "--engine", "vllm",
                          "--cooling", "air", "--quant", "BF16", *extra])
                args = run.call_args.args[0]
                cli._fill_run_args(args, interactive=False)
                self.assertEqual(args.served_model, "vendor/alias")
                self.assertEqual(args.model_repo, "manual/repo" if override else "org/real-BF16")
                self.assertEqual(args.revision, "a" * 40 if override else sha)
                self.assertEqual(resolve.call_count, int(override))

    def test_snapshot_repo_matching_another_served_id_never_switches_the_request(self):
        sha = "c" * 40
        payload = {"data": [
            {"id": "vendor/alias", "root": "/hf/models--org--real-BF16/snapshots/" + sha,
             "context_window": 4096, "status": {"value": "loaded"}},
            {"id": "org/real-BF16", "context_window": 32768},
        ]}
        for quick in (False, True):
            with self.subTest(quick=quick), patch.object(cli, "cmd_run") as run, \
                 patch("urllib.request.urlopen", return_value=_FakeResp(payload)), \
                 patch.object(capture, "_get_json", return_value=None), \
                 patch.object(capture, "resolve_hf_revision") as resolve:
                cli.main(["run", "--base-url", "http://mock.invalid", "--engine", "vllm",
                          "--cooling", "air", *(["--quick"] if quick else [])])
                args = run.call_args.args[0]
                cli._fill_run_args(args, interactive=False)
                self.assertEqual((args.served_model, args.model_repo), ("vendor/alias", "org/real-BF16"))
                self.assertEqual((args.quant, args.context_window), ("BF16", 4096))
                if not quick:
                    self.assertEqual(args.revision, sha)
                resolve.assert_not_called()

    def test_auxiliary_paths_never_supply_the_primary_model_snapshot(self):
        secondary = "/fake/models--org--draft-FP8/snapshots/" + "d" * 40
        main = "/fake/models--org--main-BF16/snapshots/" + "a" * 40
        for cmd in (["vllm", "serve", "org/primary", "--tokenizer", secondary],
                    ["llama-server", "--model", "/fake/main.gguf", "--model-draft", secondary],
                    ["python", "-m", "sglang.launch_server", "--tokenizer-path=" + secondary]):
            info = capture._parse_engine_cmdline(cmd)
            self.assertIsNone(info["model_repo"])
            self.assertIsNone(info["model_revision"])
            self.assertIsNone(info["quant"])
        info = capture._parse_engine_cmdline(["python", "-m", "sglang.launch_server",
                                              "--tokenizer-path", secondary, "--model-path=" + main])
        self.assertEqual((info["model_repo"], info["model_revision"]), ("org/main-BF16", "a" * 40))

    def test_interactive_choice_selects_metadata_before_suggesting_repo(self):
        target = "org/second-Q4_K_M"
        payload = {"data": [
            {"id": "org/first-FP8", "context_window": 1024, "status": {"value": "loaded"}},
            {"id": target, "owned_by": "tensorfold", "context_window": 65536},
        ]}
        with patch.object(cli, "cmd_run") as run, patch.object(capture, "_get_json", return_value=None), \
             patch("urllib.request.urlopen", return_value=_FakeResp(payload)) as models:
            cli.main(["run", "--base-url", "http://mock.invalid", "--revision", "a" * 40, "--cooling", "air"])
            args = run.call_args.args[0]
            answers = iter(["2", ""])
            cli._fill_run_args(args, interactive=True, ask=lambda prompt: next(answers))
        models.assert_called_once()
        self.assertEqual((args.served_model, args.model_repo), (target, target))
        self.assertEqual((args.engine, args.quant, args.context_window), ("tensorfold", "Q4_K_M", 65536))

    def test_unknown_served_alias_does_not_inherit_another_models_defaults(self):
        with patch("urllib.request.urlopen", return_value=_FakeResp({"data": [{"id": "org/wrong-FP8"}]})), \
             patch.object(capture, "_get_json", return_value={"model_path": "wrong-FP8", "context_length": 2048}):
            info = capture.inspect_openai_endpoint("http://example.invalid", served_model="alias")
            self.assertIsNone(info["quant"])
            self.assertIsNone(info["context_window"])

    def test_ambiguous_repo_needs_a_served_model(self):
        with patch.object(cli, "cmd_run") as run, \
             patch.object(capture, "inspect_openai_endpoint", return_value={"model_ids": ["first", "second"]}):
            cli.main(["run", "--base-url", "http://example.invalid", "--model-repo", "org/unknown"])
            with self.assertRaisesRegex(SystemExit, "--served-model"):
                cli._fill_run_args(run.call_args.args[0], interactive=False)

    def test_ollama_metadata_matches_the_requested_model(self):
        status = {"models": [{"name": "wrong", "context_length": 1024},
                             {"model": "target", "context_length": 8192, "details": {"quantization_level": "Q8_0"}}]}
        with patch("urllib.request.urlopen", return_value=_FakeResp({"data": [{"id": "wrong"}, {"id": "target"}]})), \
             patch.object(capture, "_get_json", side_effect=lambda url: status if url.endswith("/api/ps") else None):
            info = capture.inspect_openai_endpoint("http://example.invalid", served_model="target")
            self.assertEqual((info["context_window"], info["quant"]), (8192, "Q8_0"))

    def test_unrelated_server_processes_cannot_supply_launch_settings(self):
        processes = "llama-server --port 1111 --dtype BF16\nllama-server --port 2222 --dtype FP8 -c 65536 -ctk q4_0"
        with patch.object(capture, "sh", return_value=processes):
            self.assertEqual(capture.inspect_local_processes()["ports"], [1111, 2222])
            self.assertEqual(capture.inspect_local_processes(3333), {})
            first = capture.inspect_local_processes(1111)
            self.assertEqual(first["ports"], [1111])
            self.assertIsNone(first["context_window"])
            self.assertEqual(first["launch_args"], ["--port", "1111", "--dtype", "BF16"])
            second = capture.inspect_local_processes(2222)
            self.assertEqual(cli.fidelity.infer_fidelity_tier("BF16", second["launch_args"]), "lossy")
        for alias in ("-ctk", "-ctv"):
            self.assertEqual(cli.redact_args([alias, "/private/path"]), [alias, "<redacted>"])
            self.assertEqual(cli.fidelity.infer_fidelity_tier("BF16", cli.redact_args([alias + "=q4_0"])), "lossy")

    def test_fill_run_args_auto_detects_served_model_and_prompts_only_gaps(self):
        args = argparse.Namespace(
            base_url="",
            model_repo="",
            revision="",
            served_model=None,
            engine="",
            quant="",
            cooling="",
            context_window=None,
            dry_run=False,
        )
        answers = iter(["", "Q4_K_M", "stock air"])
        sha = "b" * 40
        with patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "discover_local_server", return_value=("http://127.0.0.1:8080", ["qwen3-32b.gguf"])), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8080/v1/models", "model_ids": ["qwen3-32b.gguf"], "engine": "llamacpp", "context_window": 32768}), \
             patch.object(capture, "search_hf_models", return_value=["Qwen/Qwen3-32B", "unsloth/Qwen3-32B-GGUF"]), \
             patch.object(capture, "resolve_hf_revision", return_value=sha), \
             patch.object(cli.sys, "stderr", io.StringIO()) as stderr:
            cli._fill_run_args(args, ask=lambda _p: next(answers), interactive=True)
        self.assertIn("--launch-args --", stderr.getvalue())
        self.assertEqual(args.base_url, "http://127.0.0.1:8080/v1")
        self.assertEqual(args.model_repo, "Qwen/Qwen3-32B")
        self.assertEqual(args.served_model, "qwen3-32b.gguf")
        self.assertEqual(args.engine, "llamacpp")
        self.assertEqual(args.context_window, 32768)
        self.assertEqual(args.quant, "Q4_K_M")
        self.assertEqual(args.cooling, "stock air")
        self.assertEqual(args.revision, sha)

    def test_inspect_openai_endpoint_parses_llamaswap_metadata(self):
        payload = {
            "data": [{
                "id": "qwen4-35b-a3b-abliterated",
                "owned_by": "llama-swap",
                "context_window": 32768,
                "meta": {"llamaswap": {"upstream": "llama-server"}, "n_ctx": 32768},
                "status": {"value": "loaded"},
            }]
        }
        with patch("urllib.request.urlopen", return_value=_FakeResp(payload)):
            info = capture.inspect_openai_endpoint("http://127.0.0.1:8091")
        self.assertEqual(info["model_ids"], ["qwen4-35b-a3b-abliterated"])
        self.assertEqual(info["engine"], "llamacpp")
        self.assertEqual(info["context_window"], 32768)

    def test_cli_run_preflight_stops_before_harness_fetch(self):
        with patch.object(cli.hub, "sign_in"), \
             patch.object(cli.hub, "whoami", return_value="alice"), \
             patch.object(capture, "inspect_openai_endpoint", side_effect=RuntimeError("Preflight failed: unreachable")), \
             patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run",
                    "--submit",
                    "--base-url", "http://127.0.0.1:9999",
                    "--model-repo", "org/model",
                    "--engine", "vllm",
                    "--quant", "FP8",
                ])
        self.assertIn("Preflight failed", str(ctx.exception))
        fetch.assert_not_called()

    def test_venv_bin_resolves_windows_and_posix(self):
        v = Path("/tmp/venv")
        with patch.object(harness.sys, "platform", "linux"):
            self.assertEqual(harness._venv_bin(v, "python"), v / "bin" / "python")
        with patch.object(harness.sys, "platform", "win32"):
            self.assertEqual(harness._venv_bin(v, "python").parent.name, "Scripts")

    def test_format_markdown_receipt_contains_metrics_and_link(self):
        md = capture.format_markdown_receipt({
            "run_id": "test-123",
            "model_repo": "Qwen/Qwen3-32B",
            "model_revision": "c" * 40,
            "quant": "Q4_K_M",
            "hardware": {"hardware_class": "rtx-4090"},
            "software": {"engine": "llamacpp"},
            "metrics": {"c1_draftable_toks": 88.4, "c4_agg_toks": 210.2, "ttft_ms_p50": 145, "quality_score": 74.5},
        })
        self.assertIn("Qwen/Qwen3-32B", md)
        self.assertIn("88.4", md)
        self.assertIn("https://receiptbench.dev/run/test-123", md)

    def test_quick_receipt_and_dependency_help_pin_the_running_version(self):
        md = capture.format_markdown_receipt({"quick": True})
        target = f"receiptbench[hub]=={cli.__version__}"
        self.assertIn(f'uvx --from "{target}" receiptbench run --submit', md)
        with patch.dict("sys.modules", {"tokenizers": None}):
            _, _, error = cli.retok._tokenizer("org/model", "main")
        self.assertIn(f'python -m pip install "{target}"', error)

    def test_detect_hardware_class_multigpu_amd_and_custom(self):
        for names in (["RTX 5090", "RTX 4090"], ["RTX 4090"] * 3, ["RTX 3090"] * 8,
                      ["RTX 5080"] * 2, ["RTX PRO BLACKWELL"] * 4):
            with self.subTest(names=names), patch.object(capture, "gpus", return_value=[{"name": n} for n in names]):
                self.assertEqual(capture.detect_hardware_class(1), "custom")
        with patch.object(capture, "gpus", return_value=[{"name": "NVIDIA GeForce RTX 3090"}, {"name": "NVIDIA GeForce RTX 3090"}]):
            self.assertEqual(capture.detect_hardware_class(1), "rtx-3090-2x")
        with patch.object(capture, "gpus", return_value=[{"name": "NVIDIA GeForce RTX 5090"}] * 4):
            self.assertEqual(capture.detect_hardware_class(1), "rtx-5090-4x")
        with patch.object(capture, "gpus", return_value=[]), \
             patch.object(capture, "system", return_value={"cpu": "AMD Ryzen AI Max+ 395"}):
            self.assertEqual(capture.detect_hardware_class(1), "amd-strix-halo")
        with patch.object(capture, "gpus", return_value=[]), \
             patch.object(capture, "system", return_value={"cpu": "Generic x86_64"}), \
             patch.object(capture, "sh", return_value="GPU[0] : Card series: Radeon RX 7900 XTX\nGPU[1] : Card series: Radeon RX 7900 XTX"):
            self.assertEqual(capture.detect_hardware_class(1), "amd-7900-xtx-2x")
        with patch.object(capture, "gpus", return_value=[]), \
             patch.object(capture, "system", return_value={"cpu": "Generic x86_64"}), \
             patch.object(capture, "sh", return_value=None):
            self.assertEqual(capture.detect_hardware_class(1), "custom")

    def test_custom_rocm_inventory_keeps_card_names_and_counts(self):
        products = "\n".join(f"GPU[{i}] : Card series: Radeon RX 7900 XTX" for i in range(3))
        products += "\nGPU[1] : Card series: Radeon RX 7900 XTX\nGPU[1] : Card model: duplicate"
        with patch.object(capture, "sh", side_effect=[None, products]):
            cards = capture.gpus()
        self.assertEqual([g["name"] for g in cards], ["Radeon RX 7900 XTX"] * 3)
        self.assertEqual(capture.detect_hardware_class(1, cards), "custom")
        self.assertEqual(capture.detect_hardware_class(1, cards[:2]), "amd-7900-xtx-2x")
        self.assertEqual(capture.detect_hardware_class(1, cards[:1]), "amd-7900-xtx")

    def test_mixed_vendors_and_incomplete_inventory_never_imply_one_card(self):
        products = "GPU[0] : Card series : AMD Radeon RX 7900 XTX"
        with patch.object(capture, "sh", side_effect=["NVIDIA RTX 4090,1,200,2050", products]):
            cards = capture.gpus()
        self.assertEqual([c["name"] for c in cards], ["NVIDIA RTX 4090", "AMD Radeon RX 7900 XTX"])
        self.assertEqual(capture.detect_hardware_class(1, cards), "custom")
        self.assertTrue(cli.requires_nvidia_proof("custom", [c["name"] for c in cards]))
        for name in ("Unknown", "N/A", "Not available", ""):
            with patch.object(capture, "sh", side_effect=[None, products + "\nGPU[1] : Card series : " + name]):
                cards = capture.gpus()
            self.assertEqual(len(cards), 2)
            self.assertEqual(capture.detect_hardware_class(1, cards), "custom")

    def test_indexed_device_with_missing_series_remains_in_inventory(self):
        products = "GPU[0] : Card series : Radeon RX 7900 XTX\nGPU[1] : Card model : Unknown"
        with patch.object(capture, "sh", side_effect=[None, products]):
            cards = capture.gpus()
        self.assertEqual([card["name"] for card in cards], ["Radeon RX 7900 XTX", "Unknown"])
        self.assertEqual(capture.detect_hardware_class(1, cards), "custom")

    def test_listening_ports_falls_back_to_windows_netstat(self):
        sample = "  TCP    0.0.0.0:8000           0.0.0.0:0              LISTENING       1234\n  TCP    127.0.0.1:11434        0.0.0.0:0              LISTENING       5678\n"
        def fake_sh(cmd):
            if cmd[0] == "netstat":
                return sample
            return None

        with patch.object(capture, "sh", side_effect=fake_sh):
            res = capture.listening_ports()
        self.assertTrue(res["available"])
        self.assertEqual(res["source"], "netstat")
        self.assertEqual(res["ports"], [8000, 11434])

    def test_infer_quant_patterns(self):
        self.assertEqual(capture.infer_quant("Qwen3-32B-UD-Q4_K_XL.gguf"), "UD-Q4_K_XL")
        self.assertEqual(capture.infer_quant("model-Q4_K_M.gguf"), "Q4_K_M")
        self.assertEqual(capture.infer_quant("DeepSeek-V3-FP8"), "FP8")
        self.assertEqual(capture.infer_quant("EXL3-3.0bpw"), "EXL3-3.0bpw")
        self.assertEqual(capture.infer_quant("Qwen3-32B-AWQ-4bit"), "AWQ-4bit")
        self.assertIsNone(capture.infer_quant("qwen4-35b-a3b-abliterated"))

    def test_read_gguf_quant_binary_header(self):
        import struct
        import tempfile
        with tempfile.NamedTemporaryFile(suffix=".gguf", delete=False) as tf:
            # GGUF v3 header: magic, version=3, n_tensors=0, n_kv=1, key="general.file_type", type=4(uint32), val=15(Q4_K_M)
            key = b"general.file_type"
            tf.write(b"GGUF")
            tf.write(struct.pack("<IQQ", 3, 0, 1))
            tf.write(struct.pack("<Q", len(key)) + key)
            tf.write(struct.pack("<II", 4, 15))
            path = Path(tf.name)
        try:
            self.assertEqual(capture.read_gguf_quant(path), "Q4_K_M")
        finally:
            path.unlink(missing_ok=True)

    def test_parse_engine_cmdline_llamaswap_and_llama_server(self):
        swap = capture._parse_engine_cmdline(["llama-swap.exe", "-config", "C:\\secret\\config.yaml", "-listen", "0.0.0.0:8091"])
        self.assertEqual(swap["ports"], [8091])
        self.assertEqual(swap["engine"], "llamacpp")

        srv = capture._parse_engine_cmdline([
            "llama-server.exe", "--port", "5800", "-m", "C:\\models\\Qwen4-35B-A3B-abliterated-Mix-33G.gguf",
            "--spec-type", "draft-mtp", "--flash-attn", "on", "--cache-type-k", "q8_0", "--cache-type-v", "q8_0",
            "-c", "65536", "-ngl", "99",
        ])
        self.assertEqual(srv["engine"], "llamacpp")
        self.assertEqual(srv["ports"], [5800])
        self.assertEqual(srv["quant"], "Mix-33G")
        self.assertEqual(srv["context_window"], 65536)
        self.assertEqual(srv["spec_decoding"], "mtp")
        self.assertIn("--cache-type-k", srv["launch_args"])
        self.assertIn("q8_0", srv["launch_args"])
        self.assertNotIn("C:\\models\\Qwen4-35B-A3B-abliterated-Mix-33G.gguf", " ".join(srv["launch_args"]))

    def test_detect_rtx_4070_ti_and_5070_ti(self):
        with patch.object(capture, "gpus", return_value=[{"name": "NVIDIA GeForce RTX 4070 Ti"}]):
            self.assertEqual(capture.detect_hardware_class(1), "rtx-4070-ti")
        with patch.object(capture, "gpus", return_value=[{"name": "NVIDIA GeForce RTX 5070 Ti"}]):
            self.assertEqual(capture.detect_hardware_class(1), "rtx-5070-ti")

    def test_normalize_openai_base_url(self):
        self.assertEqual(capture.normalize_openai_base_url("http://127.0.0.1:8091"), "http://127.0.0.1:8091/v1")
        self.assertEqual(capture.normalize_openai_base_url("http://127.0.0.1:8091/"), "http://127.0.0.1:8091/v1")
        self.assertEqual(capture.normalize_openai_base_url("http://127.0.0.1:8091/v1/"), "http://127.0.0.1:8091/v1")

    def test_check_chat_completion_passes_and_fails_fast_on_404(self):
        import urllib.error

        class _SseResp(io.BytesIO):
            status = 200
            def __enter__(self): return self
            def __exit__(self, *a): return False

        stream = b'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"choices":[]}\n\ndata: [DONE]\n\n'
        with patch("urllib.request.urlopen", return_value=_SseResp(stream)) as m:
            url = capture.check_chat_completion("http://127.0.0.1:8091", "qwen4")
        self.assertEqual(json.loads(m.call_args[0][0].data)["max_tokens"], 4)
        self.assertEqual(url, "http://127.0.0.1:8091/v1/chat/completions")
        self.assertEqual(m.call_args[0][0].full_url, "http://127.0.0.1:8091/v1/chat/completions")

        err = urllib.error.HTTPError("http://127.0.0.1:8091/v1/chat/completions", 404, "Not Found", {}, io.BytesIO(b"model not found"))
        with patch("urllib.request.urlopen", side_effect=err):
            with self.assertRaises(RuntimeError) as ctx:
                capture.check_chat_completion("http://127.0.0.1:8091", "bad-model")
        self.assertIn("HTTP 404", str(ctx.exception))
        self.assertIn("model not found", str(ctx.exception))

    def test_chat_preflight_rejects_non_chat_and_in_band_errors(self):
        for response in (b"", b"<html>Login</html>", b"data: [DONE]\n", b"data: {bad}\n",
                         b'data: {"choices":[]}\n', b'data: {"error":{"message":"no model"}}\n',
                         b'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\ndata: {"error":{}}\n',
                         b":" * 65537):
            with self.subTest(size=len(response)), patch("urllib.request.urlopen", return_value=io.BytesIO(response)):
                with self.assertRaisesRegex(RuntimeError, "Chat preflight failed"):
                    capture.check_chat_completion("http://mock.invalid", "example")

    def test_stream_requires_text_and_allows_reasoning_and_usage_events(self):
        for delta in ({}, {"role": "assistant"}, {"content": True}, {"content": "  "},
                      {"reasoning_content": []}, {"reasoning": "ok"}, {"reasoning_content": "ok"}):
            data = json.dumps({"choices": [{"delta": delta}]}).encode()
            stream = b'data: ' + data + b'\n\ndata: {"choices":[]}\n\ndata: [DONE]\n'
            with self.subTest(delta=delta), patch("urllib.request.urlopen", return_value=io.BytesIO(stream)):
                if "ok" in delta.values():
                    capture.check_chat_completion("http://mock.invalid", "example")
                else:
                    with self.assertRaisesRegex(RuntimeError, "no streamed text"):
                        capture.check_chat_completion("http://mock.invalid", "example")

    def test_invalid_run_options_exit_before_auth_or_discovery(self):
        with patch.object(cli.hub, "sign_in") as auth, patch.object(cli, "_fill_run_args") as discover:
            for url in ("bad url", "http://a:0", "http://a:", "https://a:65536", "file:///tmp",
                        "http://user@example.com", "http://a/#", "https://proxy?q=1", "http://[::"):
                with self.subTest(url=url), self.assertRaisesRegex(SystemExit, "--base-url"):
                    cli.main(["run", "--submit", "--base-url", url])
            with self.assertRaisesRegex(SystemExit, "--dry-run"):
                cli.main(["run", "--dry-run", "--submit"])
            auth.assert_not_called()
            discover.assert_not_called()
        for url in ("https://proxy.example/path/v1", "http://localhost:8000", "http://[::1]:8080"):
            cli._check_base_url(url)

    def test_launch_flags_do_not_change_benchmark_options(self):
        with patch.object(cli, "cmd_run") as run:
            tail = ["--parallel", "8", "--ctx-size", "4096", "--submit"]
            cli.main(["run", "--parallelism", "TP2", "--launch-args", "--", *tail])
            parsed = run.call_args.args[0]
            self.assertEqual(parsed.parallelism, "TP2")
            self.assertFalse(parsed.submit)
            self.assertEqual(parsed.launch_args, tail)
            cli.main(["run", "--launch-args", "legacy", "value", "--quick"])
            self.assertEqual(run.call_args.args[0].launch_args, ["legacy", "value"])
            self.assertTrue(run.call_args.args[0].quick)
            with patch.object(cli.sys, "stderr", io.StringIO()), self.assertRaises(SystemExit):
                cli.main(["run", "--launch-args", "--parallel", "8"])
            self.assertEqual(run.call_count, 2)

    def test_quick_cannot_be_combined_with_submit(self):
        with self.assertRaises(SystemExit) as ctx:
            cli.main(["run", "--quick", "--submit"])
        self.assertIn("--quick", str(ctx.exception))

    def test_quick_mode_fills_without_prompts_and_skips_hf_lookup(self):
        args = argparse.Namespace(
            base_url="", model_repo="", revision="", served_model=None,
            engine="", quant="", cooling="", context_window=None,
            dry_run=False, quick=True,
        )
        with patch.object(capture, "inspect_local_processes", return_value={"ports": [8091], "engine": "llamacpp", "quant": "Mix-33G"}), \
             patch.object(capture, "discover_local_server", return_value=("http://127.0.0.1:8091/v1", ["qwen4-35b"])), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8091/v1/models", "model_ids": ["qwen4-35b"], "engine": "llamacpp", "context_window": 32768}), \
             patch.object(capture, "resolve_hf_revision") as res_hf:
            cli._fill_run_args(args, ask=lambda _p: (_ for _ in ()).throw(AssertionError("should not prompt")), interactive=True)
        res_hf.assert_not_called()
        self.assertEqual(args.base_url, "http://127.0.0.1:8091/v1")
        self.assertEqual(args.model_repo, "qwen4-35b")
        self.assertEqual(args.quant, "Mix-33G")

    def test_run_sparklab_passes_normalized_v1_and_window_flags(self):
        args = argparse.Namespace(base_url="http://127.0.0.1:8091", served_model="m", model_repo="org/m", engine="llamacpp")
        with patch("subprocess.run") as sub:
            harness.run_sparklab(Path("/tmp/spark"), args, Path("/tmp/out"), quick=False)
        cmd = sub.call_args_list[0][0][0]
        self.assertIn("http://127.0.0.1:8091/v1", cmd)
        self.assertIn("--warmup-seconds", cmd)
        self.assertIn("10", cmd)
        self.assertIn("--measure-seconds", cmd)
        self.assertIn("45", cmd)

        with patch("subprocess.run") as sub_q:
            harness.run_sparklab(Path("/tmp/spark"), args, Path("/tmp/out"), quick=True)
        cmd_q = sub_q.call_args_list[0][0][0]
        self.assertIn("--measure-seconds", cmd_q)
        self.assertIn("15", cmd_q)
        self.assertIn("--repeats", cmd_q)
        self.assertIn("1", cmd_q)

    def test_parse_qsfp_eeprom_and_docker_detection(self):
        sample = """
        Identifier                                : 0x11 (QSFP28)
        Transceiver technology                    : Passive Copper
        Length (Copper or Active cable)           : 1m
        """
        self.assertEqual(capture.parse_qsfp_eeprom(sample, speed_gbps=200), "QSFP28 200G Passive Copper DAC 1m")

        docker_out = "my-vllm\tvllm/vllm-openai:latest\t0.0.0.0:8000->8000/tcp\npostgres\tpostgres:16\t5432/tcp\n"
        with patch.object(capture, "sh", return_value=docker_out):
            self.assertEqual(capture.detect_docker_container(port=8000), "my-vllm")

    def test_container_selection_requires_the_host_tcp_port_or_one_unmapped_engine(self):
        mapped = "box\tvllm\t0.0.0.0:1234->8000/tcp, :::1234->8000/tcp\n"
        with patch.object(capture, "sh", return_value=mapped):
            self.assertIsNone(capture.detect_docker_container(port=8000))
            self.assertEqual(capture.detect_docker_container(port=1234), "box")
        with patch.object(capture, "sh", return_value=mapped + "a\tvllm\t\n" + "b\tsglang\t\n"):
            self.assertIsNone(capture.detect_docker_container(port=8000))
        self.assertEqual(cli._server_port("https://localhost/v1"), 443)
        self.assertEqual(cli._server_port("http://localhost/v1"), 80)
        self.assertEqual(cli._server_port("http://[::1]:1234"), 1234)

    def test_docker_selection_respects_the_target_bind_address(self):
        containers = "lan\tvllm\t192.168.0.3:80->8000/tcp\nlocal\tvllm\t127.0.0.1:80->8000/tcp\n"
        with patch.object(capture, "sh", return_value=containers):
            self.assertEqual(capture.detect_docker_container(80), "local")
            self.assertIsNone(capture.detect_docker_container(80, "::1"))
        with patch.object(capture, "sh", return_value=containers + "ipv6\tvllm\t[::1]:80->8000/tcp\n"):
            self.assertIsNone(capture.detect_docker_container(80))
            self.assertEqual(capture.detect_docker_container(80, "::1"), "ipv6")
            self.assertEqual(capture.detect_docker_container(80, "127.0.0.1"), "local")

    def test_low_parallel_warning_helper(self):
        self.assertEqual(cli._low_parallel_warning(["-c", "65536", "-np", "2"]), 2)
        self.assertIsNone(cli._low_parallel_warning(["-c", "65536", "-np", "8"]))

    def test_retok_falls_back_to_hf_base_model_for_gguf_repos(self):
        import urllib.error
        from receiptbench import retok

        def fake_open(url, timeout=60):
            if "orcarouter/model-GGUF" in url and "tokenizer.json" in url:
                raise urllib.error.HTTPError(url, 404, "Not Found", {}, io.BytesIO(b""))
            if "api/models/orcarouter/model-GGUF" in url:
                return _FakeResp({"cardData": {"base_model": "Qwen/Qwen3-32B"}})
            if "Qwen/Qwen3-32B/resolve/main/tokenizer.json" in url:
                return _FakeResp({"version": "1.0"})
            raise AssertionError("unexpected url " + url)

        with patch("urllib.request.urlopen", side_effect=fake_open):
            raw, src, err = retok.resolve_tokenizer_source("orcarouter/model-GGUF", "a" * 40)
        self.assertIsNone(err)
        self.assertIn("Qwen/Qwen3-32B@main", src)
        self.assertIn("version", raw)

    def test_discover_local_server_probes_listening_ports_and_matches_tensorfold(self):
        def fake_check(base, timeout=1.5):
            if base == "http://127.0.0.1:9001":
                return base + "/v1/models", ["org/custom-model"]
            raise RuntimeError("nope")

        with patch.object(capture, "check_openai_endpoint", side_effect=fake_check), \
             patch.object(capture, "listening_ports", return_value={"available": True, "ports": [22, 5432, 9001]}):
            url, ids = capture.discover_local_server()
        self.assertEqual(url, "http://127.0.0.1:9001/v1")
        self.assertEqual(ids, ["org/custom-model"])

        docker_out = (
            "sparkDash\tsparkdash-sparkdash\t\tdocker-entrypoint.sh\n"
            "tensorfold-serve\tcustom-img\t\t/opt/tensorfold/native\n"
        )
        with patch.object(capture, "sh", return_value=docker_out):
            self.assertEqual(capture.detect_docker_container(port=9001), "tensorfold-serve")

    def test_parse_hf_cache_path_and_generic_server_autodetect(self):
        sha = "c" * 40
        repo, rev = capture.parse_hf_cache_path(f"/hf/hub/models--ExampleOrg--Model-EXL3-3.0bpw/snapshots/{sha}")
        self.assertEqual(repo, "ExampleOrg/Model-EXL3-3.0bpw")
        self.assertEqual(rev, sha)

        w_repo, w_rev = capture.parse_hf_cache_path(rf"C:\hf\hub\models--Qwen--Qwen3-32B-FP8\snapshots\{sha}")
        self.assertEqual(w_repo, "Qwen/Qwen3-32B-FP8")
        self.assertEqual(w_rev, sha)

        self.assertEqual(capture.parse_hf_cache_path("/models/local-only.gguf"), (None, None))

        cmd = [
            "/opt/custom/bin/serve-native",
            "serve",
            f"/hf/hub/models--ExampleOrg--Model-EXL3-3.0bpw/snapshots/{sha}",
            "--host", "0.0.0.0",
            "--port", "8897",
            "--name", "custom-alias",
            "--context", "131072",
        ]
        parsed = capture._parse_engine_cmdline(cmd, allow_generic_hf=True)
        self.assertEqual(parsed["engine"], "other")
        self.assertEqual(parsed["ports"], [8897])
        self.assertEqual(parsed["model_repo"], "ExampleOrg/Model-EXL3-3.0bpw")
        self.assertEqual(parsed["model_revision"], sha)
        self.assertEqual(parsed["quant"], "EXL3-3.0bpw")
        self.assertEqual(parsed["context_window"], 131072)
        self.assertFalse(any("models--" in tok for tok in parsed["launch_args"]))

    def test_non_interactive_autofill_from_hf_cache_snapshot(self):
        sha = "d" * 40
        args = argparse.Namespace(
            dry_run=False,
            quick=False,
            base_url=None,
            model_repo=None,
            served_model=None,
            revision="",
            engine=None,
            engine_version="",
            quant=None,
            cooling="stock air",
            context_window=None,
            parallelism=None,
            spec_decoding="none",
            launch_args=[],
        )
        proc_meta = {
            "ports": [8897],
            "engine": "other",
            "model_repo": "ExampleOrg/Model-EXL3-3.0bpw",
            "model_revision": sha,
            "quant": "EXL3-3.0bpw",
            "context_window": 131072,
            "parallelism": None,
            "spec_decoding": None,
            "launch_args": [],
        }
        with patch.object(capture, "inspect_local_processes", return_value=proc_meta), \
             patch.object(capture, "discover_local_server", return_value=("http://127.0.0.1:8897/v1", ["custom-alias"])), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8897/v1/models", "model_ids": ["custom-alias"], "engine": None, "engine_version": "custom-srv"}), \
             patch.object(capture, "resolve_hf_revision") as res_hf:
            cli._fill_run_args(args, interactive=False)
        self.assertEqual(args.model_repo, "ExampleOrg/Model-EXL3-3.0bpw")
        self.assertEqual(args.served_model, "custom-alias")
        self.assertEqual(args.revision, sha)
        self.assertEqual(args.engine, "other")
        self.assertEqual(args.quant, "EXL3-3.0bpw")
        self.assertEqual(args.context_window, 131072)
        res_hf.assert_not_called()

    def test_kernel_errors_uses_since_window_and_ignores_no_entries(self):
        seen = []

        def fake_sh(cmd, timeout=20):
            seen.append(cmd)
            return "-- No entries --\n\n"

        with patch.object(capture, "sh", side_effect=fake_sh):
            res = capture.kernel_errors(since="2026-12-10T03:45:56+00:00")
        self.assertTrue(res["available"])
        self.assertEqual(res["lines"], [])
        self.assertEqual(res["since"], "2026-12-10T03:45:56+00:00")
        self.assertTrue(any(a.startswith("--since=@") for a in seen[0]))

    def test_sanitize_run_args_strips_crlf_from_cable_and_cooling(self):
        args = argparse.Namespace(
            cable="QSFP 200G DAC 1m\r",
            cooling="stock air\r\n",
            model_repo="Org/Model\r",
            notes="line1\r\nline2\r",
        )
        cli._sanitize_run_args(args)
        self.assertEqual(args.cable, "QSFP 200G DAC 1m")
        self.assertEqual(args.cooling, "stock air")
        self.assertEqual(args.model_repo, "Org/Model")
        self.assertEqual(args.notes, "line1\nline2")

    def test_run_without_submit_rejects_submitter_mismatch_at_preflight(self):
        with patch.object(cli.hub, "current_token", return_value="cached"), \
             patch.object(cli.hub, "whoami", return_value="randomllama"), \
             patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run",
                    "--base-url", "http://127.0.0.1:8898",
                    "--model-repo", "org/model",
                    "--engine", "other",
                    "--quant", "EXL3",
                    "--cooling", "stock air",
                    "--submitter", "random-llama",
                ])
        self.assertIn("does not match your saved Hugging Face login", str(ctx.exception))
        fetch.assert_not_called()

    def test_preflight_saved_submitter_autofills_when_omitted(self):
        args = argparse.Namespace(dry_run=False, submit=False, submitter="")
        with patch.object(cli.hub, "current_token", return_value="cached"), \
             patch.object(cli.hub, "whoami", return_value="randomllama"):
            cli._preflight_saved_submitter(args, is_quick=False, is_tty=False)
        self.assertEqual(args.submitter, "randomllama")

        args_case = argparse.Namespace(dry_run=False, submit=False, submitter="RandomLlama")
        with patch.object(cli.hub, "current_token", return_value="cached"), \
             patch.object(cli.hub, "whoami", return_value="randomllama"):
            cli._preflight_saved_submitter(args_case, is_quick=False, is_tty=False)
        self.assertEqual(args_case.submitter, "randomllama")

    def test_resolve_out_path_handles_existing_directory_and_creates_parents(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            resolved = cli._resolve_out_path(d, "8971ba19-8a82-4ede-a684-df137154fe66")
            self.assertEqual(resolved, Path(d) / "receiptbench-8971ba19.rbz")

            nested = Path(d) / "sub" / "nested" / "custom.rbz"
            resolved_nested = cli._resolve_out_path(str(nested), "8971ba19-8a82-4ede-a684-df137154fe66")
            self.assertEqual(resolved_nested, nested)
            self.assertTrue(nested.parent.is_dir())

    def test_non_interactive_certified_run_fails_fast_when_cooling_missing(self):
        args = argparse.Namespace(
            base_url="http://127.0.0.1:8898",
            model_repo="org/model",
            revision="a" * 40,
            served_model="model",
            engine="other",
            quant="EXL3",
            cooling="",
            context_window=8192,
            dry_run=False,
            quick=False,
        )
        with patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8898/v1/models", "model_ids": ["model"]}):
            with self.assertRaises(SystemExit) as ctx:
                cli._fill_run_args(args, interactive=False)
        self.assertIn("Missing --cooling", str(ctx.exception))

    def test_active_external_clients_counts_only_non_loopback_peers(self):
        ss_out = (
            "0 0 127.0.0.1:8898 127.0.0.1:43400\n"
            "0 0 [::1]:8898 [::1]:43401\n"
            "0 0 100.75.41.6:8898 100.114.23.9:51234\n"
            "0 0 10.10.10.1:8898 10.10.10.2:55100\n"
        )
        with patch.object(capture, "sh", return_value=ss_out):
            self.assertEqual(capture.active_external_clients(8898), 2)

        win_out = (
            "  TCP    127.0.0.1:8898         127.0.0.1:50001        ESTABLISHED     1234\n"
            "  TCP    192.168.1.5:8898       192.168.1.99:50002     ESTABLISHED     1234\n"
            "  TCP    0.0.0.0:8898           0.0.0.0:0              LISTENING       1234\n"
        )
        def fake_win_sh(cmd, timeout=5):
            return win_out if cmd[0] == "netstat" else None
        with patch.object(capture, "sh", side_effect=fake_win_sh):
            self.assertEqual(capture.active_external_clients(8898), 1)

    def test_submit_check_blocks_saved_hf_submitter_mismatch(self):
        import tempfile
        from contextlib import redirect_stdout
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from test_bundle import make_bundle

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "b.rbz"
            make_bundle(p, Ed25519PrivateKey.generate(), submitted_at="2026-12-09T00:00:00Z")  # default submitter is "alice"
            out_buf = io.StringIO()
            with patch.object(cli.hub, "current_token", return_value="cached"), \
                 patch.object(cli.hub, "whoami", return_value="bob"), \
                 patch.object(cli.hub, "sign_in") as sign_in, \
                 redirect_stdout(out_buf):
                with self.assertRaises(SystemExit) as ctx:
                    cli.submit_bundle(p, check_only=True)
                sign_in.assert_not_called()
        self.assertNotIn("Local checks passed", out_buf.getvalue())
        self.assertIn("does not match your saved Hugging Face login", str(ctx.exception))

    def test_submit_check_blocks_missing_username_before_sign_in(self):
        rep = type("Report", (), {"level": "valid"})()
        with patch.object(cli.bundle, "read", return_value={}), \
             patch.object(cli, "validate_members", return_value=(rep, {"submitter": ""})), \
             patch.object(cli.row_schema, "check_result_size"), \
             patch.object(cli.hub, "sign_in") as sign_in:
            with self.assertRaisesRegex(SystemExit, "has no Hugging Face username"):
                cli.submit_bundle(Path("unused.rbz"), check_only=True)
            sign_in.assert_not_called()

    def test_submit_check_blocks_missing_timestamp(self):
        import tempfile
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from test_bundle import make_bundle

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "missing-timestamp.rbz"
            make_bundle(p, Ed25519PrivateKey.generate(), submitted_at=None)
            with self.assertRaisesRegex(SystemExit, "submitted_at"):
                cli.submit_bundle(p, check_only=True)

    @patch.object(cli.sys, "stdin", io.StringIO())
    @patch.object(capture, "gpus", new=lambda: [])
    def test_run_rejects_invalid_quant_and_recipe_url_at_second_1(self):
        with patch.object(cli.hub, "current_token", return_value=None), \
             patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8898/v1/models", "model_ids": ["GLM-5.3-Flash"]}), \
             patch.object(capture, "detect_cluster_info", return_value={}), \
             patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run",
                    "--base-url", "http://127.0.0.1:8898",
                    "--model-repo", "Mia-AiLab/GLM-5.3-Flash-EXL3-4bpw-TensorFold",
                    "--revision", "a" * 40,
                    "--engine", "other",
                    "--quant", "EXL3-4bpw (HEAD=q4, DENSE=q4, CoalMax)",
                    "--cooling", "stock air",
                    "--cable", "QSFP 200G DAC",
                    "--hardware-class", "spark-2x",
                ])
        self.assertIn("quant", str(ctx.exception))
        self.assertIn("A-Za-z0-9._+-", str(ctx.exception))
        fetch.assert_not_called()

    def test_reject_oversize_launch_args_before_streaming_or_harness_fetch(self):
        with patch.object(cli, "_preflight_saved_submitter"), patch.object(capture, "gpus", return_value=[]), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"model_ids": ["org/model"]}), \
             patch.object(capture, "check_chat_completion") as chat, patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaisesRegex(SystemExit, "launch_args.*64"):
                cli.main(["run", "--base-url", "https://mock.invalid", "--hardware-class", "custom",
                          "--model-repo", "org/model", "--revision", "a" * 40, "--quant", "FP8",
                          "--engine", "vllm", "--cooling", "air", "--launch-args", "--",
                          *(["--parallel", "8"] * 33)])
            chat.assert_not_called()
            fetch.assert_not_called()

    def test_validate_run_metadata_catches_bot_schema_errors_and_accepts_valid(self):
        from receiptbench import rows as row_schema
        base = dict(
            model_repo="Mia-AiLab/GLM-5.3-Flash-EXL3-4bpw-TensorFold",
            model_revision="76c0b5173166d2795dd48860f45d8224817f894c",
            quant="EXL3-4bpw-M1e",
            engine="other",
            hardware_class="spark-2x",
            submitter="randomllama",
            context_window=1048576,
            draft_model_repo="incoai/GLM-5.3-Flash-DFlash2",
            draft_model_revision="bf582e4eacc1810f76656d1811693ff6c6737d2a",
            recipe_url="https://github.com/random-llama/dgx-spark-glm53-1000gbs-recipe",
            parallelism="TP2",
            interconnect="ConnectX-7 200GbE RoCE v2",
            cable="200GbE QSFP112 ConnectX-7 RoCE v2 DAC",
            engine_version="TensorFold 1.3.0 (81de26f6 + 1104 + Patch 0017)",
            spec_decoding="draft",
        )
        row_schema.validate_run_metadata(**base)  # must not raise
        row_schema.validate_run_metadata(**base, launch_args=["x" * 300] * 64)
        row_schema.validate_run_metadata(**base, gpus=["RTX 5090"] * 16)

        for bad_field, bad_val in (
            ("quant", "EXL3 4bpw"),
            ("quant", "A" * 33),
            ("recipe_url", "http://example.com/not-https"),
            ("engine_version", "x" * 101),
            ("model_repo", "no-slash-repo"),
            ("launch_args", ["x" * 301]),
            ("gpus", ["RTX 4090"] + ["AMD MI300X"] * 16),
        ):
            bad = dict(base)
            bad[bad_field] = bad_val
            with self.assertRaises(row_schema.RowError, msg=f"expected RowError for {bad_field}={bad_val!r}"):
                row_schema.validate_run_metadata(**bad)

    def test_submit_blocks_bundle_that_fails_bot_row_schema(self):
        import tempfile
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from test_bundle import make_bundle

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "bad_quant.rbz"
            make_bundle(p, Ed25519PrivateKey.generate(), quant="EXL3-4bpw (too long and has spaces!!)")
            with self.assertRaises(SystemExit) as ctx:
                cli.submit_bundle(p, check_only=True)
        self.assertIn("would be rejected by the ReceiptBench bot", str(ctx.exception))
        self.assertIn("quant", str(ctx.exception))

    def test_submit_blocks_submitted_level_bundle_on_upload(self):
        import tempfile
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from test_bundle import make_bundle

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "short_window.rbz"
            make_bundle(p, Ed25519PrivateKey.generate(), window_s=15)  # fails rank check -> level: submitted
            for check_only in (False, True):
                with self.subTest(check_only=check_only), self.assertRaises(SystemExit) as ctx:
                    cli.submit_bundle(p, check_only=check_only)
                self.assertIn("failed Certified rank checks", str(ctx.exception))

    @patch.object(cli.sys, "stdin", io.StringIO())
    @patch.object(capture, "gpus", new=lambda: [])
    def test_run_fails_fast_when_weight_hashes_unavailable_on_hf(self):
        with patch.object(cli.hub, "current_token", return_value=None), \
             patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8898/v1/models", "model_ids": ["m"]}), \
             patch.object(capture, "detect_cluster_info", return_value={}), \
             patch.object(capture, "check_chat_completion", return_value="http://127.0.0.1:8898/v1/chat/completions"), \
             patch.object(capture, "active_external_clients", return_value=0), \
             patch.object(cli.retok, "resolve_tokenizer_source", return_value=("{}", "org/m@main", None)), \
             patch.object(cli.retok, "recount", return_value={"available": True, "match": True, "tokenizer_source": "org/m@main"}), \
             patch.object(capture, "system", return_value={"os": "Linux"}), \
             patch.object(capture, "clocks", return_value={"available": True}), \
             patch.object(capture, "kernel_errors", return_value={"available": True, "lines": []}), \
             patch.object(capture, "hf_weight_hashes", return_value={"available": False, "reason": "404 Not Found"}), \
             patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run",
                    "--base-url", "http://127.0.0.1:8898",
                    "--model-repo", "org/nonexistent-model",
                    "--revision", "a" * 40,
                    "--engine", "vllm",
                    "--quant", "FP8",
                    "--cooling", "stock air",
                    "--hardware-class", "rtx-4090",
                ])
        self.assertIn("could not hash weights", str(ctx.exception))
        fetch.assert_not_called()

    @patch.object(cli.sys, "stdin", io.StringIO())
    @patch.object(capture, "gpus", new=lambda: [])
    def test_run_fails_fast_when_linux_kernel_log_unreadable(self):
        with patch.object(cli.hub, "current_token", return_value=None), \
             patch.object(capture, "inspect_local_processes", return_value={}), \
             patch.object(capture, "inspect_openai_endpoint", return_value={"url": "http://127.0.0.1:8898/v1/models", "model_ids": ["m"]}), \
             patch.object(capture, "detect_cluster_info", return_value={}), \
             patch.object(capture, "check_chat_completion", return_value="http://127.0.0.1:8898/v1/chat/completions"), \
             patch.object(capture, "active_external_clients", return_value=0), \
             patch.object(cli.retok, "resolve_tokenizer_source", return_value=("{}", "org/m@main", None)), \
             patch.object(cli.retok, "recount", return_value={"available": True, "match": True, "tokenizer_source": "org/m@main"}), \
             patch.object(capture, "system", return_value={"os": "Linux"}), \
             patch.object(capture, "clocks", return_value={"available": True}), \
             patch.object(capture, "kernel_errors", return_value={"available": False, "reason": "kernel log not readable"}), \
             patch.object(cli.harness, "fetch") as fetch:
            with self.assertRaises(SystemExit) as ctx:
                cli.main([
                    "run",
                    "--base-url", "http://127.0.0.1:8898",
                    "--model-repo", "org/model",
                    "--revision", "a" * 40,
                    "--engine", "vllm",
                    "--quant", "FP8",
                    "--cooling", "stock air",
                    "--hardware-class", "rtx-4090",
                ])
        self.assertIn("systemd-journal", str(ctx.exception))
        fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
