"""Comprehensive tests for ReceiptBench CLI 0.4.x and receiptbench-bundle/2.

All tests are CPU-only, deterministic, use only loopback HTTP servers (127.0.0.1:0)
and mock subprocess probes (never invoking real GPU tools or external network calls).
"""
import copy
import csv
import gzip
import hashlib
import io
import json
import os
import platform
import shutil
import socket
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import receiptbench
from receiptbench import (
    bundle,
    cli,
    disclosure,
    harness,
    hfbot,
    hub,
    prefix_replay,
    probes_v2,
    redact,
    rows,
    smoothness,
    validate,
)
from receiptbench.fixture import make_fixture, tool_eval_fixture
from receiptbench.metrics import parse_csv, summarize
from receiptbench.pins import (
    BUNDLE_FORMAT,
    BUNDLE_FORMAT_V1,
    HARNESSES,
    HARNESS_VERSION,
    MEASURE_SECONDS,
    SPARKLAB_SAMPLING,
    SPEC_VERSION,
    SUPPORTED_BUNDLE_FORMATS,
)

from test_bot import FakeApi, FakeDataset, FakeHubModule, rows_of


CSV_FIELDS = [
    "model", "git_hash", "engine", *SPARKLAB_SAMPLING, "workload", "concurrency",
    "repeat", "window_s", "requests_ok", "requests_err", "truncated_streams",
    "aggregate_tok_s", "per_stream_wall_tok_s_median", "ttft_p50_ms", "ttft_p95_ms",
    "token_source",
]


def _make_csv(workload, scale, *, requests_err=0, truncated_streams=0):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=CSV_FIELDS)
    w.writeheader()
    for rep, (jitter, ttft) in enumerate([(0.99, 100.0), (1.0, 120.0), (1.01, 140.0)], start=1):
        for c in (1, 4, 8):
            w.writerow({
                "model": "org/model",
                "git_hash": HARNESSES["sparklab"]["commit"][:7],
                "engine": "vllm",
                **SPARKLAB_SAMPLING,
                "workload": workload,
                "concurrency": c,
                "repeat": rep,
                "window_s": MEASURE_SECONDS,
                "requests_ok": 10,
                "requests_err": requests_err if (workload == "draftable" and c == 1 and rep == 1) else 0,
                "truncated_streams": truncated_streams if (workload == "draftable" and c == 4 and rep == 1) else 0,
                "aggregate_tok_s": round(scale * c * jitter, 3),
                "per_stream_wall_tok_s_median": round(scale * jitter, 3),
                "ttft_p50_ms": ttft,
                "ttft_p95_ms": round(ttft * 2.0, 3),
                "token_source": "usage",
            })
    return buf.getvalue().encode("utf-8")


class _LoopbackServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def _start_mock_server(handler_fn):
    """Start a threaded loopback HTTP server dispatching (handler, method, path, body_bytes)."""
    class _H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            return

        def _dispatch(self):
            cl = int(self.headers.get("Content-Length") or "0")
            body = self.rfile.read(cl) if cl > 0 else b""
            handler_fn(self, self.command, self.path, body)

        do_GET = _dispatch
        do_POST = _dispatch

    srv = _LoopbackServer(("127.0.0.1", 0), _H)
    t = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    t.start()
    return srv, t, f"http://127.0.0.1:{srv.server_address[1]}/v1"


def _stop_mock_server(srv, t):
    srv.shutdown()
    srv.server_close()
    t.join(timeout=2.0)


def _send_json(h, status, obj):
    raw = json.dumps(obj).encode("utf-8")
    h.send_response(status)
    h.send_header("Content-Type", "application/json")
    h.send_header("Content-Length", str(len(raw)))
    h.send_header("Connection", "close")
    h.end_headers()
    h.wfile.write(raw)
    h.wfile.flush()


def _send_sse(h, lines, delay_s=0.0):
    h.send_response(200)
    h.send_header("Content-Type", "text/event-stream")
    h.send_header("Transfer-Encoding", "chunked")
    h.send_header("Connection", "close")
    h.end_headers()
    for i, line in enumerate(lines):
        if i > 0 and delay_s > 0:
            time.sleep(delay_s)
        chunk = line if isinstance(line, bytes) else line.encode("utf-8")
        if not chunk.endswith(b"\n"):
            chunk += b"\n"
        h.wfile.write(f"{len(chunk):x}\r\n".encode("ascii") + chunk + b"\r\n")
        h.wfile.flush()
    h.wfile.write(b"0\r\n\r\n")
    h.wfile.flush()


def _build_full_smoothness(malformed=0):
    groups = []
    for wl in ("draftable", "adversarial"):
        for c in (1, 4, 8):
            reps = []
            for rep in (1, 2, 3):
                p50 = 10.0 + rep
                tbt = 10.0
                reps.append({
                    "repeat": rep,
                    "streams": 4,
                    "ttft_p50_ms": 100.0 + c * 10,
                    "ttft_p95_ms": 200.0 + c * 20,
                    "ttft_p99_ms": 250.0 + c * 20,
                    "itl_chunk_p50_ms": p50,
                    "itl_chunk_p95_ms": 30.0 + c * 5,
                    "itl_chunk_p99_ms": 40.0 + c * 5,
                    "itl_chunk_max_ms": 60.0 + c * 5,
                    "tbt_ms_mean": tbt,
                    "tbt_ms_p95": 15.0,
                    "burst_ratio": round(p50 / tbt, 4),
                    "malformed_sse_lines": malformed if (wl == "draftable" and c == 1 and rep == 1) else 0,
                    "keepalive_sse_lines": 2,
                    "truncated_streams": 0,
                    "requests_err": 0,
                })
            groups.append({"workload": wl, "concurrency": c, "repeats": reps, **smoothness.recompute_group_stats(reps)})
    return {
        "schema_version": 1,
        "available": True,
        "status": "measured",
        "source": "sse_observer",
        "buffered_sse_threshold": smoothness.BUFFERED_SSE_BURST_THRESHOLD,
        "groups": groups,
        "summary": smoothness.recompute_smoothness_summary(groups),
    }


def _build_full_bundle2(
    path,
    key,
    *,
    hardware_class="spark-2x",
    rank_count=2,
    recipe_url="https://example.com/recipes/demo",
    routing_exact=True,
    pruning_flags=None,
    setup_completeness="full",
    served_weights_sha256="a" * 64,
    weights_file_count=2,
    bp_prompt_count=8,
    bp_matched_per_prompt=10,
    bp_compared_per_prompt=10,
    bp_mean_kl=0.0,
    replay_cached=31000,
    replay_parity=True,
    malformed_sse=0,
    requests_err=0,
    truncated_streams=0,
    ttfat_ms=412.5,
    extra_result=None,
    mutate_files=None,
    include_disclosure=True,
    include_error_components=True,
    bundle_format=BUNDLE_FORMAT,
    env_vars=None,
):
    think_obj = json.loads(tool_eval_fixture("org/model", True, 84))
    if ttfat_ms is not None:
        think_obj["summary"] = {"ttfat_ms_median": ttfat_ms}
    no_think_obj = json.loads(tool_eval_fixture("org/model", False, 82))

    files = {
        "raw/draftable.csv": _make_csv("draftable", 100, requests_err=requests_err, truncated_streams=truncated_streams),
        "raw/adversarial.csv": _make_csv("adversarial", 80),
        "raw/tool-eval-think.json": json.dumps(think_obj).encode("utf-8"),
        "raw/tool-eval-no_think.json": json.dumps(no_think_obj).encode("utf-8"),
    }
    csv_rows = [r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode("utf-8"))]
    s = summarize(csv_rows)

    smooth = _build_full_smoothness(malformed=malformed_sse)
    stag_reps = [
        {"repeat": 1, "streams_ok": 4, "streams_err": 0, "wall_s": 12.0, "max_gap_ms": 180.0, "p99_itl_ms": 40.0,
         "p95_itl_ms": 30.0, "p50_itl_ms": 15.0, "ttft_p95_ms": 500.0, "malformed_sse_lines": 0, "keepalive_sse_lines": 0, "truncated_streams": 0},
        {"repeat": 2, "streams_ok": 4, "streams_err": 0, "wall_s": 13.0, "max_gap_ms": 200.0, "p99_itl_ms": 45.0,
         "p95_itl_ms": 32.0, "p50_itl_ms": 16.0, "ttft_p95_ms": 510.0, "malformed_sse_lines": 0, "keepalive_sse_lines": 0, "truncated_streams": 0},
        {"repeat": 3, "streams_ok": 4, "streams_err": 0, "wall_s": 14.0, "max_gap_ms": 220.0, "p99_itl_ms": 50.0,
         "p95_itl_ms": 34.0, "p50_itl_ms": 17.0, "ttft_p95_ms": 520.0, "malformed_sse_lines": 0, "keepalive_sse_lines": 0, "truncated_streams": 0},
    ]
    stag_agg = probes_v2.recompute_staggered_summary(stag_reps, 4)
    stag = {
        "schema_version": 1, "available": True, "skipped": False, "status": "measured",
        "streams": 4, "stagger_s": 1.0, "max_tokens": 256, "repeats_requested": 3,
        "max_gap_aggregation": "median_of_per_repeat_worst",
        "salt_sha256": "c" * 64,
        "wall_s_median": stag_agg["wall_s_median"],
        "max_gap_ms": stag_agg["max_gap_ms"],
        "max_gap_ms_worst": stag_agg["max_gap_ms_worst"],
        "p99_itl_ms": stag_agg["p99_itl_ms"],
        "repeats": stag_reps,
    }
    reuse_ratio = round(replay_cached / 32000.0, 6) if replay_cached is not None else None
    replay = {
        "available": True, "status": "measured", "version": "v2",
        "prefix_sha256": "d" * 64, "prompt_tokens": 32000, "warm_prompt_tokens": 32000,
        "prompt_tokens_source": "usage", "prompt_tokens_min_ok": True,
        "cold_ttft_ms": 6400.0, "replay_ttft_ms": 400.0,
        "prefill_32k_toks": 5000.0, "replay_speedup_x": 16.0,
        "cold_tok_s": 5000.0, "warm_ttft_s": 0.4,
        "cached_tokens_reused": replay_cached, "reuse_ratio": reuse_ratio,
        "greedy_parity_match": replay_parity, "parity_method": "token_ids",
        "compared_tokens": 8, "cold_sample": "OK MOD-0999", "warm_sample": "OK MOD-0999",
    }
    per_prompt = [
        {
            "index": i,
            "tokens_compared": bp_compared_per_prompt,
            "tokens_matched": bp_matched_per_prompt,
            "match_rate": round(bp_matched_per_prompt / bp_compared_per_prompt, 6),
            "mean_kl": bp_mean_kl,
            "kl_positions": bp_compared_per_prompt if bp_mean_kl is not None else 0,
            "comparison_mode": "logprobs" if bp_mean_kl is not None else "text_tokens",
        }
        for i in range(bp_prompt_count)
    ]
    bp_agg = probes_v2.recompute_batch_parity_summary(per_prompt)
    bp = {
        "schema_version": 1, "available": True,
        "status": "passed" if bp_agg["passed"] else "failed",
        "prompt_count": bp_prompt_count, "max_tokens": 64, "seed": 42, "temperature": 0,
        "top1_threshold": 0.98, "kl_threshold": 0.005, "salt_sha256": "e" * 64,
        **bp_agg, "per_prompt": per_prompt,
    }
    vis_shas = {name: bundle.sha256_bytes(png) for name, _, png, _ in probes_v2.build_vision_fixtures()}
    vis = {
        "schema_version": 1, "available": True, "status": "verified",
        "total_count": 3, "passed_count": 3,
        "checks": [
            {"check": "ocr_42", "image_sha256": vis_shas["ocr_42"], "passed": True, "http_status": 200, "answer_len": 2},
            {"check": "color_red", "image_sha256": vis_shas["color_red"], "passed": True, "http_status": 200, "answer_len": 3},
            {"check": "count_3", "image_sha256": vis_shas["count_3"], "passed": True, "http_status": 200, "answer_len": 1},
        ],
    }
    ctx = {
        "schema_version": 1, "available": True, "skipped": False, "status": "measured",
        "declared_ctx": 131072, "native_ctx": 131072, "probe_native_ctx": False,
        "target_ctx": 131072, "boundary_accepted": True, "boundary_status": 200,
        "prompt_tokens": 131040, "probed_ctx": 131040, "probed_ctx_source": "usage",
        "over_limit_checked": True, "over_limit_rejected": True, "over_limit_status": 400,
    }
    disc = disclosure.build_disclosure(
        routing_exact=routing_exact,
        pruning_flags=pruning_flags or [],
        env_vars=env_vars if env_vars is not None else {"VLLM_ATTENTION_BACKEND": "FLASHINFER"},
        served_weights_sha256=served_weights_sha256,
        weights_file_count=weights_file_count if served_weights_sha256 else 0,
        spec_decoding_mode="none",
        kv_cache_dtype="fp8",
        model_total_params_b=70.0,
        model_active_params_b=12.0,
        recipe_url=recipe_url,
        setup_completeness=setup_completeness,
        single_mode_model=False,
    )
    if include_disclosure:
        files["disclosure.json"] = json.dumps(disc, indent=2).encode("utf-8")
    files["probes/smoothness.json"] = json.dumps(smooth, indent=2).encode("utf-8")
    files["probes/staggered_c4.json"] = json.dumps(stag, indent=2).encode("utf-8")
    files["probes/prefix_replay.json"] = json.dumps(replay, indent=2).encode("utf-8")
    files["provenance/prefix_replay.json"] = json.dumps(replay, indent=2).encode("utf-8")
    files["probes/batch_parity.json"] = json.dumps(bp, indent=2).encode("utf-8")
    files["probes/vision.json"] = json.dumps(vis, indent=2).encode("utf-8")
    files["probes/context.json"] = json.dumps(ctx, indent=2).encode("utf-8")
    for idx in range(rank_count):
        files[f"provenance/ranks/rank-{idx}.json"] = json.dumps({
            "schema_version": 1, "rank": idx, "gpu_index": idx, "vendor": "nvidia",
            "name": "NVIDIA GB10", "gpu_uuid_sha256_16": f"{idx:016x}",
            "driver_version": "570.124", "sm_clock_mhz": 2400, "mem_clock_mhz": 1600,
            "max_sm_clock_mhz": 2418, "temp_c": 61, "power_draw_w": 85.5,
            "power_limit_w": 140.0, "memory_used_mib": 40000, "memory_total_mib": 128000,
            "throttle_events": [], "thermal_slowdown": False, "source": "nvidia-smi",
        }).encode("utf-8")

    err_counts = disclosure.build_error_counts(csv_rows, smooth, think_obj, no_think_obj)
    metrics_obj = {
        **{k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "repeats")},
        "error_count": err_counts["error_count"],
        "quality_score": 82,
        "tool_eval_hard_score": {"think": 84, "no_think": 82},
        "prefill_32k_toks": 5000.0,
        "replay_32k_ttft_ms": 400.0,
        "ttft_p95_ms": smooth["summary"]["ttft_p95_c4_c8_ms"],
        "itl_chunk_p99_c1_ms": smooth["summary"]["itl_chunk_p99_c1_ms"],
        "itl_chunk_p95_c8_ms": smooth["summary"]["itl_chunk_p95_c8_ms"],
        "staggered_c4_max_gap_ms": stag["max_gap_ms"],
    }
    if reuse_ratio is not None:
        metrics_obj["replay_reuse_ratio"] = reuse_ratio
    if replay_parity is not None:
        metrics_obj["replay_parity_match"] = replay_parity
    if ttfat_ms is not None:
        metrics_obj["ttfat_ms"] = ttfat_ms
    if include_error_components:
        for k in ("requests_err", "truncated_streams", "malformed_sse_lines", "ungraded_tool_eval_think", "ungraded_tool_eval_no_think"):
            metrics_obj[k] = err_counts[k]

    result = {
        "run_id": "3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e",
        "submitter": "alice",
        "spec_version": SPEC_VERSION,
        "dry_run": False,
        "submitted_at": "2026-12-17T12:00:00Z",
        "harness_version": HARNESS_VERSION,
        "cli_version": receiptbench.__version__,
        "quant": "FP8",
        "context_window": 131072,
        "recipe_url": recipe_url,
        "signer_key_id": bundle.key_id(bundle.raw_public(key)),
        "harnesses": {n: {"head": p["commit"], "clean": True} for n, p in HARNESSES.items()},
        "model_repo": "org/model",
        "model_revision": "a" * 40,
        "software": {"engine": "vllm", "engine_version": "0.11.0", "spec_decoding": "none", "launch_args": []},
        "hardware": {"hardware_class": hardware_class, "cooling": "stock", **({"cable": "QSFP28 DAC"} if hardware_class.endswith("-2x") else {})},
        "metrics": metrics_obj,
        "repeat_values": s["repeat_values"],
        "retokenized": {"match": True},
        "provenance": {
            "clocks_before": {"available": True},
            "clocks_after": {"available": True},
            "idle": {"listening": {"available": True}},
            "kernel_errors": {"available": True, "lines": []},
            "weights": {"files": {"model.safetensors": "b" * 64}},
        },
    }
    if extra_result:
        result.update(extra_result)
    if mutate_files:
        mutate_files(files, result)
    files["result.json"] = json.dumps(result, indent=2).encode("utf-8")
    bundle.write(files, path, key, "2026-12-17T12:00:00+00:00", bundle_format=bundle_format)
    return result, files


class VersionAndPinTests(unittest.TestCase):
    def test_version_and_bundle_format(self):
        self.assertEqual(receiptbench.__version__, "0.4.1")
        self.assertEqual(BUNDLE_FORMAT, "receiptbench-bundle/2")
        self.assertEqual(BUNDLE_FORMAT_V1, "receiptbench-bundle/1")
        self.assertEqual(SUPPORTED_BUNDLE_FORMATS, ("receiptbench-bundle/1", "receiptbench-bundle/2"))

    def test_hub_has_no_httpx_import(self):
        src = Path(hub.__file__).read_text(encoding="utf-8")
        self.assertNotIn("httpx", src)

    def test_optional_cli_flags_parse(self):
        with mock.patch.object(cli, "cmd_run") as m_run:
            cli.main([
                "run", "--routing-exact", "--pruning-flag", "EXPERT_TOPP=0.9",
                "--disclose-env", "VLLM_ATTENTION_BACKEND=FLASHINFER",
                "--weights-dir", "/tmp/weights",
                "--spec-decoding-mode", "mtp",
                "--kv-cache-dtype", "fp8",
                "--total-params-b", "70", "--active-params-b", "12",
                "--setup-completeness", "full",
                "--single-mode-model",
                "--probe-native-ctx", "--native-context-window", "262144",
                "--text-only", "--skip-staggered", "--skip-batch-parity",
                "--skip-vision-probe", "--skip-context-probe", "--no-smoothness-proxy",
            ])
            args = m_run.call_args.args[0]
            self.assertTrue(args.routing_exact)
            self.assertEqual(args.pruning_flag, ["EXPERT_TOPP=0.9"])
            self.assertEqual(args.setup_completeness, "full")
            self.assertTrue(args.probe_native_ctx)
            self.assertTrue(args.text_only)
            self.assertTrue(args.no_smoothness_proxy)
        with mock.patch.object(cli, "cmd_run") as m_run:
            cli.main(["run", "--no-routing-exact"])
            self.assertIs(m_run.call_args.args[0].routing_exact, False)


class SmoothnessTests(unittest.TestCase):
    def test_classify_sse_line_and_percentile(self):
        self.assertEqual(smoothness.classify_sse_line(b"\r\n"), ("blank", None))
        self.assertEqual(smoothness.classify_sse_line(b": keep-alive ping\n"), ("keepalive", None))
        self.assertEqual(smoothness.classify_sse_line(b"event: message\n"), ("meta", None))
        self.assertEqual(smoothness.classify_sse_line(b"id: 7\n"), ("meta", None))
        self.assertEqual(smoothness.classify_sse_line(b"retry: 1000\n"), ("meta", None))
        self.assertEqual(smoothness.classify_sse_line(b"data: [DONE]\n"), ("done", None))
        kind, obj = smoothness.classify_sse_line(b'data: {"choices":[{"delta":{"content":"hi"}}]}\n')
        self.assertEqual(kind, "data")
        self.assertTrue(smoothness.has_token_delta(obj))
        self.assertEqual(smoothness.classify_sse_line(b"data: {not json}\n"), ("malformed", None))
        self.assertEqual(smoothness.classify_sse_line(b"data: [1, 2, 3]\n"), ("malformed", None))
        self.assertEqual(smoothness.classify_sse_line(b"stray garbage line\n"), ("malformed", None))
        self.assertIsNone(smoothness.percentile([], 50))
        self.assertEqual(smoothness.percentile([42.0], 99), 42.0)
        self.assertAlmostEqual(smoothness.percentile([10, 20, 30, 40], 50), 25.0)
        self.assertAlmostEqual(smoothness.percentile([10, 20, 30, 40], 95), 38.5)

    def test_observer_proxy_streams_retries_warmup_and_errors(self):
        def _handler(h, method, path, body):
            if method == "GET" and path.endswith("/models"):
                _send_json(h, 200, {"data": [{"id": "demo"}]})
                return
            req_obj = json.loads(body.decode("utf-8"))
            tag = req_obj.get("tag", "ok")
            if tag == "err":
                _send_json(h, 500, {"error": "boom"})
                return
            lines = [
                ": keep-alive",
                "event: delta",
                'data: {"choices":[{"delta":{"content":"tok1"}}]}',
                "data: {broken",
                'data: {"choices":[{"delta":{"content":"tok2"}}]}',
                'data: {"choices":[{"delta":{"content":"tok3"},"finish_reason":"stop"}],"usage":{"completion_tokens":3}}',
                "data: [DONE]",
            ]
            _send_sse(h, lines, delay_s=0.004)

        srv, t, upstream = _start_mock_server(_handler)
        try:
            with smoothness.SmoothnessObserverProxy(upstream, warmup_seconds=0.0, timeout=10) as proxy:
                # Non-chat GET passes straight through untouched.
                with urllib.request.urlopen(proxy.base_url + "/models", timeout=5) as r:
                    self.assertEqual(json.loads(r.read())["data"][0]["id"], "demo")

                # Warmup request is discarded when warmup_seconds is active.
                proxy.begin_attempt("draftable", 0)
                proxy.set_context("draftable", 1, 1, warmup_seconds=5.0)
                req = urllib.request.Request(
                    proxy.base_url + "/chat/completions",
                    data=json.dumps({"model": "demo", "stream": True, "tag": "ok"}).encode(),
                    headers={"Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    r.read()

                # Uncommitted attempt 0 measured sample gets superseded by committed attempt 1.
                proxy.set_context("draftable", 1, 1, warmup_seconds=0.0)
                with urllib.request.urlopen(req, timeout=5) as r:
                    r.read()

                proxy.begin_attempt("draftable", 1)
                proxy.set_context("draftable", 1, 1, warmup_seconds=0.0)
                with urllib.request.urlopen(req, timeout=5) as r:
                    body = r.read().decode("utf-8")
                self.assertIn("tok1", body)
                self.assertIn("data: [DONE]", body)

                # HTTP 500 counts as requests_err.
                err_req = urllib.request.Request(
                    proxy.base_url + "/chat/completions",
                    data=json.dumps({"model": "demo", "stream": True, "tag": "err"}).encode(),
                    headers={"Content-Type": "application/json"},
                )
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(err_req, timeout=5)
                self.assertEqual(ctx.exception.code, 500)
                proxy.commit_attempt("draftable", 1)

                out = proxy.summarize()
                self.assertTrue(out["available"])
                self.assertEqual(out["source"], "sse_observer")
                self.assertEqual(len(out["groups"]), 1)
                rep = out["groups"][0]["repeats"][0]
                self.assertEqual(rep["streams"], 1)
                self.assertEqual(rep["requests_err"], 1)
                self.assertEqual(rep["keepalive_sse_lines"], 1)
                self.assertEqual(rep["malformed_sse_lines"], 1)
                self.assertEqual(rep["truncated_streams"], 0)
                self.assertIsNotNone(rep["itl_chunk_p50_ms"])
                self.assertIsNotNone(rep["tbt_ms_mean"])
                self.assertIsNotNone(rep["burst_ratio"])
        finally:
            _stop_mock_server(srv, t)

    def test_buffered_sse_flag_and_csv_fallback(self):
        recs = [{"error": False, "ttft_ms": 50.0, "itl_deltas_ms": [100.0, 100.0, 100.0], "tbt_ms_mean": 10.0}]
        rep = {"repeat": 1, **smoothness.summarize_stream_records(recs)}
        self.assertEqual(rep["burst_ratio"], 10.0)
        groups = [{"workload": "draftable", "concurrency": 1, "repeats": [rep], **smoothness.recompute_group_stats([rep])}]
        summary = smoothness.recompute_smoothness_summary(groups)
        self.assertTrue(summary["buffered_sse"])

        csv_rows = parse_csv(_make_csv("draftable", 100).decode("utf-8"))
        fb = smoothness.summarize_from_csv(csv_rows, reason="proxy disabled")
        self.assertEqual(fb["status"], "csv_only")
        self.assertEqual(fb["source"], "sparklab_csv")
        self.assertIsNone(fb["summary"]["itl_chunk_p50_ms"])
        self.assertIsNone(fb["summary"]["tbt_ms_mean"])
        self.assertIsNone(fb["summary"]["burst_ratio"])
        self.assertIsNotNone(fb["summary"]["ttft_p95_ms"])

        unavail = smoothness.summarize_from_csv([{"workload": "draftable", "concurrency": "1", "repeat": "1"}], reason="no p95")
        self.assertFalse(unavail["available"])
        self.assertEqual(unavail["status"], "unavailable")


class ActiveProbesTests(unittest.TestCase):
    def test_tool_latency_replays_calls_without_saving_text(self):
        requests = []

        def handler(h, method, path, body):
            requests.append(json.loads(body))
            parts = [
                {"delta": {"reasoning_content": "thinking"}},
                {"delta": {"tool_calls": [{"id": f"call-{len(requests)}",
                                           "function": {"name": "read_page", "arguments": "{"}}]}},
                {"delta": {"tool_calls": [{"function": {"arguments": "}"}}]}, "finish_reason": "tool_calls"},
            ]
            _send_sse(h, ["data: " + json.dumps({"choices": [p]}) for p in parts] + ["data: [DONE]"])

        srv, t, base = _start_mock_server(handler)
        try:
            result = probes_v2.probe_tool_latency(base, "demo", timeout=5)
        finally:
            _stop_mock_server(srv, t)
        self.assertEqual(result["status"], "measured")
        self.assertEqual(len(result["append_ms"]), 5)
        self.assertEqual([t["function_ms"] for t in result["turns"]], result["append_ms"])
        for timing in result["turns"]:
            self.assertLessEqual(timing["first_delta_ms"], timing["function_ms"])
            self.assertLessEqual(timing["function_ms"], timing["complete_ms"])
        self.assertEqual(result["median_ms"], sorted(result["append_ms"])[2])
        self.assertEqual(result["worst_ms"], max(result["append_ms"]))
        self.assertNotIn("call-", json.dumps(result))
        self.assertEqual(len(requests), 6)
        for i in range(1, 6):
            messages = requests[i]["messages"]
            self.assertEqual(messages[:-2], requests[i-1]["messages"])
            self.assertEqual(messages[-2]["tool_calls"][0]["function"]["arguments"], "{}")
            self.assertEqual(messages[-1]["tool_call_id"], f"call-{i}")

    def test_failed_tool_loop_has_no_partial_summary(self):
        with mock.patch.object(probes_v2, "_next_tool_call",
                               side_effect=[(3, {"id": "x"}), (4, {"id": "y"}), ValueError("private")]):
            result = probes_v2.probe_tool_latency("http://localhost", "demo")
        self.assertEqual(result, {"status": "unavailable", "failed_turn": 3, "reason": "ValueError"})

    def test_lane_rates_preserve_serial_and_partial_overlap(self):
        streams = [dict(first_delta_s=i, last_delta_s=5, wall_s=5, ttft_ms=i*100, completion_tokens=n,
                        truncated=False, malformed_sse_lines=0) for i, n in enumerate([50, 50, 100, 100])]
        probe = {"available": True, "repeats": []}
        for duration in (1, 2, 4):
            repeat = probes_v2._lane_diagnostics(
                [dict(r, last_delta_s=i + duration) for i, r in enumerate(streams)], 100)
            self.assertEqual(repeat["lane_tps"], [10, 10, 20, 20])
            probe["repeats"].append(repeat)
        self.assertEqual(probes_v2.lane_fairness(probe), {
            "status": "measured", "p10_tps": 10, "p90_over_p10": 2,
            "peak_output_lanes": [1, 2, 4], "lane_ttft_median_ms": [0, 100, 200, 300]})
        self.assertEqual(probes_v2.lane_fairness({"status": "skipped"})["status"], "skipped")
        for count in (None, 0, True, 101, 10**400):
            row = probes_v2._lane_diagnostics([dict(streams[0], completion_tokens=count), *streams[1:]], 100)
            self.assertIsNone(row["lane_tps"])
            self.assertEqual(probes_v2.lane_fairness({"available": True,"repeats": [row]})["status"], "partial")
        for change in ({"truncated": True}, {"malformed_sse_lines": 1}):
            self.assertFalse(probes_v2._lane_diagnostics([{**streams[0], **change}, *streams[1:]], 100))
        probe["repeats"].append({})
        self.assertEqual(probes_v2.lane_fairness(probe)["status"], "unavailable")

    def test_staggered_c4_probe_and_skips(self):
        skipped = probes_v2.probe_staggered_c4("http://127.0.0.1:9", "m", context_window=8192)
        self.assertEqual(skipped["status"], "skipped")
        self.assertFalse(skipped["available"])
        skipped2 = probes_v2.probe_staggered_c4("http://127.0.0.1:9", "m", skip_reason="--quick")
        self.assertEqual(skipped2["status"], "skipped")

        def _handler(h, method, path, body):
            lines = [
                'data: {"choices":[{"delta":{"content":"a"}}]}',
                'data: {"choices":[{"delta":{"content":"b"}}]}',
                'data: {"choices":[{"delta":{"content":"c"},"finish_reason":"stop"}],"usage":{"prompt_tokens":16000,"completion_tokens":3}}',
                "data: [DONE]",
            ]
            _send_sse(h, lines, delay_s=0.005)

        srv, t, base = _start_mock_server(_handler)
        try:
            res = probes_v2.probe_staggered_c4(
                base, "demo", context_window=32768, streams=4, target_prompt_chars=200,
                stagger_s=0.01, max_tokens=16, repeats=3, timeout=10, salt="abc123",
            )
            self.assertEqual(res["status"], "measured")
            self.assertTrue(res["available"])
            self.assertEqual(len(res["repeats"]), 3)
            self.assertEqual(probes_v2.lane_fairness(res)["status"], "measured")
            self.assertIsNotNone(res["max_gap_ms"])
            self.assertGreaterEqual(res["max_gap_ms_worst"], res["max_gap_ms"])
            self.assertIsNotNone(res["p99_itl_ms"])
            self.assertEqual(res["max_gap_aggregation"], "median_of_per_repeat_worst")
        finally:
            _stop_mock_server(srv, t)

    def test_prefix_replay_v2_parity_modes_and_reuse_bounds(self):
        state = {"mode": "match_ids", "cached": 30000}
        calls = {"n": 0}

        def _handler(h, method, path, body):
            calls["n"] += 1
            idx = calls["n"]
            mode = state["mode"]
            is_warm = (idx == 2)
            usage = {"prompt_tokens": 32000}
            if is_warm and state["cached"] is not None:
                usage["prompt_tokens_details"] = {"cached_tokens": state["cached"]}
            if mode == "match_ids":
                tok = "OK" if idx != 2 else "READY"
                tid = 101 if idx != 2 else 202
                lp = {"content": [{"token": tok, "token_id": tid}]}
                chunk = {"choices": [{"delta": {"content": tok}, "logprobs": lp}], "usage": usage}
            elif mode == "mismatch_lp":
                tok = "alpha" if idx == 1 else ("READY" if idx == 2 else "beta")
                lp = {"content": [{"token": tok}]}
                chunk = {"choices": [{"delta": {"content": tok}, "logprobs": lp}], "usage": usage}
            else:
                text = "one two three" if idx != 2 else "READY"
                chunk = {"choices": [{"delta": {"content": text}}], "usage": usage}
            _send_sse(h, [f"data: {json.dumps(chunk)}", "data: [DONE]"], delay_s=0.002)

        srv, t, base = _start_mock_server(_handler)
        try:
            r1 = prefix_replay.probe_prefix_replay(base, "demo", context_window=65536, target_chars=300, salt="s1")
            self.assertTrue(r1["available"])
            self.assertEqual(r1["version"], "v2")
            self.assertTrue(r1["prompt_tokens_min_ok"])
            self.assertEqual(r1["cached_tokens_reused"], 30000)
            self.assertAlmostEqual(r1["reuse_ratio"], 30000 / 32000, places=5)
            self.assertIs(r1["greedy_parity_match"], True)
            self.assertEqual(r1["parity_method"], "token_ids")

            calls["n"] = 0
            state["mode"] = "mismatch_lp"
            state["cached"] = None
            r2 = prefix_replay.probe_prefix_replay(base, "demo", context_window=65536, target_chars=300, salt="s2")
            self.assertIsNone(r2["cached_tokens_reused"])
            self.assertIsNone(r2["reuse_ratio"])
            self.assertIn("reuse_reason", r2)
            self.assertIs(r2["greedy_parity_match"], False)
            self.assertEqual(r2["parity_method"], "logprobs_tokens")

            calls["n"] = 0
            state["mode"] = "text"
            state["cached"] = 50000  # Exceeds prompt_tokens -> null reuse_ratio.
            r3 = prefix_replay.probe_prefix_replay(base, "demo", context_window=65536, target_chars=300, salt="s3")
            self.assertIsNone(r3["reuse_ratio"])
            self.assertEqual(r3["reuse_reason"], "cached_tokens exceeded prompt_tokens")
            self.assertIs(r3["greedy_parity_match"], True)
            self.assertEqual(r3["parity_method"], "text_prefix")
        finally:
            _stop_mock_server(srv, t)

    def test_batch_parity_match_diverge_logprobs_and_fallback(self):
        lock = threading.Lock()
        state = {"mode": "match_lp", "seen": {}}

        def _handler(h, method, path, body):
            req = json.loads(body.decode("utf-8"))
            if state["mode"] == "fallback_text" and req.get("logprobs"):
                _send_json(h, 400, {"error": "logprobs unsupported"})
                return
            prompt = req["messages"][0]["content"]
            with lock:
                count = state["seen"].get(prompt, 0) + 1
                state["seen"][prompt] = count
            is_batch = count > 1
            if state["mode"] == "match_lp":
                content = [
                    {"token": "yes", "top_logprobs": [{"token": "yes", "logprob": -0.05}, {"token": "no", "logprob": -3.0}]},
                    {"token": "ok", "top_logprobs": [{"token": "ok", "logprob": -0.02}, {"token": "bad", "logprob": -4.0}]},
                ]
                _send_json(h, 200, {"choices": [{"message": {"content": "yes ok"}, "logprobs": {"content": content}}]})
            elif state["mode"] == "diverge_lp":
                toks = ["a", "b"] if not is_batch else ["x", "y"]
                lp_val = -0.01 if not is_batch else -8.0
                content = [
                    {"token": tok, "top_logprobs": [{"token": "a", "logprob": lp_val}, {"token": "x", "logprob": -8.0 - lp_val}]}
                    for tok in toks
                ]
                _send_json(h, 200, {"choices": [{"message": {"content": " ".join(toks)}, "logprobs": {"content": content}}]})
            elif state["mode"] == "truncate_batch":
                txt = "one two three four" if not is_batch else "one"
                _send_json(h, 200, {"choices": [{"message": {"content": txt}}]})
            else:
                _send_json(h, 200, {"choices": [{"message": {"content": "exact same output"}}]})

        srv, t, base = _start_mock_server(_handler)
        try:
            r_ok = probes_v2.probe_batch_parity(base, "demo", prompt_count=8, max_tokens=16, timeout=10, salt="bp1")
            self.assertEqual(r_ok["status"], "passed")
            self.assertIs(r_ok["passed"], True)
            self.assertEqual(r_ok["top1_match_rate"], 1.0)
            self.assertEqual(r_ok["mean_kl"], 0.0)

            state["mode"] = "diverge_lp"
            state["seen"].clear()
            r_bad = probes_v2.probe_batch_parity(base, "demo", prompt_count=8, max_tokens=16, timeout=10, salt="bp2")
            self.assertEqual(r_bad["status"], "failed")
            self.assertIs(r_bad["passed"], False)
            self.assertEqual(r_bad["top1_match_rate"], 0.0)
            self.assertGreater(r_bad["mean_kl"], 0.5)

            state["mode"] = "fallback_text"
            state["seen"].clear()
            r_fb = probes_v2.probe_batch_parity(base, "demo", prompt_count=4, max_tokens=16, timeout=10, salt="bp3")
            self.assertEqual(r_fb["status"], "passed")
            self.assertIsNone(r_fb["mean_kl"])

            state["mode"] = "truncate_batch"
            state["seen"].clear()
            r_tr = probes_v2.probe_batch_parity(base, "demo", prompt_count=4, max_tokens=16, timeout=10, salt="bp4")
            self.assertEqual(r_tr["status"], "failed")
            self.assertEqual(r_tr["tokens_compared"], 16)
            self.assertEqual(r_tr["tokens_matched"], 4)
        finally:
            _stop_mock_server(srv, t)

    def test_vision_png_bytes_and_statuses(self):
        fixtures = probes_v2.build_vision_fixtures()
        self.assertEqual([f[0] for f in fixtures], ["ocr_42", "color_red", "count_3"])
        expected_dims = {"ocr_42": (96, 64), "color_red": (64, 64), "count_3": (120, 64)}
        for name, _, png, _ in fixtures:
            self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"), name)
            pos = 8
            chunks = {}
            while pos < len(png):
                length = struct.unpack(">I", png[pos:pos + 4])[0]
                ctype = png[pos + 4:pos + 8]
                data = png[pos + 8:pos + 8 + length]
                crc = struct.unpack(">I", png[pos + 8 + length:pos + 12 + length])[0]
                self.assertEqual(crc, zlib.crc32(data, zlib.crc32(ctype)) & 0xFFFFFFFF)
                chunks[ctype] = data
                pos += 12 + length
            w, h = struct.unpack(">II", chunks[b"IHDR"][:8])
            self.assertEqual((w, h), expected_dims[name])
            raw = zlib.decompress(chunks[b"IDAT"])
            self.assertEqual(len(raw), h * (1 + w * 3))
            self.assertIn(b"IEND", chunks)

        na = probes_v2.probe_vision("http://127.0.0.1:9", "demo", skip_reason="--text-only")
        self.assertEqual(na["status"], "not_applicable")

        state = {"mode": "pass"}
        idx = {"n": 0}

        def _handler(h, method, path, body):
            idx["n"] += 1
            mode = state["mode"]
            if mode == "unsupported":
                _send_json(h, 400, {"error": "image_url not supported"})
                return
            if mode == "error":
                _send_json(h, 503, {"error": "busy"})
                return
            answers = ["42", "red", "three"] if mode == "pass" else ["42", "blue", "3"]
            _send_json(h, 200, {"choices": [{"message": {"content": answers[idx["n"] - 1]}}]})

        srv, t, base = _start_mock_server(_handler)
        try:
            r_ok = probes_v2.probe_vision(base, "demo", timeout=10)
            self.assertEqual(r_ok["status"], "verified")
            self.assertEqual(r_ok["passed_count"], 3)

            idx["n"] = 0
            state["mode"] = "fail"
            r_fail = probes_v2.probe_vision(base, "demo", timeout=10)
            self.assertEqual(r_fail["status"], "failed")
            self.assertEqual(r_fail["passed_count"], 2)

            idx["n"] = 0
            state["mode"] = "unsupported"
            r_unsup = probes_v2.probe_vision(base, "demo", timeout=10)
            self.assertEqual(r_unsup["status"], "unsupported")

            idx["n"] = 0
            state["mode"] = "error"
            r_err = probes_v2.probe_vision(base, "demo", timeout=10)
            self.assertEqual(r_err["status"], "error")
        finally:
            _stop_mock_server(srv, t)

    def test_context_boundary_probe(self):
        self.assertEqual(probes_v2.probe_context_boundary("http://127.0.0.1:9", "demo", context_window=512)["status"], "skipped")

        state = {"reject_over": True, "reject_all": False, "limit": 2048}

        def _handler(h, method, path, body):
            if state["reject_all"]:
                _send_json(h, 400, {"error": "context exceeded"})
                return
            req = json.loads(body.decode("utf-8"))
            text = req["messages"][0]["content"]
            toks = len(text.split())
            if state["reject_over"] and toks > state["limit"]:
                _send_json(h, 400, {"error": "too many tokens"})
                return
            _send_json(h, 200, {"usage": {"prompt_tokens": toks}, "choices": [{"message": {"content": "OK"}}]})

        srv, t, base = _start_mock_server(_handler)
        try:
            # Declared == native -> checks +1 over-limit rejection.
            r1 = probes_v2.probe_context_boundary(base, "demo", context_window=2048, native_context_window=2048, timeout=10, salt="c1")
            self.assertEqual(r1["status"], "measured")
            self.assertIs(r1["boundary_accepted"], True)
            self.assertIs(r1["over_limit_checked"], True)
            self.assertIs(r1["over_limit_rejected"], True)
            self.assertEqual(r1["over_limit_status"], 400)

            # Declared < native without --probe-native-ctx -> skips over-limit check.
            r2 = probes_v2.probe_context_boundary(base, "demo", context_window=2048, native_context_window=4096, probe_native_ctx=False, timeout=10, salt="c2")
            self.assertEqual(r2["status"], "measured")
            self.assertIs(r2["over_limit_checked"], False)

            # Boundary rejected -> failed.
            state["reject_all"] = True
            r3 = probes_v2.probe_context_boundary(base, "demo", context_window=2048, native_context_window=2048, timeout=10, salt="c3")
            self.assertEqual(r3["status"], "failed")
            self.assertIs(r3["boundary_accepted"], False)

            # Huge context capped at 4M exceeds 16 MiB payload safety cap -> skips cleanly (actually 4M * 2 = 8 MiB, check cap override).
            with mock.patch.object(probes_v2, "MAX_CONTEXT_PAYLOAD_BYTES", 1024):
                r4 = probes_v2.probe_context_boundary(base, "demo", context_window=2048, timeout=10, salt="c4")
                self.assertEqual(r4["status"], "skipped")
                self.assertIn("16 MiB", r4["skipped_reason"])
        finally:
            _stop_mock_server(srv, t)


class DisclosureAndRanksTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_env_allowlist_and_secret_redaction(self):
        env_file = self.tmp / "serve.env"
        env_file.write_text(
            "# comment\n"
            "export VLLM_ATTENTION_BACKEND=FLASHINFER\n"
            "HF_TOKEN=hf_secretvalue1234567890\n"
            "OPENAI_API_KEY=sk-proj-secret1234567890\n"
            "MY_CUSTOM_SECRET=xyz\n"
            "UNKNOWN_FLAG=1\n"
            "NCCL_DEBUG=INFO\n"
            "TORCH_CUDA_ARCH_LIST=10.0.0.1\n"
            "OLLAMA_KV_CACHE_TYPE=/home/alice/secret\n"
            "SGLANG_MOE_PADDING=user:pass@example.com\n"
            "VLLM_LOGGING_LEVEL=DEBUG\n",
            encoding="utf-8",
        )
        clean, dropped = disclosure.collect_env_vars(
            cli_pairs=["CUDA_VISIBLE_DEVICES=0,1", "BAD_KEY=1"],
            env_file=env_file,
        )
        self.assertEqual(clean["VLLM_ATTENTION_BACKEND"], "FLASHINFER")
        self.assertEqual(clean["NCCL_DEBUG"], "INFO")
        self.assertEqual(clean["CUDA_VISIBLE_DEVICES"], "0,1")
        for forbidden in ("HF_TOKEN", "OPENAI_API_KEY", "MY_CUSTOM_SECRET", "UNKNOWN_FLAG", "BAD_KEY", "VLLM_LOGGING_LEVEL"):
            self.assertNotIn(forbidden, clean)
        self.assertEqual(clean["OLLAMA_KV_CACHE_TYPE"], redact.R)
        self.assertEqual(clean["SGLANG_MOE_PADDING"], redact.R)
        self.assertEqual(clean["TORCH_CUDA_ARCH_LIST"], redact.R)
        self.assertGreaterEqual(dropped, 5)

    def test_hash_weights_dir_and_validation(self):
        empty = self.tmp / "empty"
        empty.mkdir()
        with self.assertRaises(ValueError):
            disclosure.hash_weights_dir(empty)

        wdir = self.tmp / "weights"
        wdir.mkdir()
        (wdir / "model-00001.safetensors").write_bytes(b"shard-one")
        (wdir / "model-00002.safetensors").write_bytes(b"shard-two")
        (wdir / ".hidden.safetensors").write_bytes(b"ignored")
        (wdir / "README.md").write_text("ignored", encoding="utf-8")
        digest, count = disclosure.hash_weights_dir(wdir)
        self.assertEqual(count, 2)
        expected_files = {
            "model-00001.safetensors": hashlib.sha256(b"shard-one").hexdigest(),
            "model-00002.safetensors": hashlib.sha256(b"shard-two").hexdigest(),
        }
        expected = hashlib.sha256(
            json.dumps({"files": expected_files}, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()
        self.assertEqual(digest, expected)

        for bad_url in ("http://example.com/r", "https://user:pass@example.com/r", "javascript:alert(1)"):
            with self.assertRaises(ValueError):
                disclosure.validate_recipe_url(bad_url)

        d = disclosure.build_disclosure(served_weights_sha256=digest, weights_file_count=2, recipe_url="https://example.com/r")
        self.assertEqual(disclosure.validate_disclosure(d, result_recipe_url="https://example.com/r"), [])
        self.assertTrue(disclosure.validate_disclosure(d, result_recipe_url="https://example.com/other"))
        self.assertTrue(disclosure.validate_disclosure({**d, "model_total_params_b": 10, "model_active_params_b": 20}))
        self.assertTrue(disclosure.validate_disclosure({**d, "weights_file_count": 0}))
        self.assertTrue(disclosure.validate_disclosure({**d, "served_weights_sha256": None, "weights_file_count": 2}))

    def test_rank_provenance_nvidia_peer_apple_cpu(self):
        csv_text = (
            "0, NVIDIA GB10, GPU-11111111-2222-3333-4444-555555555555, 570.1, 2400, 1600, 2418, 60, 80.5, 140, 1000, 128000, 0x0000000000000001\n"
            "1, NVIDIA GB10, GPU-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee, 570.1, 2390, 1600, 2418, 62, 82.0, 140, 1200, 128000, 0x0000000000000000\n"
        )
        ranks = disclosure.parse_nvidia_smi_ranks(csv_text)
        self.assertEqual(len(ranks), 2)
        self.assertEqual(len(ranks[0]["gpu_uuid_sha256_16"]), 16)
        self.assertNotIn("uuid", ranks[0])
        self.assertEqual(disclosure.validate_rank_entry(ranks[0], 0), [])
        self.assertTrue(disclosure.validate_rank_entry({**ranks[0], "uuid": "GPU-11111111-2222-3333-4444-555555555555"}, 0))
        self.assertTrue(disclosure.validate_rank_entry({**ranks[0], "name": "GPU 11111111-2222-3333-4444-555555555555"}, 0))

        peer = self.tmp / "peer.json"
        peer.write_text(json.dumps({"vendor": "nvidia", "name": "NVIDIA GB10", "uuid": "GPU-99999999-2222-3333-4444-555555555555", "temp_c": 58}), encoding="utf-8")
        with mock.patch.object(disclosure, "sh", side_effect=lambda cmd: csv_text.splitlines()[0] if cmd[0] == "nvidia-smi" else None):
            collected = disclosure.collect_rank_provenance(extra_files=[peer])
            self.assertEqual(len(collected), 2)
            self.assertEqual(collected[1]["source"], "peer_file")
            self.assertEqual(len(collected[1]["gpu_uuid_sha256_16"]), 16)

        with mock.patch.object(disclosure, "sh", return_value=None), mock.patch.object(platform, "system", return_value="Linux"):
            cpu_ranks = disclosure.collect_rank_provenance()
            self.assertEqual(cpu_ranks[0]["vendor"], "cpu")

        with mock.patch.object(disclosure, "sh", side_effect=lambda cmd: "Apple M3 Ultra" if cmd[0] == "sysctl" else None), \
             mock.patch.object(platform, "system", return_value="Darwin"):
            mac_ranks = disclosure.collect_rank_provenance()
            self.assertEqual(mac_ranks[0]["vendor"], "apple")

        too_many = self.tmp / "many.json"
        too_many.write_text(json.dumps([{"vendor": "nvidia", "name": f"GPU {i}"} for i in range(17)]), encoding="utf-8")
        with mock.patch.object(disclosure, "sh", return_value=None), mock.patch.object(platform, "system", return_value="Linux"):
            with self.assertRaises(ValueError):
                disclosure.collect_rank_provenance(extra_files=[too_many])

    def test_error_counts_and_ttfat_extraction(self):
        csv_rows = parse_csv(_make_csv("draftable", 100, requests_err=2, truncated_streams=1).decode("utf-8"))
        smooth = _build_full_smoothness(malformed=3)
        think = {"scores": {"excluded_scenarios": ["TC-01"]}, "summary": {"ttfat_ms_median": 512.3456}}
        no_think = {"scores": {"scenario_results": [{"scenario_id": "TC-02", "status": "fail", "failure_kind": "timeout"}]}}
        snap = copy.deepcopy(think)
        counts = disclosure.build_error_counts(csv_rows, smooth, think, no_think)
        self.assertEqual(counts, {
            "requests_err": 2,
            "truncated_streams": 1,
            "malformed_sse_lines": 3,
            "ungraded_tool_eval_think": 1,
            "ungraded_tool_eval_no_think": 1,
            "error_count": 8,
        })
        self.assertEqual(disclosure.extract_ttfat_ms(think), 512.346)
        self.assertEqual(think, snap)
        # Per-scenario fallback.
        per_scen = {"scores": {"scenario_results": [{"ttfat_ms": 100}, {"ttfat_ms": 300}, {"ttfat_ms": 200}]}}
        self.assertEqual(disclosure.extract_ttfat_ms(per_scen), 200.0)
        # Non-sse_observer smoothness does not count malformed_sse_lines.
        fb = smoothness.summarize_from_csv(csv_rows, reason="disabled")
        self.assertEqual(disclosure.build_error_counts(csv_rows, fb)["malformed_sse_lines"], 0)


class Bundle2ValidationAndIngestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.key = Ed25519PrivateKey.generate()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _validate(self, path):
        return validate.validate_members(bundle.read(path))

    def test_full_bundle2_valid_and_legacy_fixture_valid(self):
        p = self.tmp / "full.rbz"
        _build_full_bundle2(p, self.key, requests_err=0, truncated_streams=1, malformed_sse=2)
        rep, _ = self._validate(p)
        self.assertEqual(rep.level, "valid", [c for c in rep.checks if not c["ok"]])

        # Non-zero SparkLab requests_err blocks Harness-valid, while bundle/2 error-component sum check still passes.
        p_err = self.tmp / "err_sum.rbz"
        _build_full_bundle2(p_err, self.key, requests_err=1, truncated_streams=1, malformed_sse=2)
        rep_e, _ = self._validate(p_err)
        err_check = next(c for c in rep_e.checks if c["label"] == "Bundle/2 error counts match component evidence")
        self.assertTrue(err_check["ok"], err_check)
        self.assertEqual(rep_e.level, "submitted")

        legacy = Path(__file__).resolve().parents[1] / "fixtures" / "test-run.rbz"
        rep_l, _ = self._validate(legacy)
        self.assertEqual(rep_l.level, "valid", [c for c in rep_l.checks if not c["ok"]])

    def test_tamper_and_schema_rejections(self):
        # 1. Raw byte mutation after signing breaks manifest verification.
        p_raw = self.tmp / "raw.rbz"
        _build_full_bundle2(p_raw, self.key)
        members = bundle.read(p_raw)
        disc = json.loads(members["disclosure.json"])
        disc["routing_exact"] = False
        members["disclosure.json"] = json.dumps(disc).encode("utf-8")
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz") as tar:
            for n, v in members.items():
                ti = tarfile.TarInfo(n)
                ti.size = len(v)
                tar.addfile(ti, io.BytesIO(v))
        p_tampered = self.tmp / "tampered.rbz"
        p_tampered.write_bytes(buf.getvalue())
        rep, _ = self._validate(p_tampered)
        self.assertNotEqual(rep.level, "valid")

        # 2. Missing disclosure.json.
        p_nodisc = self.tmp / "nodisc.rbz"
        _build_full_bundle2(p_nodisc, self.key, include_disclosure=False)
        self.assertNotEqual(self._validate(p_nodisc)[0].level, "valid")

        # 3. Missing error component fields.
        p_noerr = self.tmp / "noerr.rbz"
        _build_full_bundle2(p_noerr, self.key, include_error_components=False)
        self.assertNotEqual(self._validate(p_noerr)[0].level, "valid")

        # 4. Out-of-range reuse_ratio.
        def _bad_reuse(files, result):
            rp = json.loads(files["probes/prefix_replay.json"])
            rp["reuse_ratio"] = 1.5
            files["probes/prefix_replay.json"] = json.dumps(rp).encode()
            files["provenance/prefix_replay.json"] = files["probes/prefix_replay.json"]
            result["metrics"]["replay_reuse_ratio"] = 1.5
        p_rr = self.tmp / "rr.rbz"
        _build_full_bundle2(p_rr, self.key, mutate_files=_bad_reuse)
        self.assertNotEqual(self._validate(p_rr)[0].level, "valid")

        # 5. Negative mean_kl.
        def _bad_kl(files, result):
            bp = json.loads(files["probes/batch_parity.json"])
            bp["mean_kl"] = -0.1
            files["probes/batch_parity.json"] = json.dumps(bp).encode()
        p_kl = self.tmp / "kl.rbz"
        _build_full_bundle2(p_kl, self.key, mutate_files=_bad_kl)
        self.assertNotEqual(self._validate(p_kl)[0].level, "valid")

        # 6. malformed_sse_lines mismatch in metrics.
        def _bad_mal(files, result):
            result["metrics"]["malformed_sse_lines"] = 99
            result["metrics"]["error_count"] = 99
        p_mal = self.tmp / "mal.rbz"
        _build_full_bundle2(p_mal, self.key, mutate_files=_bad_mal)
        self.assertNotEqual(self._validate(p_mal)[0].level, "valid")

        # 7. Tampered staggered median.
        def _bad_stag(files, result):
            st = json.loads(files["probes/staggered_c4.json"])
            st["max_gap_ms"] = 1.0
            files["probes/staggered_c4.json"] = json.dumps(st).encode()
            result["metrics"]["staggered_c4_max_gap_ms"] = 1.0
        p_st = self.tmp / "stag.rbz"
        _build_full_bundle2(p_st, self.key, mutate_files=_bad_stag)
        self.assertNotEqual(self._validate(p_st)[0].level, "valid")

        # 8. Tampered smoothness summary burst_ratio.
        def _bad_sm(files, result):
            sm = json.loads(files["probes/smoothness.json"])
            sm["summary"]["burst_ratio"] = 0.01
            files["probes/smoothness.json"] = json.dumps(sm).encode()
        p_sm = self.tmp / "sm.rbz"
        _build_full_bundle2(p_sm, self.key, mutate_files=_bad_sm)
        self.assertNotEqual(self._validate(p_sm)[0].level, "valid")

        # 9. Metrics claiming probe values without probe file.
        def _drop_stag(files, result):
            del files["probes/staggered_c4.json"]
        p_ds = self.tmp / "ds.rbz"
        _build_full_bundle2(p_ds, self.key, mutate_files=_drop_stag)
        self.assertNotEqual(self._validate(p_ds)[0].level, "valid")

        # 10. probes/prefix_replay.json != provenance/prefix_replay.json.
        def _split_rp(files, result):
            rp = json.loads(files["probes/prefix_replay.json"])
            rp["cold_sample"] = "DIFFERENT"
            files["probes/prefix_replay.json"] = json.dumps(rp).encode()
        p_srp = self.tmp / "srp.rbz"
        _build_full_bundle2(p_srp, self.key, mutate_files=_split_rp)
        self.assertNotEqual(self._validate(p_srp)[0].level, "valid")

        # 11. Smuggled disclosure.json inside bundle/1.
        p_v1 = self.tmp / "v1_smuggle.rbz"
        _build_full_bundle2(p_v1, self.key, bundle_format=BUNDLE_FORMAT_V1)
        self.assertNotEqual(self._validate(p_v1)[0].level, "valid")

    def test_rows_emission_and_division_requirements(self):
        def _emit(**kw):
            p = self.tmp / f"emit_{len(list(self.tmp.iterdir()))}.rbz"
            res, _ = _build_full_bundle2(p, self.key, **kw)
            members = bundle.read(p)
            csv_rows = [r for n, v in members.items() if n.endswith(".csv") for r in parse_csv(v.decode())]
            row = rows.build_row(res, p.name, "f" * 64, 1, "alice", "2026-12-17T12:05:00Z")
            # Untrusted client division/disclosure fields are stripped by build_row before attach.
            self.assertNotIn("division", row)
            self.assertNotIn("inferred_division", row)
            return rows.attach_bundle2_fields(row, members, res, BUNDLE_FORMAT, csv_rows)

        exact = _emit(
            extra_result={"division": "approximate", "inferred_division": "approximate", "disclosure": {"env_vars": {"SECRET": "x"}}},
            env_vars={"VLLM_ATTENTION_BACKEND": "FLASHINFER"},
        )
        self.assertEqual(exact["bundle_format"], BUNDLE_FORMAT)
        self.assertEqual(exact["division"], "exact")
        self.assertNotIn("env_vars", exact["disclosure"])
        self.assertEqual(exact["vision_status"], "verified")
        self.assertEqual(exact["probed_context_window"], 131040)
        self.assertEqual(exact["setup_completeness"], "full")
        self.assertEqual(exact["model_total_params_b"], 70.0)
        self.assertEqual(exact["model_active_params_b"], 12.0)

        # Removing any single Exact requirement blocks exact -> undisclosed.
        for label, kw in (
            ("recipe_url", {"recipe_url": None}),
            ("weights_sha", {"served_weights_sha256": None, "weights_file_count": 0}),
            ("routing_exact_null", {"routing_exact": None}),
            ("prompt_count_4", {"bp_prompt_count": 4}),
            ("setup_partial", {"setup_completeness": "partial"}),
            ("missing_rank", {"hardware_class": "spark-2x", "rank_count": 1}),
        ):
            r = _emit(**kw)
            self.assertEqual(r["division"], "undisclosed", label)

        # Failed batch parity, pruning flags, routing_exact=False, or pruning token -> approximate.
        self.assertEqual(_emit(bp_matched_per_prompt=0, bp_mean_kl=1.5)["division"], "approximate")
        self.assertEqual(_emit(pruning_flags=["EXPERT_TOPP=0.85"])["division"], "approximate")
        self.assertEqual(_emit(routing_exact=False)["division"], "approximate")
        self.assertEqual(_emit(extra_result={"quant": "EXL3-Coal4"})["division"], "approximate")

        # bundle/1 leaves row untouched by attach_bundle2_fields.
        p_v1 = Path(__file__).resolve().parents[1] / "fixtures" / "test-run.rbz"
        m1 = bundle.read(p_v1)
        res1 = json.loads(m1["result.json"])
        row1 = rows.build_row(res1, "test-run.rbz", "f" * 64, 1, "alice", "2026-12-17T12:05:00Z")
        before = copy.deepcopy(row1)
        rows.attach_bundle2_fields(row1, m1, res1, BUNDLE_FORMAT_V1, [])
        self.assertEqual(row1, before)

    def test_hfbot_end_to_end_ingests_bundle2_fixture(self):
        test_ds = FakeDataset(hub.TEST)
        test_ds.main["runs.jsonl"] = b""
        api = FakeApi(test_ds)
        fake = FakeHubModule(api)
        p = self.tmp / "fx.rbz"
        make_fixture(p, run_id="test-b2", submitter="alice", key=self.key, bundle_format=BUNDLE_FORMAT)
        test_ds.prs[1] = {
            "status": "open", "author": "alice", "base": dict(test_ds.main),
            "files": {"submissions/test-b2.rbz": p.read_bytes()},
        }
        orig = hub._hub
        hub._hub = lambda: fake
        try:
            hfbot.process_dataset(api, test_ds.repo, log=lambda *_: None, registry={})
        finally:
            hub._hub = orig
        emitted = rows_of(test_ds)
        self.assertEqual(len(emitted), 1)
        self.assertEqual(emitted[0]["bundle_format"], BUNDLE_FORMAT)
        self.assertEqual(emitted[0]["division"], "undisclosed")
        self.assertIn("bundle2_telemetry", emitted[0])
        self.assertNotIn("env_vars", emitted[0]["disclosure"])


class ReviewRegressionTests(unittest.TestCase):
    """Regression tests covering all review blockers, important items, and nits."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.key = Ed25519PrivateKey.generate()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _validate(self, path):
        return validate.validate_members(bundle.read(path))

    # B1: unbuffered child stdout, orphan cleanup on interrupt, and begin_attempt cross-workload reset.
    def test_b1_sparklab_unbuffered_and_orphan_cleanup(self):
        seen_cmd = {}
        seen_env = {}

        class _FakeProc:
            def __init__(self, lines):
                self.stdout = io.StringIO(lines)
                self.returncode = None
                self.terminated = False
                self.killed = False
                self.waited = False

            def poll(self):
                return self.returncode

            def terminate(self):
                self.terminated = True

            def kill(self):
                self.killed = True
                self.returncode = -9

            def wait(self, timeout=None):
                self.waited = True
                if self.terminated and not self.killed and timeout == 5:
                    raise subprocess.TimeoutExpired(cmd="fake", timeout=5)
                if self.returncode is None:
                    self.returncode = 0
                return self.returncode

        proc_ok = _FakeProc("=== c=1 repeat=1 (draftable) ===\n")
        obs = mock.MagicMock()

        def _fake_popen(cmd, **kw):
            seen_cmd["cmd"] = cmd
            seen_env["env"] = kw.get("env") or {}
            return proc_ok

        with mock.patch.object(subprocess, "Popen", side_effect=_fake_popen):
            harness._run_sparklab_once([sys.executable, "agent_bench.py"], observer=obs, workload="draftable", warm=2)
        self.assertEqual(seen_cmd["cmd"][:2], [sys.executable, "-u"])
        self.assertEqual(seen_env["env"].get("PYTHONUNBUFFERED"), "1")
        obs.set_context.assert_called_once_with("draftable", 1, 1, warmup_seconds=2)

        # Interrupt during stdout processing must terminate -> escalate to kill on timeout -> wait.
        proc_hung = _FakeProc("=== c=4 repeat=2 (draftable) ===\n")
        obs_bad = mock.MagicMock()
        obs_bad.set_context.side_effect = KeyboardInterrupt("stop")
        with mock.patch.object(subprocess, "Popen", return_value=proc_hung):
            with self.assertRaises(KeyboardInterrupt):
                harness._run_sparklab_once([sys.executable, "agent_bench.py"], observer=obs_bad, workload="draftable")
        self.assertTrue(proc_hung.terminated)
        self.assertTrue(proc_hung.killed)
        self.assertTrue(proc_hung.waited)

    def test_b1_begin_attempt_resets_context_prevents_cross_workload_bleed(self):
        def _handler(h, method, path, body):
            _send_sse(h, ['data: {"choices":[{"delta":{"content":"x"}}]}', "data: [DONE]"])

        srv, t, upstream = _start_mock_server(_handler)
        try:
            with smoothness.SmoothnessObserverProxy(upstream, warmup_seconds=0.0, timeout=10) as proxy:
                proxy.begin_attempt("draftable", 0)
                proxy.set_context("draftable", 8, 3, warmup_seconds=0.0)
                req = urllib.request.Request(
                    proxy.base_url + "/chat/completions",
                    data=json.dumps({"model": "demo", "stream": True}).encode(),
                    headers={"Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    r.read()
                proxy.commit_attempt("draftable", 0)

                # Start adversarial without calling set_context yet: request must NOT land in draftable (8, 3).
                proxy.begin_attempt("adversarial", 0)
                with urllib.request.urlopen(req, timeout=5) as r:
                    r.read()
                proxy.commit_attempt("adversarial", 0)

                out = proxy.summarize()
                self.assertEqual(len(out["groups"]), 1)
                self.assertEqual(out["groups"][0]["workload"], "draftable")
                self.assertEqual(out["groups"][0]["repeats"][0]["streams"], 1)
        finally:
            _stop_mock_server(srv, t)

    # B2: no raw HTTP/1.1 502 injected after 200 chunked SSE headers are sent; counts preserved.
    def test_b2_no_502_injected_into_started_sse_body(self):
        class _DropResp:
            status = 200
            reason = "OK"

            def __init__(self):
                self._lines = [
                    b": keep-alive\n",
                    b"data: {bad\n",
                    b'data: {"choices":[{"delta":{"content":"hi"}}]}\n',
                ]

            def getheader(self, k, default=None):
                return "text/event-stream" if k.lower() == "content-type" else default

            def getheaders(self):
                return [("Content-Type", "text/event-stream")]

            def readline(self, limit=-1):
                if self._lines:
                    return self._lines.pop(0)
                raise RuntimeError("upstream dropped mid-stream")

        class _DropConn:
            def request(self, *a, **kw):
                return

            def getresponse(self):
                return _DropResp()

            def close(self):
                return

        with smoothness.SmoothnessObserverProxy("http://127.0.0.1:9/v1", warmup_seconds=0.0, timeout=5) as proxy:
            proxy._open_upstream = lambda: _DropConn()
            proxy.begin_attempt("draftable", 0)
            proxy.set_context("draftable", 1, 1, warmup_seconds=0.0)
            port = int(proxy.base_url.split(":")[2].split("/")[0])
            payload = b'{"model":"demo","stream":true}'
            raw_req = (
                b"POST /v1/chat/completions HTTP/1.1\r\n"
                b"Host: 127.0.0.1\r\n"
                + f"Content-Length: {len(payload)}\r\n".encode()
                + b"Content-Type: application/json\r\nConnection: close\r\n\r\n"
                + payload
            )
            with socket.create_connection(("127.0.0.1", port), timeout=5) as sock:
                sock.sendall(raw_req)
                chunks = []
                while True:
                    d = sock.recv(4096)
                    if not d:
                        break
                    chunks.append(d)
            wire = b"".join(chunks)
            self.assertTrue(wire.startswith(b"HTTP/1.1 200 OK\r\n"))
            self.assertNotIn(b"HTTP/1.1 502", wire)
            self.assertEqual(wire.count(b"HTTP/1.1 "), 1)
            proxy.commit_attempt("draftable", 0)
            # Wait briefly for proxy handler thread's except block to finish recording after closing socket.
            out = proxy.summarize()
            deadline = time.monotonic() + 2.0
            while (not out.get("groups")) and time.monotonic() < deadline:
                time.sleep(0.01)
                out = proxy.summarize()
            self.assertEqual(len(out["groups"]), 1)
            rep = out["groups"][0]["repeats"][0]
            self.assertEqual(rep["keepalive_sse_lines"], 1)
            self.assertEqual(rep["malformed_sse_lines"], 1)
            self.assertEqual(rep["truncated_streams"], 1)
            self.assertEqual(rep["requests_err"], 1)

    # B3: client-closed SSE not penalized as truncated; chunked JSON & gzip not treated as SSE; Accept-Encoding: identity.
    def test_b3_client_close_chunked_json_gzip_and_accept_encoding(self):
        seen_ae = []
        mode = {"kind": "json"}
        gate = threading.Event()

        def _handler(h, method, path, body):
            seen_ae.append(h.headers.get("Accept-Encoding"))
            k = mode["kind"]
            if k == "json":
                payload = json.dumps({"choices": [{"message": {"content": "hello"}}]}).encode()
                h.send_response(200)
                h.send_header("Content-Type", "application/json")
                h.send_header("Transfer-Encoding", "chunked")
                h.send_header("Connection", "close")
                h.end_headers()
                h.wfile.write(f"{len(payload):x}\r\n".encode() + payload + b"\r\n0\r\n\r\n")
                h.wfile.flush()
            elif k == "gzip":
                gz = gzip.compress(b'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n')
                h.send_response(200)
                h.send_header("Content-Type", "text/event-stream")
                h.send_header("Content-Encoding", "gzip")
                h.send_header("Content-Length", str(len(gz)))
                h.send_header("Connection", "close")
                h.end_headers()
                h.wfile.write(gz)
                h.wfile.flush()
            elif k == "slow_after_tok":
                h.send_response(200)
                h.send_header("Content-Type", "text/event-stream")
                h.send_header("Transfer-Encoding", "chunked")
                h.send_header("Connection", "close")
                h.end_headers()
                line1 = b'data: {"choices":[{"delta":{"content":"tok1"}}]}\n'
                h.wfile.write(f"{len(line1):x}\r\n".encode() + line1 + b"\r\n")
                h.wfile.flush()
                gate.wait(timeout=2.0)
                for _ in range(12):
                    line_n = b'data: {"choices":[{"delta":{"content":"more"}}]}\n'
                    try:
                        h.wfile.write(f"{len(line_n):x}\r\n".encode() + line_n + b"\r\n")
                        h.wfile.flush()
                    except OSError:
                        break
                    time.sleep(0.01)

        srv, t, upstream = _start_mock_server(_handler)
        try:
            with smoothness.SmoothnessObserverProxy(upstream, warmup_seconds=0.0, timeout=10) as proxy:
                proxy.begin_attempt("draftable", 0)
                proxy.set_context("draftable", 1, 1, warmup_seconds=0.0)
                req = urllib.request.Request(
                    proxy.base_url + "/chat/completions",
                    data=b'{"model":"demo"}',
                    headers={"Content-Type": "application/json", "Accept-Encoding": "gzip, deflate"},
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    self.assertEqual(json.loads(r.read())["choices"][0]["message"]["content"], "hello")
                self.assertEqual(seen_ae[-1], "identity")
                self.assertFalse(proxy.has_samples())

                mode["kind"] = "gzip"
                with urllib.request.urlopen(req, timeout=5) as r:
                    raw_gz = r.read()
                self.assertIn(b"hi", gzip.decompress(raw_gz))
                self.assertFalse(proxy.has_samples())

                # Client closes after reading first token chunk -> not truncated and not errored.
                mode["kind"] = "slow_after_tok"
                port = int(proxy.base_url.split(":")[2].split("/")[0])
                raw_req = (
                    b"POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                    b"Content-Length: 16\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n"
                    b'{"model":"demo"}'
                )
                with socket.create_connection(("127.0.0.1", port), timeout=5) as sock:
                    sock.sendall(raw_req)
                    buf = b""
                    while b"tok1" not in buf:
                        buf += sock.recv(4096)
                gate.set()
                deadline = time.monotonic() + 3.0
                while not proxy.has_samples() and time.monotonic() < deadline:
                    time.sleep(0.01)
                proxy.commit_attempt("draftable", 0)
                out = proxy.summarize()
                rep = out["groups"][0]["repeats"][0]
                self.assertEqual(rep["streams"], 1)
                self.assertEqual(rep["truncated_streams"], 0)
                self.assertEqual(rep["requests_err"], 0)
        finally:
            gate.set()
            _stop_mock_server(srv, t)

    def test_b3_client_close_before_first_token_not_error(self):
        class _KeepAliveResp:
            status = 200
            reason = "OK"

            def __init__(self):
                self._n = 0

            def getheader(self, k, default=None):
                return "text/event-stream" if k.lower() == "content-type" else default

            def getheaders(self):
                return [("Content-Type", "text/event-stream")]

            def readline(self, limit=-1):
                self._n += 1
                if self._n <= 5:
                    return b": ping\n"
                return b""

        class _BrokenWriter:
            def write(self, data):
                raise BrokenPipeError("client gone")

            def flush(self):
                pass

        class _FakeConn:
            def request(self, *a, **kw):
                pass

            def getresponse(self):
                return _KeepAliveResp()

            def close(self):
                pass

        proxy = smoothness.SmoothnessObserverProxy("http://127.0.0.1:9/v1", warmup_seconds=0.0, timeout=5)
        proxy._open_upstream = lambda: _FakeConn()
        proxy.begin_attempt("draftable", 0)
        proxy.set_context("draftable", 1, 1, warmup_seconds=0.0)
        handler = SimpleNamespace(
            command="POST",
            path="/v1/chat/completions",
            headers={"Content-Type": "application/json", "Content-Length": "2"},
            rfile=io.BytesIO(b"{}"),
            wfile=_BrokenWriter(),
            close_connection=False,
            send_response=lambda *a, **kw: None,
            send_header=lambda *a, **kw: None,
            end_headers=lambda: None,
        )
        proxy._handle_request(handler)
        self.assertFalse(proxy.has_samples())

    # B4: context probed_ctx_source validation, clamping, and rows propagation.
    def test_b4_context_probe_source_validation_and_rows(self):
        def _run_ctx(ctx_obj):
            p = self.tmp / f"ctx_{len(list(self.tmp.iterdir()))}.rbz"
            res, _ = _build_full_bundle2(p, self.key, mutate_files=lambda f, r: f.__setitem__("probes/context.json", json.dumps(ctx_obj).encode()))
            return self._validate(p)[0].level, bundle.read(p), res

        base_ctx = {
            "schema_version": 1, "available": True, "skipped": False, "status": "measured",
            "declared_ctx": 131072, "native_ctx": 131072, "probe_native_ctx": False,
            "target_ctx": 131072, "boundary_accepted": True, "boundary_status": 200,
            "prompt_tokens": 131040, "probed_ctx": 131040, "probed_ctx_source": "usage",
            "over_limit_checked": True, "over_limit_rejected": True, "over_limit_status": 400,
        }
        self.assertNotEqual(_run_ctx({**base_ctx, "probed_ctx": 131072})[0], "valid")
        self.assertNotEqual(_run_ctx({**base_ctx, "prompt_tokens": None})[0], "valid")
        self.assertNotEqual(_run_ctx({**base_ctx, "prompt_tokens": True, "probed_ctx": 1})[0], "valid")
        self.assertNotEqual(_run_ctx({**base_ctx, "probed_ctx_source": "estimated"})[0], "valid")  # non-null prompt_tokens
        self.assertNotEqual(_run_ctx({**base_ctx, "probed_ctx_source": "estimated", "prompt_tokens": None, "probed_ctx": 200000})[0], "valid")
        self.assertNotEqual(_run_ctx({k: v for k, v in base_ctx.items() if k != "probed_ctx_source"})[0], "valid")

        est_level, est_members, est_res = _run_ctx({**base_ctx, "probed_ctx_source": "estimated", "prompt_tokens": None, "probed_ctx": 131000})
        self.assertEqual(est_level, "valid")
        row = rows.build_row(est_res, "x.rbz", "f" * 64, 1, "alice", "2026-12-17T12:05:00Z")
        rows.attach_bundle2_fields(row, est_members, est_res, BUNDLE_FORMAT, [])
        self.assertEqual(row["bundle2_telemetry"]["probed_ctx_source"], "estimated")
        self.assertEqual(row["bundle2_telemetry"]["probed_context_window"], 131000)
        self.assertNotIn("probed_context_window", row)

        # Clamping when server omits usage and target_ctx < declared.
        srv, t, base = _start_mock_server(lambda h, m, p, b: _send_json(h, 200, {"choices": [{"message": {"content": "OK"}}]}))
        try:
            res = probes_v2.probe_context_boundary(base, "demo", context_window=2048, native_context_window=2048, timeout=10, salt="est1")
            self.assertEqual(res["probed_ctx_source"], "estimated")
            self.assertLessEqual(res["probed_ctx"], res["target_ctx"])
        finally:
            _stop_mock_server(srv, t)

    # B5: batch-parity kl_positions coverage, nullability, match_rate, and skipped/error passed=true.
    def test_b5_batch_parity_anti_spoofing(self):
        # 1 sparse token out of 100 with mean_kl=0.0 must NOT pass when top1=0.0.
        sparse = [{"tokens_compared": 100, "tokens_matched": 0, "match_rate": 0.0, "mean_kl": 0.0, "kl_positions": 1}]
        agg_s = probes_v2.recompute_batch_parity_summary(sparse)
        self.assertIsNotNone(agg_s)
        self.assertFalse(agg_s["passed"])
        # 95% coverage with mean_kl=0.004 DOES pass.
        cov95 = [{"tokens_compared": 100, "tokens_matched": 0, "match_rate": 0.0, "mean_kl": 0.004, "kl_positions": 95}]
        self.assertTrue(probes_v2.recompute_batch_parity_summary(cov95)["passed"])
        # Reject bool/negative/>tc/mismatched nullability/bad match_rate.
        for bad_row in (
            {"tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": 0.0, "kl_positions": True},
            {"tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": 0.0, "kl_positions": -1},
            {"tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": 0.0, "kl_positions": 11},
            {"tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": 0.0, "kl_positions": 0},
            {"tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": None, "kl_positions": 5},
            {"tokens_compared": 10, "tokens_matched": 5, "match_rate": 1.0, "mean_kl": None, "kl_positions": 0},
        ):
            self.assertIsNone(probes_v2.recompute_batch_parity_summary([bad_row]), bad_row)

        # Validator rejects fabricated non-null mean_kl when per_prompt has None, and passed=True on skipped/error.
        pp_none = [{"index": 0, "tokens_compared": 10, "tokens_matched": 10, "match_rate": 1.0, "mean_kl": None, "kl_positions": 0}]
        fab = {"status": "passed", "prompt_count": 1, "per_prompt": pp_none, "tokens_compared": 10, "tokens_matched": 10, "top1_match_rate": 1.0, "mean_kl": 0.0, "passed": True}
        self.assertTrue(validate._validate_batch_parity_probe(fab))
        for st in ("skipped", "error"):
            self.assertTrue(validate._validate_batch_parity_probe({"status": st, "passed": True}))
            self.assertEqual(validate._validate_batch_parity_probe({"status": st, "passed": None}), [])

    # B6 + I4 (prefix_replay): reuse_ratio null/omitted/exceeded bypass, parity_method/compared_tokens, prompt_tokens >= 28000.
    def test_b6_prefix_replay_bypass_rejections(self):
        base_rp = {
            "available": True, "status": "measured", "version": "v2",
            "prompt_tokens": 32000, "warm_prompt_tokens": 32000,
            "prompt_tokens_source": "usage", "prompt_tokens_min_ok": True,
            "cold_ttft_ms": 6400.0, "replay_ttft_ms": 400.0,
            "prefill_32k_toks": 5000.0, "cold_tok_s": 5000.0, "warm_ttft_s": 0.4,
            "cached_tokens_reused": 30000, "reuse_ratio": 0.9375,
            "greedy_parity_match": True, "parity_method": "token_ids", "compared_tokens": 8,
        }
        self.assertEqual(validate._validate_prefix_replay_v2(base_rp, {}, {}), [])
        # reuse_ratio set when cached_tokens_reused is None.
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "cached_tokens_reused": None, "reuse_ratio": 0.99}, {}, {}))
        # reuse_ratio omitted when cached_tokens_reused is in range (hiding low reuse).
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "cached_tokens_reused": 1000, "reuse_ratio": None}, {}, {}))
        # reuse_ratio set when cached > 1.0001 * denom; null accepted.
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "cached_tokens_reused": 40000, "reuse_ratio": 1.0}, {}, {}))
        self.assertEqual(validate._validate_prefix_replay_v2({**base_rp, "cached_tokens_reused": 40000, "reuse_ratio": None}, {}, {}), [])
        # greedy_parity_match without parity_method or compared_tokens >= 1.
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "parity_method": None}, {}, {}))
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "compared_tokens": 0}, {}, {}))
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "compared_tokens": True}, {}, {}))
        # prompt_tokens < 28000 consistency.
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "prompt_tokens": 10000, "warm_prompt_tokens": 10000, "cached_tokens_reused": None, "reuse_ratio": None, "prompt_tokens_min_ok": True}, {}, {}))
        self.assertTrue(validate._validate_prefix_replay_v2({**base_rp, "prompt_tokens": 10000, "warm_prompt_tokens": 10000, "cached_tokens_reused": None, "reuse_ratio": None, "prompt_tokens_min_ok": None}, {}, {}))
        self.assertEqual(validate._validate_prefix_replay_v2({**base_rp, "prompt_tokens": 10000, "warm_prompt_tokens": 10000, "cached_tokens_reused": None, "reuse_ratio": None, "prompt_tokens_min_ok": False}, {}, {}), [])

    # B7: adversarial malformed bundle/2 probe JSON must never crash validate_members.
    def test_b7_adversarial_probe_json_no_crash(self):
        cases = [
            ("probes/smoothness.json", {"available": True, "status": "measured", "source": "sse_observer", "groups": [{"workload": ["x"], "concurrency": {"a": 1}, "repeats": []}], "summary": {}}),
            ("probes/smoothness.json", {"available": True, "status": "measured", "source": "sse_observer", "groups": ["bad"], "summary": {}}),
            ("probes/smoothness.json", {"available": True, "status": "measured", "source": "sse_observer", "groups": [{"workload": "draftable", "concurrency": True, "repeats": [1]}], "summary": {}}),
            ("probes/prefix_replay.json", {"available": True, "prompt_tokens": "32000", "replay_ttft_ms": "bad", "warm_ttft_s": 0.4, "prefill_32k_toks": [], "cold_tok_s": 1.0, "reuse_ratio": "0.9"}),
            ("probes/prefix_replay.json", {"available": True, "prompt_tokens": 32000, "replay_ttft_ms": "bad", "warm_ttft_s": 0.4, "prefill_32k_toks": {}, "cold_tok_s": 1.0}),
            ("probes/batch_parity.json", {"status": "passed", "prompt_count": 1, "per_prompt": [[]]}),
            ("probes/vision.json", {"status": "verified", "total_count": True, "passed_count": 3, "checks": [{"check": []}]}),
            ("probes/staggered_c4.json", {"status": "measured", "available": True, "streams": True, "repeats_requested": 3, "repeats": [{"repeat": []}]}),
            ("probes/context.json", {"status": "measured", "boundary_accepted": True, "target_ctx": True, "native_ctx": [], "probed_ctx": {}}),
        ]
        for idx, (fname, payload) in enumerate(cases):
            p = self.tmp / f"adv_{idx}.rbz"

            def _mut(files, result, fn=fname, pl=payload):
                raw = json.dumps(pl).encode()
                files[fn] = raw
                if fn == "probes/prefix_replay.json":
                    files["provenance/prefix_replay.json"] = raw

            _build_full_bundle2(p, self.key, mutate_files=_mut)
            rep, _ = self._validate(p)
            self.assertNotEqual(rep.level, "valid", f"{fname}: {payload}")

    # I1: TOKENIZERS_PARALLELISM vs SECRET_ENV_NAME disjointness.
    def test_i1_allowed_env_vars_disjoint_from_secret_regex(self):
        overlap = [k for k in sorted(redact.ALLOWED_ENV_VARS) if redact.SECRET_ENV_NAME.search(k)]
        self.assertEqual(overlap, [])
        clean, dropped = disclosure.collect_env_vars(cli_pairs=[
            "TOKENIZERS_PARALLELISM=false",
            "HF_TOKEN=abc",
            "TOKEN=xyz",
            "MY_TOKENIZERS_PARALLELISM=1",
            "TOKENIZERS_PARALLELISM_FOO=1",
        ])
        self.assertEqual(clean, {"TOKENIZERS_PARALLELISM": "false"})
        self.assertEqual(dropped, 4)
        for sec in ("HF_TOKEN", "TOKEN", "MY_TOKENIZERS_PARALLELISM", "TOKENIZERS_PARALLELISM_FOO"):
            self.assertIsNotNone(redact.SECRET_ENV_NAME.search(sec), sec)

    # I2: context probe 2-point token-density calibration (n1=16, n2=80) and scaled +1 over-limit check.
    def test_i2_context_probe_calibration_and_scaled_over_limit(self):
        for overhead, limit in ((3, 2048), (250, 2048), (5000, 8192)):
            calls = []

            def _handler(h, method, path, body, ov=overhead, lim=limit, rec=calls):
                req = json.loads(body.decode("utf-8"))
                text = req["messages"][0]["content"]
                # Dense tokenizer: 4 tokens per 10-digit unit + fixed template/system overhead.
                unit_count = text.count("0 1 2 3 4 5 6 7 8 9 ")
                toks = unit_count * 4 + ov
                rec.append((unit_count, toks))
                if toks > lim:
                    _send_json(h, 400, {"error": "exceeded"})
                    return
                _send_json(h, 200, {"usage": {"prompt_tokens": toks}, "choices": [{"message": {"content": "OK"}}]})

            srv, t, base = _start_mock_server(_handler)
            try:
                res = probes_v2.probe_context_boundary(base, "demo", context_window=limit, native_context_window=limit, timeout=10, salt=f"cal-{overhead}")
                self.assertEqual(res["status"], "measured", f"overhead={overhead}")
                self.assertEqual(calls[0][0], probes_v2._CTX_CAL_N1)
                self.assertEqual(calls[1][0], probes_v2._CTX_CAL_N2)
                self.assertGreater(res["probed_ctx"], limit - 64, f"overhead={overhead}")
                self.assertLessEqual(res["probed_ctx"], limit, f"overhead={overhead}")
                self.assertIs(res["over_limit_rejected"], True, f"overhead={overhead}")
                self.assertGreater(calls[-1][1], limit, f"overhead={overhead}")
            finally:
                _stop_mock_server(srv, t)

    # I3: vision probe chat_template_kwargs fallback and thinking-VLM max_tokens=256 retry.
    def test_i3_vision_thinking_vlm_retry(self):
        seen_ctk = []
        seen_max = []

        def _handler(h, method, path, body):
            req = json.loads(body.decode("utf-8"))
            seen_ctk.append("chat_template_kwargs" in req)
            if "chat_template_kwargs" in req:
                _send_json(h, 400, {"error": "unknown field chat_template_kwargs"})
                return
            mt = req.get("max_tokens", 24)
            seen_max.append(mt)
            if mt <= 24:
                # Empty reasoning_content must fall through to reasoning.
                _send_json(h, 200, {"choices": [{"message": {"content": "", "reasoning_content": "", "reasoning": "let me think..."}}]})
                return
            prompt = req["messages"][0]["content"][0]["text"]
            ans = "42" if "two-digit" in prompt else ("red" if "color" in prompt else "3")
            _send_json(h, 200, {"choices": [{"message": {"content": ans, "reasoning_content": "done"}}]})

        srv, t, base = _start_mock_server(_handler)
        try:
            res = probes_v2.probe_vision(base, "demo", timeout=10)
            self.assertEqual(res["status"], "verified")
            self.assertEqual(res["passed_count"], 3)
            self.assertTrue(seen_ctk[0])
            self.assertFalse(any(seen_ctk[1:]))
            self.assertIn(256, seen_max)
        finally:
            _stop_mock_server(srv, t)

    # I4: validator constraints on ranks, smoothness, staggered, vision.
    def test_i4_strict_validator_constraints(self):
        # Ranks: rank-00.json and rank-16.json rejected.
        for bad_name in ("provenance/ranks/rank-00.json", "provenance/ranks/rank-16.json"):
            self.assertFalse(any(rx.fullmatch(bad_name) for rx, _ in bundle.NAME_CAPS), bad_name)
        valid_rank = {
            "schema_version": 1, "rank": 0, "gpu_index": 0, "vendor": "nvidia",
            "name": "NVIDIA GB10", "gpu_uuid_sha256_16": "0" * 16,
            "driver_version": "570.1", "throttle_events": [], "thermal_slowdown": False, "source": "nvidia-smi",
        }
        self.assertEqual(disclosure.validate_rank_entry(valid_rank, 0), [])
        for bad_patch in (
            {"schema_version": 2},
            {"gpu_index": -1},
            {"gpu_index": True},
            {"driver_version": "GPU-11111111-2222-3333-4444-555555555555"},
            {"throttle_events": ["BAD EVENT!"]},
            {"thermal_slowdown": "no"},
            {"source": "unknown"},
        ):
            self.assertTrue(disclosure.validate_rank_entry({**valid_rank, **bad_patch}, 0), bad_patch)

        # Smoothness: skipped+available, csv_only+sse_observer, measured+empty groups, duplicate group/repeat.
        sm = _build_full_smoothness()
        self.assertTrue(validate._validate_smoothness_probe({"status": "skipped", "available": True}, {}))
        self.assertTrue(validate._validate_smoothness_probe({"status": "csv_only", "available": True, "source": "sse_observer", "groups": sm["groups"], "summary": sm["summary"]}, {}))
        self.assertTrue(validate._validate_smoothness_probe({"status": "measured", "available": True, "source": "sse_observer", "groups": [], "summary": {}}, {}))
        dup_g = copy.deepcopy(sm)
        dup_g["groups"].append(copy.deepcopy(dup_g["groups"][0]))
        self.assertTrue(validate._validate_smoothness_probe(dup_g, {}))
        dup_r = copy.deepcopy(sm)
        dup_r["groups"][0]["repeats"][1]["repeat"] = 1
        self.assertTrue(validate._validate_smoothness_probe(dup_r, {}))

        # Staggered: streams != 4, len != repeats_requested, repeats_requested != 3 on full run, dup repeat.
        rep = {"repeat": 1, "streams_ok": 4, "streams_err": 0, "wall_s": 10.0, "max_gap_ms": 100.0, "p99_itl_ms": 20.0}
        self.assertTrue(validate._validate_staggered_probe({"status": "measured", "available": True, "streams": 2, "repeats_requested": 3, "repeats": [rep, {**rep, "repeat": 2}, {**rep, "repeat": 3}]}, {}))
        self.assertTrue(validate._validate_staggered_probe({"status": "measured", "available": True, "streams": 4, "repeats_requested": 3, "repeats": [rep]}, {}))
        self.assertTrue(validate._validate_staggered_probe({"status": "measured", "available": True, "streams": 4, "repeats_requested": 1, "repeats": [rep]}, {}))
        # "partial": true must NOT bypass repeats_requested == 3 on a full bundle/2 run; only is_quick_or_dry allows it.
        partial_1 = {"status": "measured", "available": True, "partial": True, "streams": 4, "repeats_requested": 1, "repeats": [rep], "wall_s_median": 10.0, "max_gap_ms": 100.0, "max_gap_ms_worst": 100.0, "p99_itl_ms": 20.0}
        self.assertTrue(validate._validate_staggered_probe(partial_1, {}, is_quick_or_dry=False))
        self.assertEqual(validate._validate_staggered_probe(partial_1, {}, is_quick_or_dry=True), [])
        p_part = self.tmp / "stag_partial.rbz"
        _build_full_bundle2(p_part, self.key, mutate_files=lambda f, r: f.__setitem__("probes/staggered_c4.json", json.dumps(partial_1).encode()))
        self.assertNotEqual(self._validate(p_part)[0].level, "valid")
        self.assertTrue(validate._validate_staggered_probe({"status": "measured", "available": True, "streams": 4, "repeats_requested": 3, "repeats": [rep, rep, rep]}, {}))
        self.assertTrue(validate._validate_staggered_probe({"status": "skipped", "available": True}, {}))

        # Non-dict JSON passed directly to probe validators must return an error, never crash.
        for fn, args in (
            (validate._validate_smoothness_probe, ([], {})),
            (validate._validate_staggered_probe, ("bad", {})),
            (validate._validate_prefix_replay_v2, ([], {}, {})),
            (validate._validate_batch_parity_probe, (123,)),
            (validate._validate_vision_probe, ([],)),
            (validate._validate_context_probe, ("x",)),
        ):
            self.assertEqual(fn(*args), ["unreadable JSON object"], fn.__name__)

        # Vision: wrong sha, duplicate check, extra key raw_text.
        shas = {n: bundle.sha256_bytes(png) for n, _, png, _ in probes_v2.build_vision_fixtures()}
        good_checks = [{"check": n, "image_sha256": shas[n], "passed": True, "http_status": 200, "answer_len": 2} for n in ("ocr_42", "color_red", "count_3")]
        self.assertEqual(validate._validate_vision_probe({"status": "verified", "total_count": 3, "passed_count": 3, "checks": good_checks}), [])
        self.assertTrue(validate._validate_vision_probe({"status": "verified", "total_count": 3, "passed_count": 3, "checks": [{**good_checks[0], "image_sha256": "0" * 64}, good_checks[1], good_checks[2]]}))
        self.assertTrue(validate._validate_vision_probe({"status": "verified", "total_count": 3, "passed_count": 3, "checks": [good_checks[0], good_checks[0], good_checks[2]]}))
        self.assertTrue(validate._validate_vision_probe({"status": "verified", "total_count": 3, "passed_count": 3, "checks": [{**good_checks[0], "raw_text": "secret"}, good_checks[1], good_checks[2]]}))

    # I5: forged bundle/2 metric keys in bundle/1 rejected by validate and stripped by rows.
    def test_i5_bundle2_metrics_rejected_and_stripped_on_bundle1(self):
        legacy = Path(__file__).resolve().parents[1] / "fixtures" / "test-run.rbz"
        members = bundle.read(legacy)
        files = {k: v for k, v in members.items() if k not in (bundle.MANIFEST, bundle.SIGNATURE)}
        res = json.loads(files["result.json"])
        res["signer_key_id"] = bundle.key_id(bundle.raw_public(self.key))
        res["metrics"]["ttft_p95_ms"] = 10.0
        res["metrics"]["replay_reuse_ratio"] = 0.99
        files["result.json"] = json.dumps(res).encode()
        p = self.tmp / "v1_forged_m.rbz"
        bundle.write(files, p, self.key, "2026-12-17T12:00:00+00:00", bundle_format=BUNDLE_FORMAT_V1)
        rep, _ = self._validate(p)
        self.assertNotEqual(rep.level, "valid")

        row = {"metrics": {"c1_draftable_toks": 100.0, "ttft_p95_ms": 10.0, "requests_err": 0, "replay_parity_match": True}}
        rows.attach_bundle2_fields(row, {}, {}, BUNDLE_FORMAT_V1, [])
        self.assertEqual(row["metrics"], {"c1_draftable_toks": 100.0})

    def test_short_prefix_replay_omits_parity_and_flags_min_ok_false(self):
        p = self.tmp / "short_rp.rbz"

        def _mut(files, result):
            rp = json.loads(files["probes/prefix_replay.json"])
            rp.update({
                "prompt_tokens": 100,
                "warm_prompt_tokens": 100,
                "prompt_tokens_min_ok": False,
                "cached_tokens_reused": 95,
                "reuse_ratio": 0.95,
                "greedy_parity_match": True,
            })
            raw = json.dumps(rp).encode()
            files["probes/prefix_replay.json"] = raw
            files["provenance/prefix_replay.json"] = raw
            result["metrics"]["replay_reuse_ratio"] = 0.95
            result["metrics"]["replay_parity_match"] = True

        res, _ = _build_full_bundle2(p, self.key, mutate_files=_mut)
        members = bundle.read(p)
        csv_rows = [r for n, v in members.items() if n.endswith(".csv") for r in parse_csv(v.decode())]
        row = rows.build_row(res, p.name, "f" * 64, 1, "alice", "2026-12-17T12:05:00Z")
        rows.attach_bundle2_fields(row, members, res, BUNDLE_FORMAT, csv_rows)
        tel = row["bundle2_telemetry"]
        self.assertEqual(tel["replay_prompt_tokens"], 100)
        self.assertIs(tel["prefix_replay_min_ok"], False)
        self.assertNotIn("replay_reuse_ratio", tel)
        self.assertNotIn("replay_parity_match", tel)
        self.assertNotIn("replay_cached_tokens_reused", tel)
        self.assertNotIn("replay_reuse_ratio", row["metrics"])
        self.assertNotIn("replay_parity_match", row["metrics"])

    # I7: chunked body negative size, userinfo host, IPv6 bracket, commit_attempt prune, SSE line cap.
    def test_i7_proxy_bounds_and_host_sanitization(self):
        with self.assertRaises(ValueError):
            smoothness.SmoothnessObserverProxy("http://user:pass@127.0.0.1:8000/v1")
        v6 = smoothness.SmoothnessObserverProxy("http://[::1]:8000/v1")
        self.assertEqual(v6._host_header, "[::1]:8000")

        for bad_chunk in (b"-5\r\nhello\r\n0\r\n\r\n", b"+5\r\nhello\r\n0\r\n\r\n", b"zzzz\r\n"):
            h = SimpleNamespace(headers={"Transfer-Encoding": "chunked"}, rfile=io.BytesIO(bad_chunk))
            with self.assertRaises(ValueError):
                smoothness._read_request_body(h)

        proxy = smoothness.SmoothnessObserverProxy("http://127.0.0.1:9/v1")
        proxy.begin_attempt("draftable", 0)
        proxy.begin_attempt("draftable", 1)
        proxy.commit_attempt("draftable", 1)
        self.assertEqual(list(proxy._attempts["draftable"].keys()), [1])

        # Oversized SSE line (> MAX_SSE_LINE_BYTES) triggers clean abort with malformed count and no 502.
        class _HugeResp:
            status = 200
            reason = "OK"

            def getheader(self, k, default=None):
                return "text/event-stream" if k.lower() == "content-type" else default

            def getheaders(self):
                return [("Content-Type", "text/event-stream")]

            def readline(self, limit=-1):
                return b"data: " + b"x" * 2048

        class _HugeConn:
            def request(self, *a, **kw):
                pass

            def getresponse(self):
                return _HugeResp()

            def close(self):
                pass

        with mock.patch.object(smoothness, "MAX_SSE_LINE_BYTES", 1024):
            with smoothness.SmoothnessObserverProxy("http://127.0.0.1:9/v1", warmup_seconds=0.0) as px:
                px._open_upstream = lambda: _HugeConn()
                px.begin_attempt("draftable", 0)
                px.set_context("draftable", 1, 1, warmup_seconds=0.0)
                port = int(px.base_url.split(":")[2].split("/")[0])
                raw_req = b"POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"
                with socket.create_connection(("127.0.0.1", port), timeout=5) as sock:
                    sock.sendall(raw_req)
                    wire = sock.recv(4096)
                self.assertNotIn(b"HTTP/1.1 502", wire)
                deadline = time.monotonic() + 2.0
                while not px.has_samples() and time.monotonic() < deadline:
                    time.sleep(0.01)
                rep = px.summarize()["groups"][0]["repeats"][0]
                self.assertEqual(rep["malformed_sse_lines"], 1)
                self.assertEqual(rep["truncated_streams"], 1)

    # I8: validate_recipe_url rejects leading/trailing whitespace and control chars.
    def test_i8_recipe_url_rejects_whitespace_and_control_chars(self):
        for bad in (
            "https://example.com/r ",
            " https://example.com/r",
            "https://example.com/r\n",
            "https://example.com/r\r\n",
            "https://example.com/r\x00",
            "   ",
        ):
            with self.assertRaises(ValueError, msg=repr(bad)):
                disclosure.validate_recipe_url(bad)

    # I9: skip CPU fallback when peer files supplied; enforce 16-rank cap inside loop; OSError -> ValueError.
    def test_i9_rank_provenance_and_weights_oserror(self):
        peer = self.tmp / "peer0.json"
        peer.write_text(json.dumps({"vendor": "nvidia", "name": "NVIDIA GB10"}), encoding="utf-8")
        with mock.patch.object(disclosure, "sh", return_value=None), mock.patch.object(platform, "system", return_value="Linux"):
            ranks = disclosure.collect_rank_provenance(extra_files=[peer])
            self.assertEqual(len(ranks), 1)
            self.assertEqual(ranks[0]["vendor"], "nvidia")

        # 16 ranks in first file; 2nd file must raise before being read.
        sixteen = self.tmp / "r16.json"
        sixteen.write_text(json.dumps([{"vendor": "nvidia", "name": f"GPU {i}"} for i in range(16)]), encoding="utf-8")
        missing_second = self.tmp / "should_not_be_read.json"
        with mock.patch.object(disclosure, "sh", return_value=None), mock.patch.object(platform, "system", return_value="Linux"):
            with self.assertRaisesRegex(ValueError, "at most 16"):
                disclosure.collect_rank_provenance(extra_files=[sixteen, missing_second])

        wdir = self.tmp / "w"
        wdir.mkdir()
        (wdir / "m.safetensors").write_bytes(b"abc")
        with mock.patch.object(Path, "open", side_effect=OSError("disk error")):
            with self.assertRaises(ValueError):
                disclosure.hash_weights_dir(wdir)

    # Nit 4: prompt_count <= 0 guard, salt JSON encoding, hostname scrubbing in rank provenance.
    def test_nit4_guards_and_hostname_scrub(self):
        r0 = probes_v2.probe_batch_parity("http://127.0.0.1:9/v1", "demo", prompt_count=0)
        self.assertEqual(r0["status"], "error")
        raw, _ = probes_v2._build_context_payload_bytes("demo", 'a"b\\c\nd', 20, max_tokens=1, repeats_override=2)
        parsed = json.loads(raw.decode("utf-8"))
        self.assertIn('a"b\\c\nd', parsed["messages"][0]["content"])

        with mock.patch.object(platform, "node", return_value="my-secret-host"):
            csv_line = "0, my-secret-host GPU, GPU-11111111-2222-3333-4444-555555555555, 570.1, 2400, 1600, 2418, 60, 80, 140, 100, 128000, 0x0\n"
            ranks = disclosure.parse_nvidia_smi_ranks(csv_line)
            self.assertNotIn("my-secret-host", ranks[0]["name"])
            self.assertIn(redact.R, ranks[0]["name"])


if __name__ == "__main__":
    unittest.main()
