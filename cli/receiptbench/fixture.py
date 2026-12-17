"""Test fixture bundles. They pass every check but carry no real numbers.

They are only meant for the test dataset (receiptbench/results-test). The bot
refuses to merge them anywhere else.
"""
import csv
import io
import json
import uuid
from datetime import datetime, timezone

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from . import bundle, disclosure
from .metrics import parse_csv, summarize
from .pins import BUNDLE_FORMAT, HARNESS_VERSION, HARNESSES, MEASURE_SECONDS, SPARKLAB_SAMPLING, SPEC_VERSION, TOOL_EVAL_SCENARIOS

FIXTURE_REPO = "receiptbench/test-fixture"
FIXTURE_NOTE = "Test fixture. Not a real benchmark run."
FIELDS = ["model", "git_hash", "engine", *SPARKLAB_SAMPLING, "workload", "concurrency", "repeat", "window_s", "requests_ok", "requests_err", "aggregate_tok_s",
          "per_stream_wall_tok_s_median", "ttft_p50_ms", "token_source"]


def _csv(workload, scale):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=FIELDS)
    w.writeheader()
    for rep, jitter in enumerate([0.99, 1.0, 1.01], start=1):
        for c in (1, 4, 8):
            w.writerow({"model": FIXTURE_REPO, "git_hash": HARNESSES["sparklab"]["commit"][:7], "engine": "other", **SPARKLAB_SAMPLING,
                        "workload": workload, "concurrency": c, "repeat": rep, "window_s": MEASURE_SECONDS,
                        "requests_ok": 10, "requests_err": 0, "aggregate_tok_s": round(scale * c * jitter, 3),
                        "per_stream_wall_tok_s_median": round(scale * jitter, 3),
                        "ttft_p50_ms": round(300 * jitter, 3), "token_source": "usage"})
    return buf.getvalue().encode()


def tool_eval_fixture(model, thinking, score):
    scenarios = sorted(TOOL_EVAL_SCENARIOS)
    max_points = len(scenarios) * 2
    points = round(score / 100 * max_points)
    results = []
    for index, scenario_id in enumerate(scenarios):
        earned = min(2, max(0, points - index * 2))
        results.append({"scenario_id": scenario_id, "points": earned, "status": ("fail", "partial", "pass")[earned]})
    return json.dumps({
        "schema_version": "1",
        "tool_eval_bench_version": HARNESSES["tool-eval-bench"]["tag"].removeprefix("v"),
        "status": "completed",
        "final_score": score,
        "total_scenarios": len(scenarios),
        "config": {
            "model": model,
            "seed": 42,
            "temperature": 0.0,
            "max_turns": 8,
            "concurrency": 1,
            "error_rate": 0.0,
            "weight_by_difficulty": False,
            "scenario_count": len(scenarios),
            "scenario_ids": scenarios,
            "extra_params": None if thinking else {"chat_template_kwargs": {"enable_thinking": False}},
        },
        "metadata": {"model": model, "thinking_enabled": thinking},
        "scores": {"final_score": score, "total_points": points, "max_points": max_points, "scenario_results": results},
    }).encode()


def is_fixture(result):
    return (result or {}).get("model_repo") == FIXTURE_REPO


def make_fixture(out, run_id=None, key=None, submitter="receiptbench-test", created_at=None, bundle_format=BUNDLE_FORMAT):
    key = key or Ed25519PrivateKey.generate()
    created_at = created_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    files = {"raw/draftable.csv": _csv("draftable", 100), "raw/adversarial.csv": _csv("adversarial", 80),
             "raw/tool-eval-think.json": tool_eval_fixture(FIXTURE_REPO, True, 82),
             "raw/tool-eval-no_think.json": tool_eval_fixture(FIXTURE_REPO, False, 80)}
    s = summarize([r for n, v in files.items() if n.endswith(".csv") for r in parse_csv(v.decode())])
    extra_metrics = {}
    if bundle_format == BUNDLE_FORMAT:
        files["disclosure.json"] = json.dumps(disclosure.build_disclosure(), indent=2).encode()
        extra_metrics = {
            "requests_err": 0,
            "truncated_streams": 0,
            "malformed_sse_lines": 0,
            "ungraded_tool_eval_think": 0,
            "ungraded_tool_eval_no_think": 0,
        }
    result = {
        "run_id": run_id or "test-" + uuid.uuid4().hex[:12],
        "submitter": submitter,
        "submitted_at": created_at,
        "spec_version": SPEC_VERSION,
        "harness_version": HARNESS_VERSION,
        "dry_run": False,
        "signer_key_id": bundle.key_id(bundle.raw_public(key)),
        "harnesses": {n: {"head": p["commit"], "clean": True} for n, p in HARNESSES.items()},
        "model_repo": FIXTURE_REPO,
        "model_revision": "0" * 40,
        "quant": "FP8",
        "context_window": None,
        "hardware": {"hardware_class": "rtx-4090", "cooling": "test fixture"},
        "software": {"engine": "other", "engine_version": "fixture", "spec_decoding": "none", "launch_args": []},
        "metrics": {
            **{k: s[k] for k in ("c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50", "repeats", "error_count")},
            "quality_score": 80,
            "tool_eval_hard_score": {"think": 82, "no_think": 80},
            **extra_metrics,
        },
        "repeat_values": s["repeat_values"],
        "retokenized": {"match": True, "reason": "fixture"},
        "provenance": {"clocks_before": {"available": True}, "clocks_after": {"available": True},
                       "idle": {"listening": {"available": True}}, "kernel_errors": {"available": True, "lines": []},
                       "weights": {"files": {"fixture.safetensors": "0" * 64}}},
        "notes": FIXTURE_NOTE,
    }
    files["result.json"] = json.dumps(result, indent=2).encode()
    bundle.write(files, out, key, created_at, bundle_format=bundle_format)
    return result
