// Attacker-input tests for the site's row checks. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { checkRow, commandValuesOk, shellQuote, validRunId } from "../lib/rowcheck.ts";

const good = () => ({
  run_id: "3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e",
  submitter: "alice",
  submitted_at: "2026-12-09T10:00:00+00:00",
  model_repo: "org/model-8B",
  model_revision: "a".repeat(40),
  quant: "FP8",
  cert_level: "submitted",
  hardware: { hardware_class: "rtx-4090", gpus: ["RTX 4090"], cooling: "air" },
  software: { engine: "vllm", engine_version: "0.11", spec_decoding: "none", launch_args: ["--max-model-len", "8192"] },
  metrics: { c1_draftable_toks: 100, c4_agg_toks: 300, ttft_ms_p50: 120, quality_score: 70, repeats: 3, error_count: 0 },
});

test("a well-formed row passes", () => assert.equal(checkRow(good()), true));

test("N1: wrong types are rejected", () => {
  const cases = [
    (r) => { r.submitted_at = 123; },
    (r) => { r.hardware.gpus = 5; },
    (r) => { r.metrics.c1_draftable_toks = "fast"; },
    (r) => { r.metrics.quality_score = { a: 1 }; },
    (r) => { r.software.launch_args = "rm -rf /"; },
    (r) => { r.hidden = "yes"; },
    (r) => { r.cert_level = "reference-plus"; },
    (r) => { r.software.engine = "vllm; id"; },
    (r) => { r.hardware.hardware_class = "x".repeat(5000); },
    (r) => { r.submitter = "<script>alert(1)<\/script>"; },
    (r) => { r.hardware = null; },
    (r) => { r.metrics = []; },
  ];
  for (const edit of cases) {
    const r = good();
    edit(r);
    assert.equal(checkRow(r), false, JSON.stringify(r).slice(0, 120));
  }
  assert.equal(checkRow(null), false);
  assert.equal(checkRow("row"), false);
  assert.equal(checkRow([]), false);
});

test("N1: fake verifications must be well formed", () => {
  const r = good();
  r.verifications = [{ verifier: "bob", at: "not a date", result: "pass" }];
  assert.equal(checkRow(r), false);
  r.verifications = [{ verifier: "bob", at: "2026-12-09T10:00:00Z", result: "pass", note: "x".repeat(5000) }];
  assert.equal(checkRow(r), false);
  r.verifications = [{ verifier: "bob", at: "2026-12-09T10:00:00Z", result: "pass" }];
  assert.equal(checkRow(r), true);
});

test("A1: shell metacharacters never pass the declared-field formats", () => {
  for (const v of ["a/b; rm -rf /", "a/b$(id)", "a/b" + String.fromCharCode(96) + "id" + String.fromCharCode(96), "a/b && x", "../x/y", "a b/c", "a/b\n"]) {
    const r = good();
    r.model_repo = v;
    assert.equal(checkRow(r), false, v);
    assert.equal(commandValuesOk({ modelRepo: v }), false, v);
  }
  assert.equal(commandValuesOk({ revision: "0".repeat(39) + "'" }), false);
  assert.equal(commandValuesOk({ quant: "FP8; id" }), false);
  assert.equal(commandValuesOk({ engine: "vllm; id" }), false);
  assert.equal(commandValuesOk({ modelRepo: "org/model-8B", revision: "a".repeat(40), engine: "vllm", quant: "FP8" }), true);
});

test("A1: shellQuote closes and reopens single quotes", () => {
  assert.equal(shellQuote("abc"), "'abc'");
  assert.equal(shellQuote("a'b"), "'a'\\''b'");
  assert.equal(shellQuote("$(id)"), "'$(id)'");
});

test("A2: run ids must be uuid4, test-* or example-*", () => {
  assert.equal(validRunId("3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e"), true);
  assert.equal(validRunId("3f2b8c1e-6a4d-1f7b-9c2e-1d5a7b8c9d0e"), false);
  assert.equal(validRunId("../../etc/passwd"), false);
  assert.equal(validRunId("example-a"), false);
  assert.equal(validRunId("example-a", true), true);
  assert.equal(validRunId(42), false);
});

test("N1: tool_eval_hard_score, cli_version, and raw_sha256 validate strictly", () => {
  const ok = good();
  ok.cli_version = "0.2.10";
  ok.metrics.tool_eval_hard_score = { think: 81.0, no_think: 87.0 };
  ok.raw_sha256 = { "raw/run.csv": "a".repeat(64) };
  assert.equal(checkRow(ok), true);

  const badTe = good();
  badTe.metrics.tool_eval_hard_score = { think: "high" };
  assert.equal(checkRow(badTe), false);

  const badSha = good();
  badSha.raw_sha256 = { "raw/run.csv": "not-a-sha" };
  assert.equal(checkRow(badSha), false);

  const splitEvidence = good();
  splitEvidence.raw_sha256 = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`raw/run-${i}.csv`, "a".repeat(64)]));
  assert.equal(checkRow(splitEvidence), true);

  const okRecipe = good();
  okRecipe.recipe_url = "https://github.com/random-llama/dgx-spark-dsv41-1000gbs-recipe";
  assert.equal(checkRow(okRecipe), true);

  for (const badUrl of ["javascript:alert(1)", "http://example.com/recipe", "https://github.com/a b", "https://github.com/a<script>"]) {
    const r = good();
    r.recipe_url = badUrl;
    assert.equal(checkRow(r), false, badUrl);
  }
});
