// Attacker-input and ranking tests for the site. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { board, buildLabel, cleanPasses, defaults, display, label, matchesSearch, methodHref, modelFamily, modelLabel, modelOptions, name, outcomes, paired, parseView, profile, publicReceiptPath, query, reasons, runTitle, runVariants, sparkModelBench, totals, value } from "../lib/board.ts";
import { boardHighlights, highlights, peer } from "../lib/highlights.ts";
import { linkBuilds, buildHistories } from "../lib/build-history.ts";
import { scoringPreview, scoringPreviewV07 } from "../lib/scoring-preview.ts";
import { inferDivision, resolveDivision } from "../lib/divisions.ts";
import { hardwareKey, hardwareLabel } from "../lib/hardware.ts";
import { formatV08Pending, markdownCell, markdownReceipt, postText } from "../lib/share.ts";
import { median, reference, range } from "../lib/stats.ts";
import { compareHref, livePins, receiptCompareHref, ref, viewHref } from "../lib/board.ts";
import { EXAMPLE_RUNS } from "../lib/examples.ts";
import {
  canActivateFullV08, contextCredit, CURRENT_INDEX, extractBundle2Telemetry, hypCredit, INDEX_MAX, INDEX_PARTS, INDEX_VERSIONS, indexMax, indexParts,
  indexPending, isBundle2Run, isIndexVersion, logDimCredit, maxDeviationPct, provisionalIndex, scoredParts, scoreV8,
  speedCredit, timingCredit, V08_BUNDLE1_MAX, V08_CUTOVER_MIN_RUNS, V08_CUTOVER_MIN_SUBMITTERS, V08_PENDING_BUNDLE2, V08_PENDING_LONG_CONTEXT, V08_SAFETY_CAP,
} from "../lib/receipt-index.ts";
import { compareReadings, sharedPasses } from "../lib/comparison.ts";
import { loadKeys, readEvidence } from "../lib/evidence.ts";
import { HARNESSES } from "../lib/harnesses.ts";
import { CLI_VERSION, GIT_SOURCE, UVX } from "../lib/site.ts";
import { localFields, localRun, setupText } from "../lib/local-run.ts";
import { buildRunCommand, editField } from "../lib/run-command.ts";
import { boardChange, chips, filterCounts, filterPatch, resetFilters } from "../lib/filters.ts";
import { effectiveLevel, independentChecks } from "../lib/levels.ts";
import { GET as checkSubmissions } from "../app/api/cron/submissions/route.ts";
import { GET as getSpark } from "../app/api/dual-spark/route.ts";
import { BUNDLE2_METRIC_KEYS, checkRow, commandValuesOk, expectedMinRanks, resolvePublishedDivision, sanitizeBundle2Disclosure, sanitizeBundle2Telemetry, sanitizeDivisionEvidence, sanitizeVisionStatus, shellQuote, validRunId, validEngineUrl } from "../lib/rowcheck.ts";

test("engine URLs allow local servers and proxy paths without credentials or ambiguous suffixes", () => {
  for (const url of ["http://localhost:8000", "https://engine.example/proxy/v1/", "http://[::1]:1234"]) {
    assert.equal(validEngineUrl(url), true, url);
  }
  for (const url of ["bad url", "file:///tmp", "http://", "http:///proxy", "http://a:", "http://a:0",
    "http://a:65536", "http://user@example.com", "http://host?q=1", "http://a/#", "http://a b"]) {
    assert.equal(validEngineUrl(url), false, url);
  }
});
import { computeDeltaNll, dedupBestPerModel, inferFidelityTier, modelBaseFamily, modelFamilyKey, modelFamilyTitle, resolveFidelity } from "../lib/fidelity.ts";
import {
  effectiveSpeed,
  frontierIds,
  indexBreakdown,
  overallNoise,
  overallScore,
  parseMinQuality,
  parseTilt,
  rankOverallWithTies,
  tiedOverall,
} from "../lib/ranking.ts";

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

test("published model sources are bounded and cannot promote the run's certification", () => {
  const detected = { status: "detected", release: "2507", base_model: "org/Qwen3-Instruct-2507", evidence: ["local_snapshot", "local_metadata"] };
  const verified = { ...detected, status: "verified", evidence: ["local_snapshot", "hf_base_model", "hub_verified"] };
  const unknown = { status: "unknown", release: null, base_model: null, evidence: [] };
  for (const model_lineage of [
    unknown, { ...unknown, evidence: ["conflict"] }, verified, detected,
    { ...verified, release: null, base_model: "org/Model" }, { ...detected, base_model: null, evidence: ["repository"] },
    { ...detected, release: "v1.0_rc-2", base_model: null, evidence: ["repository"] },
  ]) {
    const run = { ...good(), model_lineage };
    assert.ok(checkRow(run));
    assert.equal(effectiveLevel(run), "submitted");
  }
  for (const model_lineage of [
    null, false, "verified", [], {}, { ...detected, status: ["verified"] },
    { ...detected, url: "https://example.org" }, { ...detected, release: undefined },
    { ...unknown, release: "1214" }, { ...unknown, base_model: "org/model" },
    { ...verified, evidence: ["repository"] }, { ...verified, evidence: ["revision_record"] },
    { ...verified, evidence: ["hub_verified"] }, { ...verified, evidence: ["hf_base_model", "hub_verified"] },
    { ...verified, evidence: [...verified.evidence, "user_confirmed"] }, { ...verified, release: "2508" },
    { ...verified, base_model: null }, { ...verified, release: null },
    { ...verified, evidence: ["conflict", "hub_verified"] }, { ...verified, release: null, base_model: null },
    ...[null, [], ["hub_verified"], ["constructor"], ["__proto__"], ["repository", "repository"],
      ["https://example.org"], [false], [{}]].map(evidence => ({ ...detected, evidence })),
    ...["", "<script>", "ab\n", "x".repeat(33), "a b", "v1/2", "A:2", 1017, ["2507"]].map(release => ({ ...detected, release })),
    ...["https://example.org", "org/../evil", "org/.", "org/..", "org/model?x", "org/.git", "org/name--tag",
      "org/path.git", "org/hf_123456789012", "org/" + "x".repeat(97), "localhost/model", "box.local/model", "127.0.0.1/model",
      "org/sk_12345678", "org/model-8B", "org/" + good().run_id, "org/box.ngrok-free.dev", "box.ts.net/model",
      "org/box.localtunnel.me", "org/AKIA12345678", "org/gho_12345678", []].map(base_model => ({ ...detected, base_model })),
  ]) assert.equal(checkRow({ ...good(), model_lineage }), false, JSON.stringify(model_lineage));
  assert.equal(checkRow({ ...good(), model_lineage: verified, model_revision: "0".repeat(40) }), false);
  assert.equal(checkRow({ ...good(), model_lineage: verified, model_repo: "org/Qwen3-Instruct-2508" }), false);
});

test("detected releases respect conflicting sources, explicit choices and alias-only fallback", () => {
  const run = { ...good(), model_repo: "org/DeepSeek-V4.1-Flash-1017-GGUF" };
  const evidence = ["repository", "local_metadata"];
  const model_lineage = { status: "detected", release: "1017", base_model: "upstream/DeepSeek-V4.1-Flash-1214", evidence };
  const accepted = patch => checkRow({ ...run, model_lineage: { ...model_lineage, ...patch } });
  assert.equal(accepted({}), false, "unresolved conflict with an upstream date");
  assert.equal(accepted({ release: "1214" }), false, "unresolved conflict with a declared date");
  assert.equal(accepted({ evidence: [...evidence, "user_confirmed"] }), false, "the chosen base controls the release");
  assert.ok(accepted({ release: "1214", evidence: [...evidence, "user_confirmed"] }));
  assert.ok(accepted({ release: "1214", evidence: ["local_metadata"] }), "a server alias is not model evidence");
  assert.ok(accepted({ release: null, base_model: "org/Undated", evidence: [...evidence, "user_confirmed"] }));
  assert.ok(accepted({ release: "1017", base_model: null, evidence: ["repository"] }));
  assert.equal(accepted({ evidence: ["user_confirmed"] }), false);
  assert.equal(accepted({ base_model: null, evidence: ["local_snapshot"] }), false);
});

test("copy setup describes the original public rig, never local edits or hidden fields", () => {
  const r = good();
  r.software.launch_args = ["PRIVATE_ARG"];
  r.hardware.cooling = "PRIVATE_COOLING";
  r.hardware.parallelism = "TP2";
  r.hardware.interconnect = "NVLink";
  r.draft_model_repo = "owner/draft";
  r.draft_model_revision = "f".repeat(40);
  r.cli_version = "0.2.0";
  r.fidelity_tier = "lossy";
  const setup = setupText(r);
  assert.match(setup, /Fidelity · lossy/);
  for (const field of [r.run_id, r.model_repo, r.model_revision, r.quant, "TP2", "NVLink", "0.11", "0.2.0",
    "4090", "owner/draft@" + r.draft_model_revision, "Partial setup"]) assert.ok(setup.includes(field), field);
  assert.doesNotMatch(setup, /PRIVATE_/);
  r.recipe_url = "https://example.org/guide";
  assert.ok(setupText(r).includes(r.recipe_url));
  assert.doesNotMatch(setupText(r), /Partial setup/);
});

test("copyable documentation and agent instructions use the site installer", () => {
  for (const name of ["README.md", "AGENTS.md", "docs/receiptbench-prototype.html", "docs/receiptbench-prototype-v2.html"]) {
    const doc = readFileSync(new URL("../" + name, import.meta.url), "utf8");
    const installs = [...doc.matchAll(/uvx --from "receiptbench\[hub\]==[^"]+"/g)].map(m => m[0]);
    assert.deepEqual([...new Set(installs)], [UVX], name);
    const pins = [...doc.matchAll(/receiptbench\[hub\]==([\d.]+)/g)].map(m => m[1]);
    assert.deepEqual([...new Set(pins)], [CLI_VERSION], name);
    if (name === "README.md") assert.ok(doc.includes(GIT_SOURCE));
    if (name === "AGENTS.md") {
      assert.match(doc, /press Enter for \*\*Unknown\*\*/);
      assert.match(doc, /Never pass `--yes`/);
    }
  }
});

test("full and quick local commands agree with their agent prompts and stay separate from submission", () => {
  const r = good();
  r.software = { engine: "other", engine_version: "TensorFold 2026", launch_args: ["UNTRUSTED_ARG"] };
  r.hardware.parallelism = "UNTRUSTED_TOPOLOGY";
  r.recipe_url = "https://example.org/UNTRUSTED_RECIPE";
  const fields = localFields(r);
  assert.equal(fields.engine, "tensorfold");
  assert.equal(fields.revision, r.model_revision);
  fields.baseUrl = "http://localhost:1234/v1";
  fields.quant = "EXL3-2.8bpw";
  fields.cooling = "other machine";
  for (const quick of [true, false]) {
    const { command, prompt } = localRun(r, fields, quick);
    assert.ok(command.startsWith(`${UVX} receiptbench run `));
    assert.ok(prompt.includes(`uvx --from "receiptbench[hub]==${CLI_VERSION}" receiptbench versions --json`));
    assert.equal(command.includes("--quick"), quick);
    assert.match(command, /--base-url 'http:\/\/localhost:1234\/v1'/);
    assert.ok(command.includes("--revision '" + fields.revision + "'"));
    assert.match(command, /--engine 'tensorfold' --quant 'EXL3-2.8bpw'/);
    assert.ok(prompt.includes(command));
    assert.match(prompt, /Keep the result local/);
    if (quick) {
      assert.match(prompt, /skip the Hugging Face weight lookup/);
      assert.doesNotMatch(prompt, /which upstream model/);
    } else {
      assert.match(prompt, /press Enter for Unknown/);
      assert.match(prompt, /separately from run certification/);
    }
    assert.doesNotMatch(prompt, /--submit|--yes|other machine|UNTRUSTED/);
    assert.doesNotMatch(setupText(r), /localhost|EXL3-2.8bpw|other machine/);
  }
  assert.match(buildRunCommand(fields, true), /run --submit .*--cooling 'other machine'/);
});

test("pinning a served alias works for both local modes and changing repositories drops stale pins", () => {
  const r = good();
  const fields = editField(localFields(r), "servedModel", "local/model:fp8");
  for (const quick of [true, false]) {
    const run = localRun(r, fields, quick);
    assert.match(run.command, /--served-model 'local\/model:fp8'/);
    assert.ok(run.prompt.includes(run.command));
    const changed = editField(fields, "modelRepo", "org/other");
    assert.equal(changed.servedModel, "");
    assert.equal(changed.revision, "");
    assert.doesNotMatch(localRun(r, changed, quick).command, /--served-model|--revision/);
    assert.equal(editField(fields, "quant", "Q4").revision, fields.revision);
    assert.equal(localRun(r, { ...fields, servedModel: "--submit" }, quick).prompt, null);
  }
});

test("examples and incomplete forms cannot produce a runnable agent prompt", () => {
  const example = { ...good(), example: true };
  const fields = localFields(example);
  assert.equal(fields.modelRepo, "");
  assert.equal(fields.revision, "");
  assert.doesNotMatch(setupText(example), /receiptbench\.dev/);
  for (const quick of [true, false]) {
    const blank = localRun(example, fields, quick);
    assert.equal(blank.prompt, null);
    assert.ok(blank.command.includes("<model-repo>"));
    for (const invalid of [{ baseUrl: "http://user@host" }, { modelRepo: "bad repo" },
      { quant: "--submit" }, { engine: "missing" }, { revision: "HEAD" }]) {
      const next = localRun(good(), { ...localFields(good()), ...invalid }, quick);
      assert.equal(next.command, null);
      assert.equal(next.prompt, null);
    }
  }
});

test("optional draft and signer fields cannot break the receipt page", () => {
  for (const [field, valid] of Object.entries({
    draft_model_repo: "owner/draft", draft_model_revision: "d".repeat(40), signer_key_id: "ed25519:" + "a".repeat(16),
  })) {
    for (const v of [undefined, null, valid]) assert.ok(checkRow({ ...good(), [field]: v }));
    for (const v of [42, {}, "x".repeat(256)]) assert.ok(!checkRow({ ...good(), [field]: v }));
  }
});

test("only independent passes support Verified or Reference, preserving older account-only records", () => {
  for (const cert_level of ["verified", "reference"]) {
    const v = { verifier: "bob", result: "pass", at: "2026-12-09T10:00:00Z" };
    const row = { ...good(), cert_level, signer_key_id: "same", verifications: [v] };
    assert.equal(effectiveLevel(row), cert_level);
    v.signer_key_id = "same";
    assert.deepEqual(independentChecks(row), []);
    assert.equal(effectiveLevel(row), "valid");
    v.signer_key_id = "distinct";
    assert.equal(effectiveLevel(row), cert_level);
    v.verifier = "Alice";
    assert.equal(effectiveLevel(row), "valid");
    v.verifier = "bob";
    v.result = "fail";
    assert.equal(effectiveLevel(row), "valid");
    v.signer_key_id = 42;
    assert.equal(checkRow(row), false);
  }
});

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

function makeRun(id, metrics, extra = {}) {
  return {
    ...good(),
    run_id: id,
    cert_level: extra.cert_level ?? "valid",
    model_repo: extra.model_repo ?? good().model_repo,
    quant: extra.quant ?? good().quant,
    fidelity_tier: extra.fidelity_tier,
    metrics: { ...metrics },
    repeat_values: extra.repeat_values,
    thermal: extra.thermal,
  };
}

test("receipt #12 distinguishes certification deviation from v0.3 range fallback", () => {
  const speed = [144.3, 160.15, 156.57];
  const grid = Object.fromEntries(loadKeys.map(k => [k, { speed, wait: [44, 44, 44] }]));
  assert.equal(maxDeviationPct(grid).toFixed(1), "6.1");
  assert.equal(maxDeviationPct(undefined), null);
  const run = makeRun("range", { quality_score: 84, c1_draftable_toks: 156.57, c4_agg_toks: 346 },
    { repeat_values: { c1_draftable_toks: speed } });
  for (const preset of ["balanced", "quality", "speed"]) {
    const fallback = indexBreakdown(run, preset);
    assert.equal(fallback.spreadSource, "range");
    assert.equal(fallback.spreadPct.toFixed(1), "10.3");
    assert.equal(fallback.stability, 0);
    const recorded = indexBreakdown({ ...run, thermal: { worst_spread_pct: 6.1 } }, preset);
    assert.equal(recorded.spreadSource, "workload");
    assert.equal(recorded.spreadPct, 6.1);
    assert.ok(recorded.stability > 0);
    const missing = indexBreakdown({ ...run, repeat_values: undefined }, preset);
    assert.equal(missing.spreadSource, null);
    assert.equal(missing.spreadPct, null);
  }
});

test("ranking: lossless 32K anchor run scores exact 100.0 on every tilt with 40/25/20/15 pillar sum", () => {
  const anchor = makeRun(
    "anchor",
    {
      c1_draftable_toks: 100,
      c1_adversarial_toks: 80,
      c4_agg_toks: 200,
      c8_agg_toks: 300,
      ttft_ms_p50: 50,
      prefill_32k_toks: 3000,
      replay_32k_ttft_ms: 250,
      quality_score: 100,
      error_count: 0,
    },
    {
      quant: "BF16",
      fidelity_tier: "lossless",
      repeat_values: { c1_draftable_toks: [99.5, 100, 100.5] },
    },
  );
  for (const tilt of ["speed", "balanced", "quality"]) {
    const b = indexBreakdown(anchor, tilt);
    assert.ok(b, tilt);
    assert.equal(b.gate, 1);
    assert.ok(Math.abs(b.total - 100) < 1e-9, `${tilt} total=${b.total}`);
    assert.ok(Math.abs(b.toolEval + b.fidelity - b.quality) < 1e-9, tilt);
    assert.ok(Math.abs(b.ttft + b.context32k + b.stability - b.latency) < 1e-9, tilt);
    assert.ok(Math.abs(b.quality + b.decode + b.concurrency + b.latency - b.total) < 1e-9, tilt);
    assert.ok(Math.abs(overallScore(anchor, tilt) - 100) < 1e-9, tilt);
  }
  const bal = indexBreakdown(anchor, "balanced");
  assert.deepEqual(bal.weights, { quality: 40, toolEval: 32, fidelity: 8, decode: 25, concurrency: 20, latency: 15 });

  // Omitting repeat_values gives conservative 70% stability credit (3.15/4.5 -> 98.65 total)
  const noRepeats = makeRun("anchor-norep", anchor.metrics, { quant: "BF16", fidelity_tier: "lossless" });
  assert.ok(Math.abs(overallScore(noRepeats, "balanced") - 98.65) < 1e-9);

  // Thermal slowdown halves stability (4.5 -> 2.25); request errors zero stability
  const throttled = makeRun("anchor-throt", anchor.metrics, {
    quant: "BF16",
    fidelity_tier: "lossless",
    repeat_values: anchor.repeat_values,
    thermal: { thermal_slowdown: true, worst_spread_pct: 1.0 },
  });
  assert.ok(Math.abs(indexBreakdown(throttled, "balanced").stability - 2.25) < 1e-9);

  const errored = makeRun("anchor-err", { ...anchor.metrics, error_count: 2 }, {
    quant: "BF16",
    fidelity_tier: "lossless",
    repeat_values: anchor.repeat_values,
  });
  assert.equal(indexBreakdown(errored, "balanced").stability, 0);
});

test("ranking: TTFT halves effective speed at 1500 ms and rewards snappy local latency", () => {
  const base = { c1_draftable_toks: 100, c1_adversarial_toks: 100, c4_agg_toks: 200, c8_agg_toks: 400, quality_score: 85 };
  const snappy = makeRun("snappy", { ...base, ttft_ms_p50: 39 });
  const mid = makeRun("mid", { ...base, ttft_ms_p50: 320 });
  const slow = makeRun("slow", { ...base, ttft_ms_p50: 1500 });
  assert.ok(Math.abs(effectiveSpeed(slow) - 50) < 1e-9);
  assert.ok(overallScore(snappy, "balanced") > overallScore(mid, "balanced"));
  assert.ok(overallScore(mid, "balanced") > overallScore(slow, "balanced"));
});

test("ranking: Speed, Balanced, and Quality tilts behave predictably and resist toy-model gaming", () => {
  const ds3 = makeRun("ds-3bpw", { c1_draftable_toks: 88.38, c1_adversarial_toks: 72.55, c4_agg_toks: 156.86, c8_agg_toks: 193.2, ttft_ms_p50: 323, quality_score: 87.0 });
  const cf35 = makeRun("cf-35b", { c1_draftable_toks: 69.51, c1_adversarial_toks: 57.33, c4_agg_toks: 123.74, c8_agg_toks: 180.92, ttft_ms_p50: 39, quality_score: 87.0 });
  const dseaq = makeRun("ds-eaq", { c1_draftable_toks: 84.4, c1_adversarial_toks: 69.95, c4_agg_toks: 158.04, c8_agg_toks: 193.32, ttft_ms_p50: 328, quality_score: 82.0 });
  const glm = makeRun("glm-m1e", { c1_draftable_toks: 69.67, c1_adversarial_toks: 45.02, c4_agg_toks: 94.86, c8_agg_toks: 120.32, ttft_ms_p50: 309, quality_score: 91.0 });
  const toy3b = makeRun("toy-3b", { c1_draftable_toks: 350, c1_adversarial_toks: 300, c4_agg_toks: 900, c8_agg_toks: 1400, ttft_ms_p50: 18, quality_score: 30.0 });
  const slow405b = makeRun("slow-405b", { c1_draftable_toks: 4, c1_adversarial_toks: 4, c4_agg_toks: 10, c8_agg_toks: 14, ttft_ms_p50: 1200, quality_score: 95.0 });

  const order = (tilt, list) =>
    [...list].sort((a, b) => overallScore(b, tilt) - overallScore(a, tilt)).map((r) => r.run_id);

  // ds-3bpw leads Speed and Balanced; glm-m1e rises ahead of ds-eaq on Quality tilt.
  assert.equal(order("speed", [ds3, cf35, dseaq, glm])[0], "ds-3bpw");
  assert.equal(order("balanced", [ds3, cf35, dseaq, glm])[0], "ds-3bpw");
  assert.ok(overallScore(glm, "quality") > overallScore(dseaq, "quality"));

  // Anti-gaming: 350 tok/s toy with Tool-Eval 30 loses to every real run on EVERY tilt via <70 Quality Gate.
  for (const tilt of ["speed", "balanced", "quality"]) {
    const bToy = indexBreakdown(toy3b, tilt);
    assert.ok(bToy.gate < 0.2, `expected steep gate on toy-3b (${tilt})`);
    for (const real of [ds3, cf35, dseaq, glm]) {
      assert.ok(overallScore(real, tilt) > bToy.total, `${real.run_id} should beat toy-3b on ${tilt}`);
    }
  }

  // Quality tilt still penalizes ultra-slow 4 tok/s runs below interactive frontier models.
  assert.ok(overallScore(glm, "quality") > overallScore(slow405b, "quality"));
});

test("ranking: missing, zero, legacy partial, and hostile metrics never produce NaN or Infinity", () => {
  assert.equal(overallScore(makeRun("no-q", { c1_draftable_toks: 80, c4_agg_toks: 200, ttft_ms_p50: 50, quality_score: null })), null);
  assert.equal(overallScore(makeRun("zero-q", { c1_draftable_toks: 80, quality_score: 0 })), null);
  assert.equal(overallScore(makeRun("neg-q", { c1_draftable_toks: 80, quality_score: -10 })), null);
  assert.equal(overallScore(makeRun("nan-q", { c1_draftable_toks: 80, quality_score: Number.NaN })), null);
  assert.equal(overallScore(makeRun("no-speed", { c1_draftable_toks: 0, quality_score: 90 })), null);

  // Legacy run without c1_adv, c8, or ttft still computes a finite score cleanly.
  const legacy = makeRun("legacy", { c1_draftable_toks: 100, c4_agg_toks: 200, quality_score: 80 });
  const score = overallScore(legacy, "balanced");
  assert.ok(typeof score === "number" && Number.isFinite(score) && score > 0 && score <= 100);

  // Quality above 100 is clamped to 100.
  const clamped = makeRun(
    "over100",
    {
      c1_draftable_toks: 100,
      c1_adversarial_toks: 80,
      c4_agg_toks: 200,
      c8_agg_toks: 300,
      ttft_ms_p50: 40,
      prefill_32k_toks: 4000,
      replay_32k_ttft_ms: 100,
      quality_score: 150,
      error_count: 0,
    },
    { quant: "BF16", fidelity_tier: "lossless", repeat_values: { c1_draftable_toks: [100, 100, 100] } },
  );
  assert.ok(Math.abs(overallScore(clamped, "balanced") - 100) < 1e-9);
});

test("ranking: fidelity tiers, same-family delta NLL, and 32K prefill/replay score accurately", () => {
  const baseMetrics = {
    c1_draftable_toks: 80,
    c1_adversarial_toks: 60,
    c4_agg_toks: 150,
    c8_agg_toks: 200,
    ttft_ms_p50: 100,
    quality_score: 88,
    error_count: 0,
  };
  const lossless = makeRun("fid-bf16", baseMetrics, { model_repo: "org/Alpha-70B", quant: "BF16", fidelity_tier: "lossless" });
  const calibrated = makeRun("fid-fp8", baseMetrics, { model_repo: "org/Alpha-70B-FP8", quant: "FP8", fidelity_tier: "calibrated" });
  const lossy = makeRun("fid-2b", baseMetrics, { model_repo: "org/Alpha-70B-EXL3", quant: "EAQ-2.16bpw", fidelity_tier: "lossy" });

  // Strict tier ordering at identical throughput and Tool-Eval.
  assert.ok(overallScore(lossless, "balanced") > overallScore(calibrated, "balanced"));
  assert.ok(overallScore(calibrated, "balanced") > overallScore(lossy, "balanced"));
  assert.ok(overallScore(lossless, "quality") - overallScore(lossy, "quality") > overallScore(lossless, "speed") - overallScore(lossy, "speed"));

  // Same-family ΔNLL rewards tight quants and penalizes degraded quants, never cross-model raw NLL.
  const refNll = makeRun("nll-ref", { ...baseMetrics, fidelity_nll: 1.4 }, { model_repo: "org/Alpha-70B", quant: "BF16", fidelity_tier: "lossless" });
  const tightQuant = makeRun("nll-tight", { ...baseMetrics, fidelity_nll: 1.403 }, { model_repo: "org/Alpha-70B-FP8", quant: "FP8", fidelity_tier: "calibrated" });
  const degradedQuant = makeRun("nll-bad", { ...baseMetrics, fidelity_nll: 1.52 }, { model_repo: "org/Alpha-70B-Q4", quant: "Q4_K_M", fidelity_tier: "calibrated" });
  const otherModel = makeRun("nll-other", { ...baseMetrics, fidelity_nll: 0.7 }, { model_repo: "org/Beta-32B", quant: "BF16", fidelity_tier: "lossless" });
  const pool = [refNll, tightQuant, degradedQuant, otherModel];

  const bTight = indexBreakdown(tightQuant, "balanced", pool);
  const bBad = indexBreakdown(degradedQuant, "balanced", pool);
  assert.ok(bTight.deltaNll !== null && Math.abs(bTight.deltaNll - 0.003) < 1e-6);
  assert.ok(bBad.deltaNll !== null && Math.abs(bBad.deltaNll - 0.12) < 1e-6);
  assert.ok(bTight.fidelity > indexBreakdown(calibrated, "balanced", pool).fidelity);
  assert.ok(bBad.fidelity < indexBreakdown(calibrated, "balanced", pool).fidelity);

  // 32K prefill & warm prefix replay beat conservative unmeasured baseline (35%); uncached 32K falls below it.
  const cached32k = makeRun("ctx-fast", { ...baseMetrics, prefill_32k_toks: 3200, replay_32k_ttft_ms: 150 });
  const legacyNo32k = makeRun("ctx-legacy", baseMetrics);
  const uncached32k = makeRun("ctx-slow", { ...baseMetrics, prefill_32k_toks: 600, replay_32k_ttft_ms: 25000 });
  assert.ok(indexBreakdown(cached32k, "balanced").context32k > indexBreakdown(legacyNo32k, "balanced").context32k);
  assert.ok(indexBreakdown(legacyNo32k, "balanced").context32k > indexBreakdown(uncached32k, "balanced").context32k);
  assert.equal(indexBreakdown(legacyNo32k, "balanced").context32kMeasured, false);
  assert.equal(indexBreakdown(cached32k, "balanced").context32kMeasured, true);

  // Lossless BF16 toy model with Tool-Eval 30 is still crushed by the <70 quality gate.
  const toyBf16 = makeRun(
    "toy-bf16",
    { c1_draftable_toks: 350, c1_adversarial_toks: 300, c4_agg_toks: 900, c8_agg_toks: 1400, ttft_ms_p50: 15, prefill_32k_toks: 8000, replay_32k_ttft_ms: 50, quality_score: 30 },
    { quant: "BF16", fidelity_tier: "lossless" },
  );
  for (const tilt of ["speed", "balanced", "quality"]) {
    assert.ok(overallScore(lossy, tilt) > overallScore(toyBf16, tilt), `lossy real run should beat toy-bf16 on ${tilt}`);
  }
});

test("ranking: Pareto frontierIds matches Speed vs Tool-Eval non-dominance and respects cert level", () => {
  const ds3 = makeRun("ds-3bpw", { c1_draftable_toks: 88.38, quality_score: 87.0 });
  const cf35 = makeRun("cf-35b", { c1_draftable_toks: 69.51, quality_score: 87.0 });
  const dseaq = makeRun("ds-eaq", { c1_draftable_toks: 84.4, quality_score: 82.0 });
  const glm = makeRun("glm-m1e", { c1_draftable_toks: 69.67, quality_score: 91.0 });
  const unrankedSuper = makeRun("unranked", { c1_draftable_toks: 999, quality_score: 99.0 }, { cert_level: "submitted" });
  const missingQ = makeRun("missing-q", { c1_draftable_toks: 500, quality_score: null });

  // Unranked Submitted runs cannot knock ranked runs off the frontier.
  const f = frontierIds([ds3, cf35, dseaq, glm, unrankedSuper, missingQ]);
  assert.deepEqual([...f].sort(), ["ds-3bpw", "glm-m1e"]);

  // Exact ties at the frontier are both retained.
  const twin = makeRun("glm-twin", { c1_draftable_toks: 69.67, quality_score: 91.0 });
  assert.deepEqual([...frontierIds([ds3, glm, twin])].sort(), ["ds-3bpw", "glm-m1e", "glm-twin"]);

  // Fewer than 2 comparable runs with both C1 and Tool-Eval produces no frontier badge.
  assert.deepEqual([...frontierIds([ds3, missingQ])], []);
});

test("ranking: overallNoise and rankOverallWithTies assign honest competition ranks", () => {
  const a = makeRun(
    "a",
    { c1_draftable_toks: 100, c1_adversarial_toks: 100, c4_agg_toks: 200, c8_agg_toks: 400, ttft_ms_p50: 100, quality_score: 90 },
    { repeat_values: { c1_draftable_toks: [99, 100, 101] } },
  );
  const b = makeRun(
    "b",
    { c1_draftable_toks: 99, c1_adversarial_toks: 99, c4_agg_toks: 198, c8_agg_toks: 396, ttft_ms_p50: 100, quality_score: 90 },
    { repeat_values: { c1_draftable_toks: [98, 99, 100] } },
  );
  const c = makeRun(
    "c",
    { c1_draftable_toks: 60, c1_adversarial_toks: 60, c4_agg_toks: 120, c8_agg_toks: 240, ttft_ms_p50: 200, quality_score: 80 },
    { repeat_values: { c1_draftable_toks: [59, 60, 61] } },
  );
  assert.equal(tiedOverall(a, b, "balanced"), true);
  assert.equal(tiedOverall(a, c, "balanced"), false);
  assert.deepEqual(rankOverallWithTies([a, b, c], "balanced"), [
    { rank: 1, tied: true },
    { rank: 1, tied: true },
    { rank: 3, tied: false },
  ]);

  const noisy = makeRun("noisy", { c1_draftable_toks: 100, quality_score: 90 }, { repeat_values: { c1_draftable_toks: [90, 100, 110] } });
  assert.ok(overallNoise(noisy, "speed") > overallNoise(noisy, "quality"));
});

test("ranking: URL parsers sanitize tilt and minq strictly", () => {
  assert.equal(parseTilt("speed"), "speed");
  assert.equal(parseTilt("balanced"), "balanced");
  assert.equal(parseTilt("quality"), "quality");
  assert.equal(parseTilt("invalid"), "balanced");
  assert.equal(parseTilt(null), "balanced");

  assert.equal(parseMinQuality("70"), 70);
  assert.equal(parseMinQuality("80"), 80);
  assert.equal(parseMinQuality("85"), 85);
  assert.equal(parseMinQuality("99"), 0);
  assert.equal(parseMinQuality("NaN"), 0);
  assert.equal(parseMinQuality(undefined), 0);
});

test("engines: tensorfold is accepted by checkRow and commandValuesOk", () => {
  const r = good();
  r.software.engine = "tensorfold";
  assert.equal(checkRow(r), true);
  assert.equal(commandValuesOk({ modelRepo: "org/model-8B", revision: "a".repeat(40), engine: "tensorfold", quant: "FP8" }), true);
});

test("copy values preserve apostrophes and reject incompatible shell syntax", async () => {
  const { portableCommandValue } = await import("../lib/rowcheck.ts");
  assert.equal(portableCommandValue("builder's stock air"), '"builder\'s stock air"');
  assert.equal(portableCommandValue("http://[::1]:8000"), "'http://[::1]:8000'");
  assert.equal(portableCommandValue("$HOME"), null);
  assert.equal(portableCommandValue("stock air\n"), null);
});

test("the Vercel fallback only dispatches overdue production checks", async (t) => {
  const fresh = new Date().toISOString();
  const stale = new Date(Date.now() - 31 * 60_000).toISOString();
  const scheduled = { event: "schedule", status: "completed", conclusion: "success", created_at: fresh };
  const request = new Request("https://example.org/api/cron/submissions", {
    headers: { authorization: "Bearer test-cron" },
  });
  const original = process.env;
  process.env = { ...original, CRON_SECRET: "test-cron", RECEIPTBENCH_ACTIONS_TOKEN: "test-dispatch" };
  t.after(() => { process.env = original; });
  let runs = [scheduled];
  let historyStatus = 200;
  let dispatchStatus = 204;
  let dispatches = 0;
  const github = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method !== "POST") {
      assert.match(url, /submissions\.yml\/runs\?branch=main&/);
      return Response.json({ workflow_runs: runs }, { status: historyStatus });
    }
    assert.equal(url, "https://api.github.com/repos/receiptbench/receiptbench/actions/workflows/submissions.yml/dispatches");
    assert.deepEqual(JSON.parse(options.body), { ref: "main", inputs: { dry_run: false } });
    dispatches++;
    return new Response(null, { status: dispatchStatus });
  });
  assert.equal((await checkSubmissions(new Request(request.url))).status, 401);
  assert.equal(github.mock.callCount(), 0);
  assert.deepEqual(await (await checkSubmissions(request)).json(), { dispatched: false });
  runs = [{ ...scheduled, status: "in_progress" }];
  assert.deepEqual(await (await checkSubmissions(request)).json(), { dispatched: false });
  historyStatus = 403;
  assert.equal((await checkSubmissions(request)).status, 502);
  assert.equal(dispatches, 0);
  historyStatus = 200;
  runs = [{ ...scheduled, event: "workflow_dispatch" }, { ...scheduled, created_at: stale }];
  assert.deepEqual(await (await checkSubmissions(request)).json(), { dispatched: true });
  assert.equal(dispatches, 1);
  runs = [{ ...scheduled, conclusion: "failure" }];
  dispatchStatus = 403;
  assert.equal((await checkSubmissions(request)).status, 502);
});

test("ranking: recalibrated Quality tilt puts Q=91 above faster Q=84 35B model", () => {
  const glm = makeRun("glm-91", { c1_draftable_toks: 69.7, c1_adversarial_toks: 45.0, c4_agg_toks: 94.9, c8_agg_toks: 120.3, ttft_ms_p50: 309, quality_score: 91.0 });
  const cf35 = makeRun("cf35-84", { c1_draftable_toks: 156.6, c1_adversarial_toks: 123.3, c4_agg_toks: 346.0, c8_agg_toks: 493.2, ttft_ms_p50: 44, quality_score: 84.0 });
  assert.ok(overallScore(cf35, "speed") > overallScore(glm, "speed"));
  assert.ok(overallScore(cf35, "balanced") > overallScore(glm, "balanced"));
  assert.ok(overallScore(glm, "quality") > overallScore(cf35, "quality"));
});

test("fidelity: tier inference, family grouping, and delta NLL anchor cleanly", () => {
  assert.equal(inferFidelityTier("BF16"), "lossless");
  assert.equal(inferFidelityTier("BF16", ["--kv-cache-dtype", "fp8"]), "calibrated");
  assert.equal(inferFidelityTier("FP8"), "calibrated");
  assert.equal(inferFidelityTier("NVFP4-FP8Spine-RoCE"), "calibrated");
  assert.equal(inferFidelityTier("EXL3-4bpw-M1e"), "calibrated");
  assert.equal(inferFidelityTier("EXL3-3.0bpw"), "lossy");
  assert.equal(inferFidelityTier("EAQ-2.16bpw"), "lossy");
  assert.equal(inferFidelityTier("IQ3_XXS"), "lossy");

  assert.equal(modelFamilyKey("Blackfrost-AI/Cyber-Frost-35B-NVFP4"), "cyber-frost-35b");
  assert.equal(modelFamilyKey("Blackfrost-AI/Cyber-Frost-35B-FP8"), "cyber-frost-35b");
  assert.equal(modelFamilyKey("Mia-AiLab/GLM-5.3-Flash-EXL3-4bpw-TensorFold"), "glm-5.3-flash");
  assert.equal(modelFamilyKey("Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw"), "deepseek-v4.1-flash");
  assert.equal(modelFamilyKey("Mia-AiLab/DeepSeek-V4.1-Flash-1017-EXL3-EAQ-v1.1-2.9-bpw"), "deepseek-v4.1-flash");
  assert.equal(modelFamilyTitle("Mia-AiLab/DeepSeek-V4.1-Flash-1017-EXL3-EAQ-v1.1-2.9-bpw"), "DeepSeek-V4.1-Flash");
  assert.equal(modelFamilyTitle("Blackfrost-AI/Cyber-Frost-35B-NVFP4"), "Cyber-Frost-35B");
  assert.deepEqual(modelBaseFamily("Blackfrost-AI/Cyber-Frost-35B-FP8"), {
    baseModel: "Qwen/Qwen4-35B-A3B",
    label: "Qwen4-35B-A3B fine-tune",
  });
  assert.deepEqual(modelBaseFamily("Blackfrost-AI/Cyber-Frost-35B-NVFP4"), {
    baseModel: "Qwen/Qwen4-35B-A3B",
    label: "Qwen4-35B-A3B fine-tune",
  });
  assert.equal(modelBaseFamily("Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw"), null);

  const deduped = dedupBestPerModel([
    { id: "cf-2x", model_repo: "Blackfrost-AI/Cyber-Frost-35B-NVFP4" },
    { id: "ds-p17", model_repo: "Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw" },
    { id: "cf-1x", model_repo: "Blackfrost-AI/Cyber-Frost-35B-FP8" },
    { id: "glm", model_repo: "Mia-AiLab/GLM-5.3-Flash-EXL3-4bpw-TensorFold" },
    { id: "ds-eaq", model_repo: "Mia-AiLab/DeepSeek-V4.1-Flash-1017-EXL3-EAQ-v1.1-2.9-bpw" },
  ]);
  assert.deepEqual(deduped.map((x) => x.id), ["cf-2x", "ds-p17", "glm"]);

  const refRun = makeRun("cf-bf16", { fidelity_nll: 1.40 }, {});
  refRun.model_repo = "Blackfrost-AI/Cyber-Frost-35B";
  refRun.quant = "BF16";
  refRun.fidelity_tier = "lossless";

  const nvfp4Run = makeRun("cf-nvfp4", { fidelity_nll: 1.412 }, {});
  nvfp4Run.model_repo = "Blackfrost-AI/Cyber-Frost-35B-NVFP4";
  nvfp4Run.quant = "NVFP4-FP8Spine-RoCE";
  nvfp4Run.fidelity_tier = "calibrated";

  assert.deepEqual(resolveFidelity(refRun), { tier: "lossless", inferred: false });
  const dRef = computeDeltaNll(refRun, [refRun, nvfp4Run]);
  const dNv = computeDeltaNll(nvfp4Run, [refRun, nvfp4Run]);
  assert.equal(dRef.isRef, true);
  assert.equal(dNv.isRef, false);
  assert.ok(Math.abs(dNv.delta - 0.012) < 1e-6);
});

test("v0.3 & #39: checkRow accepts valid fidelity, 32K replay, env, and thermal fields and rejects hostile inputs", () => {
  const r = good();
  r.fidelity_tier = "calibrated";
  r.hardware.ambient_c = 22.0;
  r.hardware.wall_watts = 180.5;
  r.hardware.wall_watts_idle = 35.0;
  r.hardware.start_state = "cold";
  r.metrics.fidelity_nll = 1.45;
  r.metrics.prefill_32k_toks = 5320.0;
  r.metrics.cold_32k_ttft_ms = 6150.0;
  r.metrics.replay_32k_ttft_ms = 92.0;
  r.metrics.replay_32k_speedup_x = 66.8;
  r.thermal = {
    has_gpu_telemetry: true,
    scope: "sampled_gpu",
    before_temp_c: 50,
    peak_temp_c: 73,
    before_power_w: 48.8,
    peak_power_w: 64.8,
    c1_draft_drift_pct: -5.63,
    worst_spread_pct: 5.93,
    thermal_slowdown: false,
    clock_events: [],
    series: [
      {
        workload: "draftable",
        concurrency: 1,
        repeats: 3,
        drift_pct: -5.63,
        spread_pct: 3.35,
        temp_c_by_repeat: [62, 70, 72],
        temp_c_max: 72,
        power_w_mean_max: 59.0,
        power_w_peak: 61.2,
        sm_clock_min_mhz: 2437,
        gpu_samples_by_repeat: [10, 10, 10],
        clock_events: [],
        thermal_slowdown: false,
      },
    ],
  };
  assert.equal(checkRow(r), true);

  const badFid = good();
  badFid.fidelity_tier = "super-lossless";
  assert.equal(checkRow(badFid), false);

  const badState = good();
  badState.hardware.start_state = "boiling";
  assert.equal(checkRow(badState), false);

  const badThermal = good();
  badThermal.thermal = { has_gpu_telemetry: true, scope: "evil_scope" };
  assert.equal(checkRow(badThermal), false);
});

function timedRun(n, seconds = 10) {
  const r = good();
  r.pr = n;
  r.run_id = "test-" + n;
  r.cert_level = "valid";
  r.harnesses = Object.fromEntries(HARNESSES.map(h => [h.name, { head: h.commit }]));
  r.metrics.tool_eval_hard_score = { no_think: 99 };
  const points = Array(109).fill(2);
  const centiseconds = Array(109).fill(Math.round(seconds * 100));
  // One partial, one failed and one excluded task, including both sides of TC-69/70.
  points.splice(67, 3, 1, 0, -1);
  centiseconds[69] = 0;
  const raw = { version: 1, no_think: { points, centiseconds, warnings: [69], raw_log: "untrusted" } };
  r.evidence = readEvidence(r, raw);
  return r;
}

function indexRun(n, seconds = 2, variation = 0) {
  const r = timedRun(n, seconds);
  const repeat = (v) => [v, v, v];
  Object.assign(r.metrics, {
    quality_score: 100, tool_eval_hard_score: { no_think: 100, think: 100 },
    c1_draftable_toks: 100, c1_adversarial_toks: 80, c4_agg_toks: 200, c8_agg_toks: 300, ttft_ms_p50: 300,
  });
  const grid = Object.fromEntries(loadKeys.map(key => {
    const speed = key.endsWith("_8") ? 300 : key.endsWith("_4") ? 200 : key === "draftable_1" ? 100 : 80;
    return [key, { speed: repeat(speed), wait: repeat(300) }];
  }));
  grid.adversarial_8.speed = [300 - variation, 300, 300 + variation];
  r.repeat_values = {
    c1_draftable_toks: repeat(100), c1_adversarial_toks: repeat(80), ttft_ms_p50: repeat(300),
    c4_agg_toks: repeat(200), c8_agg_toks: [300 - variation / 2, 300, 300 + variation / 2],
  };
  const perfectTasks = { points: Array(109).fill(2), centiseconds: Array(109).fill(seconds * 100), warnings: [] };
  r.evidence = readEvidence(r, {
    version: 1, grid,
    no_think: structuredClone(perfectTasks),
    think: structuredClone(perfectTasks),
  });
  return r;
}

test("legacy prefill sort and minimum grade keep their units and do not require task evidence", () => {
  const a = makeRun("fast", { prefill_32k_toks: 4400, cold_32k_ttft_ms: 1200, quality_score: 88 });
  const b = makeRun("slow", { prefill_32k_toks: 1200, cold_32k_ttft_ms: 800, quality_score: 91 });
  const runs = [a, b];
  const s = parseView(new URLSearchParams("sort=prefill_32k&minq=85&dir=desc"), runs);
  assert.equal(s.base, "grade");
  assert.equal(s.m, "prefill");
  assert.equal(display(value(a, s, runs), s), "4400 tok/s");
  assert.equal(board(runs, s).pick, a);
  assert.equal(board(runs, { ...s, floor: 90 }).pick, b);
  assert.equal(board(runs, { ...s, m: "cold" }).pick, b);
  assert.deepEqual(parseView(new URLSearchParams(query(s)), runs), s);
  assert.equal(parseView(new URLSearchParams("minq=85&floor=90"), runs).base, "points");
});

test("fresh visits rank by ReceiptIndex v0.8 while a timed link uses its own winner", () => {
  const fast = indexRun(1, 10), accurate = indexRun(2, 11);
  fast.evidence.no_think.points.fill(0, 99);
  fast.metrics.tool_eval_hard_score.no_think = 91;
  const runs = [fast, accurate];
  const home = parseView(new URLSearchParams(), runs);
  assert.equal(home.m, "index");
  assert.equal(profile(home), "custom");
  assert.equal(label(home), "ReceiptIndex v0.8 · Provisional");
  assert.equal(methodHref(home), "/standard#ranking");
  assert.equal(home.group, false);
  assert.equal(home.full, false);
  assert.equal(home.table, true);
  assert.equal(board(runs, home).pick, accurate);
  assert.equal(board(runs, home).score(accurate), provisionalIndex(accurate).total);
  assert.equal(parseView(new URLSearchParams("model=Qwen"), runs).m, "index");
  assert.deepEqual(parseView(new URLSearchParams(query(home)), runs), home);
  const timed = parseView(new URLSearchParams("m=timed"), runs);
  assert.equal(board(runs, timed).pick, fast);
  assert.deepEqual(parseView(new URLSearchParams(query(timed)), runs), timed);
});

test("summary and all metrics retain the same ranking, receipt, filters and pins", () => {
  const runs = [indexRun(1, 5), indexRun(2, 20), indexRun(3, 10)];
  const home = parseView(new URLSearchParams(), runs);
  assert.deepEqual(board(runs, home).rows.map(board(runs, home).rank), [1, 2, 3]);
  const summary = { ...home, sel: "test-1", pins: "test-1,test-3", sort: "first", reverse: true, limit: 5.25, indexVersion: "0.4" };
  const full = parseView(new URLSearchParams(query({ ...summary, full: true })), runs);
  assert.deepEqual(full, { ...summary, full: true });
  assert.deepEqual(board(runs, full).rows, board(runs, summary).rows);
  assert.deepEqual(parseView(new URLSearchParams(query({ ...full, full: false })), runs), summary);
});

test("filter previews count actual matching runs across workloads and keep other model choices", () => {
  const rows = [indexRun(1), indexRun(2), indexRun(3)];
  rows[0].model_repo = "test/DeepSeek-V4";
  rows[1].model_repo = "test/GLM-5";
  rows[2].model_repo = "test/DeepSeek-V3";
  rows[2].evidence = undefined;
  const s = { ...defaults, model: "DeepSeek" };
  assert.equal(filterCounts(rows, s).matches, 2);
  assert.equal(filterCounts(rows, s).options.find(o => o.model === "GLM").count, 1);
  for (const patch of [{}, { clean: true }, { floor: 90 }, { mode: "think", complete: true },
    { m: "c4", wait: 100 }, { q: "GLM", model: "" }, { ids: rows[0].run_id }, { model: "Unknown" }]) {
    const draft = { ...s, ...patch };
    assert.equal(filterCounts(rows, draft).matches, board(rows, draft).pool.length);
  }
  assert.equal(filterCounts(rows, { ...s, clean: true }).matches, 1);
});

test("clearing filters preserves hardware, formula, grouping and picks, even after zero matches", () => {
  const view = { ...defaults, hw: "spark-2x", full: true, group: true, pins: "test-1", indexVersion: "0.4",
    ctx: 777, quant: "FP8", clean: true, q: "test", floor: 82, sel: "test-2", model: "GLM", ids: "test-1" };
  const clear = filterPatch(view, { ...view, ...resetFilters });
  const { next, undo } = boardChange(view, clear);
  assert.deepEqual(chips(next), []);
  for (const k of ["hw", "full", "group", "pins", "indexVersion"]) assert.equal(next[k], view[k]);
  assert.equal(next.sel, "");
  assert.deepEqual({ ...next, ...undo }, view);
  assert.equal(boardChange(view, filterPatch(view, view)).undo, null);
  assert.equal(boardChange(view, { full: false, sort: "correct" }).undo, null);
});

test("undo restores a hard-only workload after returning to the all-task leaderboard", () => {
  const timed = { ...defaults, m: "timed", set: "hard", limit: 0 };
  const { next, undo } = boardChange(timed, { m: "index" });
  assert.equal(next.set, "all");
  assert.deepEqual(boardChange(next, undo).next, timed);
  const shared = { ...defaults, m: "c4", wait: 25 };
  const switched = boardChange(shared, { m: "index" });
  assert.equal(switched.next.wait, 0);
  assert.equal(boardChange(switched.next, { m: "c1" }).next.wait, 0);
  assert.deepEqual(boardChange(switched.next, switched.undo).next, shared);
});

test("no-op submissions retain Undo while subsequent compatible sort and selection choices win", () => {
  const solo = { ...defaults, m: "c1", sort: "name", reverse: true, sel: "test-1" };
  const board = boardChange(solo, { m: "index", sort: "rank", reverse: false, sel: "" });
  const same = boardChange(board.next, filterPatch(board.next, board.next), board.undo);
  assert.deepEqual(same.undo, board.undo);
  const chosen = boardChange(same.next, { sel: "test-2", sort: "warnings" }, same.undo);
  assert.deepEqual(boardChange(chosen.next, chosen.undo).next, { ...solo, sel: "test-2", sort: "warnings", reverse: false });
  const indexOnly = boardChange(board.next, { sort: "correct" }, board.undo);
  assert.deepEqual(boardChange(indexOnly.next, indexOnly.undo).next, solo);
  const start = { ...defaults, m: "c1" };
  const home = boardChange(start, { m: "index" });
  const once = boardChange(home.next, { sort: "correct" }, home.undo);
  const twice = boardChange(once.next, { reverse: true }, once.undo);
  assert.deepEqual(boardChange(twice.next, twice.undo).next, start);
  const fallback = boardChange(twice.next, { m: "c1" });
  assert.deepEqual(fallback.next, start);
  assert.deepEqual(boardChange(fallback.next, fallback.undo).next, twice.next);
});

test("explicit workload links take priority over legacy timing shortcuts", () => {
  const read = (q) => parseView(new URLSearchParams(q), []);
  const implied = read("set=hard&order=solo");
  assert.equal(implied.m, "timed");
  assert.deepEqual(read(query(implied)), implied);
  for (const limit of [0, 10, 30, 5.25]) {
    const s = read("hw=spark-2x&limit=" + limit);
    assert.equal(s.m, "timed");
    assert.equal(s.limit, limit);
  }
  for (const m of ["index", "balanced", "speed", "quality", "timed", "adv", "c8", "passes", "cold"]) {
    assert.equal(read("m=" + m + "&limit=10&set=hard&curve=1").m, m);
  }
  assert.equal(read("sort=overall&tilt=speed&limit=10").m, "speed");
  assert.equal(read("sort=quality").m, "points");
  assert.equal(read("set=hard").m, "timed");
  assert.equal(read("curve=1").m, "timed");
  assert.equal(read("limit=-5").m, "index");
});

test("v0.8 is the default 100-point scale while v0.7 through v0.4 remain frozen and independent of filters and long-prompt timings", () => {
  assert.equal(CURRENT_INDEX, "0.8");
  assert.equal(INDEX_MAX, 100);
  assert.deepEqual(INDEX_VERSIONS, ["0.8", "0.7", "0.6", "0.5", "0.4"]);
  assert.deepEqual(indexParts(CURRENT_INDEX), INDEX_PARTS);
  assert.deepEqual(INDEX_PARTS.map(p => p.key), ["quality", "smoothness", "speed", "context"]);
  assert.deepEqual(INDEX_PARTS.map(p => p.max), [70, 12, 10, 8]);
  assert.equal(indexPending("0.8"), V08_PENDING_BUNDLE2 + V08_PENDING_LONG_CONTEXT);
  for (const version of ["0.7", "0.6", "0.5", "0.4"]) {
    const r = indexRun(1);
    const b = provisionalIndex(r, version);
    const parts = indexParts(version);
    const expected = version === "0.7" ? [90, 10] : version === "0.6" ? [80, 10] : [50, 15, 10, 10, 5];
    const max = version === "0.7" ? 100 : 90;
    assert.deepEqual([b.version, indexMax(version), indexPending(version), b.total], [version, max, 100 - max, max]);
    assert.deepEqual(parts.map(p => p.max), expected);
    assert.deepEqual(parts.map(p => b[p.key]), expected);
    assert.deepEqual(scoredParts(b), parts.map(p => ({ ...p, value: p.max })));
    const view = { ...defaults, indexVersion: version };
    assert.equal(display(b.total, view), max + ".00 / " + max);
    Object.assign(r.metrics, { cold_32k_ttft_ms: 45, replay_32k_ttft_ms: 5, prefill_32k_toks: 50000 });
    r.evidence.prompt_tokens = 32768;
    assert.deepEqual(provisionalIndex(r, version), b);
    assert.equal(value(r, { ...view, mode: "think", set: "hard", limit: 1 }, []), max);
  }
  const r = indexRun(1);
  for (const m of ["balanced", "speed", "quality"]) {
    const legacy = parseView(new URLSearchParams("m=" + m), [r]);
    assert.equal(value(r, legacy, [r]), overallScore(r, m, [r]));
    assert.equal(methodHref(legacy), "/standard#ranking-v03");
    assert.match(display(value(r, legacy, [r]), legacy), /\/ 100$/);
  }
});

test("v0.7 and v0.6 score only thinking-off full passes and smoothly reward completion after two seconds", () => {
  for (const [seconds, credit] of [[0.01, 1], [2, 1], [2.01, 15/15.01], [10, 15/23], [17, 0.5], [47, 0.25]]) {
    assert.ok(Math.abs(timingCredit(seconds) - credit) < 1e-12);
    const r = indexRun(1);
    r.evidence.no_think.centiseconds.fill(Math.round(seconds * 100));
    const speedCreditSum = r.evidence.no_think.centiseconds.reduce((sum, cs) => sum + timingCredit(cs / 100), 0);
    for (const [version, accuracy] of [["0.7", 90], ["0.6", 80]]) {
      const result = provisionalIndex(r, version);
      assert.equal(result.tools, accuracy);
      assert.ok(Math.abs(result.timing - 10 * credit) < 1e-12);
      assert.equal(result.total, version === "0.7" ? (90 * 109 + 10 * speedCreditSum) / 109 : result.tools + result.timing);
    }
  }
  const r = indexRun(2, 17);
  r.evidence.think = structuredClone(r.evidence.no_think);
  r.metrics.tool_eval_hard_score.think = 100;
  r.evidence.no_think.points.fill(0);
  r.metrics.tool_eval_hard_score.no_think = 0;
  for (const indexVersion of ["0.7", "0.6"]) {
    assert.equal(provisionalIndex(r, indexVersion).total, 0);
    assert.equal(value(r, { ...defaults, indexVersion, mode: "think", set: "hard", limit: 30 }, [r]), 0);
  }
});

test("v0.7 and v0.6 give equal credit across core and hard tasks and preserve exact ties under permutation", () => {
  const a = indexRun(1, 17), b = indexRun(2, 17), late = indexRun(3, 47);
  const tasks = a.evidence.no_think;
  tasks.points.splice(5, 3, 1, 0, -1);
  tasks.centiseconds.splice(5, 3, 1, 1, 0);
  tasks.centiseconds[0] = 1000;
  tasks.centiseconds[108] = 1500;
  a.metrics.tool_eval_hard_score.no_think = b.metrics.tool_eval_hard_score.no_think = 99;
  b.evidence.no_think.points = tasks.points.toReversed();
  b.evidence.no_think.centiseconds = tasks.centiseconds.toReversed();
  const preview = scoringPreviewV07([late, b, a]);
  assert.equal(preview.changes, 3);
  assert.deepEqual(preview.sections[0].rows.map(row => [row.run.pr, row.previous, row.rank]), [
    [3, 3, 1], [1, 1, 2], [2, 1, 2],
  ]);
  for (const [indexVersion, accuracy] of [["0.7", 90], ["0.6", 80]]) {
    const x = provisionalIndex(a, indexVersion), y = provisionalIndex(b, indexVersion);
    assert.deepEqual([x.corePasses, x.hardPasses, y.corePasses, y.hardPasses], [66, 40, 69, 37]);
    assert.equal(x.tools, accuracy * 106 / 109);
    assert.ok(Math.abs(x.timing - 10 * (104 * 0.5 + 15/23 + 15/28) / 109) < 1e-12);
    assert.equal(x.total, y.total);
    const result = board([late, b, a], { ...defaults, indexVersion });
    // The slower perfect run edges ahead only under the higher accuracy weight.
    assert.deepEqual(result.rows.map(r => r.pr), indexVersion === "0.7" ? [3, 1, 2] : [1, 2, 3]);
    assert.deepEqual(result.rows.map(result.rank), indexVersion === "0.7" ? [1, 2, 2] : [1, 1, 3]);
  }
  assert.ok(provisionalIndex(a, "0.5").tools > provisionalIndex(b, "0.5").tools);
});

test("full speed credit gives exactly zero change from normalized v0.6 to v0.7", () => {
  const runs = [98, 99].map(correct => {
    const run = indexRun(correct, 2);
    run.evidence.no_think.points.fill(0, correct);
    run.metrics.tool_eval_hard_score.no_think = Math.round(100 * correct / 109);
    return run;
  });
  const { rows } = scoringPreviewV07(runs).sections[0];
  assert.deepEqual(rows.map(r => [r.correct, r.delta]), [[99, 0], [98, 0]]);
});

test("scoring comparison respects listing status and hardware rank boundaries and never mutates inputs", () => {
  const solo = { ...indexRun(1), hardware: { hardware_class: "spark-1x" } };
  const runs = [indexRun(3, 17), solo, indexRun(2, 13), timedRun(4),
    { ...indexRun(5), hidden: true }, { ...indexRun(6), example: true },
    { ...indexRun(7), cert_level: "submitted" }];
  const original = structuredClone(runs);
  const all = scoringPreviewV07(runs);
  assert.deepEqual([all.count, all.omitted, all.changes], [3, 1, 0]);
  assert.deepEqual(all.sections[0].rows.map(r => r.run.pr), [1, 2, 3]);
  const grouped = scoringPreviewV07(runs, true);
  assert.deepEqual(grouped.sections.map(g => g.rows.map(r => r.rank)), [[1, 2], [null]]);
  assert.equal(grouped.sections[1].rows[0].previous, null);
  assert.deepEqual(runs, original);
});

test("v0.7 and v0.6 still validate throughput evidence but raw speed, first token and spread earn no points", () => {
  const slow = indexRun(1, 10, 19.5), fast = indexRun(2, 10);
  for (const key of loadKeys) {
    const group = slow.evidence.grid[key];
    group.speed = group.speed.map(n => n / 2);
    group.wait.fill(3000);
  }
  for (const key of Object.keys(slow.repeat_values)) {
    slow.metrics[key] = key === "ttft_ms_p50" ? 3000 : slow.metrics[key] / 2;
    slow.repeat_values[key] = slow.repeat_values[key].map(n => key === "ttft_ms_p50" ? 3000 : n / 2);
  }
  for (const version of ["0.7", "0.6"]) {
    const a = provisionalIndex(slow, version), b = provisionalIndex(fast, version);
    assert.ok(a.spreadPct > b.spreadPct);
    assert.equal(a.total, b.total);
  }
  assert.ok(provisionalIndex(slow, "0.5").total < provisionalIndex(fast, "0.5").total);
  delete slow.evidence.grid;
  for (const version of ["0.7", "0.6"]) assert.equal(provisionalIndex(slow, version), null);
});

test("v0.5 gives timing credit only for full passes and keeps hard, partial and ungraded denominators fixed", () => {
  const r = indexRun(1, 17);
  assert.equal(provisionalIndex(r, "0.5").timing, 7.5);
  r.evidence.no_think.points.splice(67, 3, 1, 0, -1);
  r.evidence.no_think.centiseconds[69] = 0;
  r.metrics.tool_eval_hard_score.no_think = 99;
  const b = provisionalIndex(r, "0.5");
  const fraction = (40 * 67 / 69 + 35 * 39 / 40) / 75;
  assert.deepEqual([b.corePasses, b.hardPasses], [67, 39]);
  assert.equal(b.tools, 50 * fraction);
  assert.equal(b.timing, 7.5 * fraction);
  r.evidence.no_think.centiseconds[67] = 1;
  assert.deepEqual(provisionalIndex(r, "0.5"), b);
  r.evidence.no_think.centiseconds[70] = 1701;
  assert.ok(provisionalIndex(r, "0.5").timing < b.timing);
  assert.equal(provisionalIndex(r, "0.5").tools, b.tools);
});

test("v0.4 uses the worst of all six speed grids, bounded wait and logarithmic throughput", () => {
  for (const version of ["0.4", "0.5"]) {
    assert.equal(provisionalIndex(indexRun(1, 2, 9), version).stability, 5);
    assert.ok(Math.abs(provisionalIndex(indexRun(2, 2, 19.5), version).stability - 2.5) < 1e-9);
    assert.equal(provisionalIndex(indexRun(3, 2, 33), version).stability, 0);
  }
  const r = indexRun(4);
  Object.assign(r.metrics, { ttft_ms_p50: 3000, c1_draftable_toks: 10, c4_agg_toks: 100, c8_agg_toks: 999 });
  for (const key of Object.keys(r.repeat_values)) r.repeat_values[key].fill(r.metrics[key]);
  const grid = r.evidence.grid;
  grid.draftable_1.wait.fill(3000);
  grid.draftable_1.speed.fill(10);
  for (const set of ["draftable", "adversarial"]) {
    grid[set + "_4"].speed.fill(100);
    grid[set + "_8"].speed.fill(999);
  }
  const b = provisionalIndex(r, "0.4");
  assert.ok(Math.abs(b.solo - (2.5 + 2.5 * Math.log1p(10) / Math.log1p(100))) < 1e-12);
  assert.ok(Math.abs(b.shared - 5 * (1 + Math.log1p(100) / Math.log1p(200))) < 1e-12);
});

test("v0.5 changes only four capped throughput terms and retains previous scores", () => {
  for (const target of [80,100,200,300]) {
    for (const fraction of [0,0.01,0.25,0.5,0.9,1,1.5,2]) {
      assert.equal(speedCredit(target*fraction, target, "0.5"), Math.sqrt(Math.min(1,fraction)));
      assert.equal(speedCredit(target*fraction, target, "0.4"), Math.min(1, Math.log1p(target*fraction)/Math.log1p(target)));
    }
  }
  const r = indexRun(41, 9);
  for (const key of ["c1_draftable_toks","c1_adversarial_toks","c4_agg_toks","c8_agg_toks"]) {
    r.metrics[key] /= 2;
    r.repeat_values[key].fill(r.metrics[key]);
  }
  for (const key of loadKeys) r.evidence.grid[key].speed = r.evidence.grid[key].speed.map(x=>x/2);
  const current = provisionalIndex(r, "0.5"), previous = provisionalIndex(r, "0.4");
  assert.ok(Math.abs(current.solo - (5+5*Math.SQRT1_2)) < 1e-12);
  assert.ok(Math.abs(current.shared - 10*Math.SQRT1_2) < 1e-12);
  for (const key of ["tools","timing","stability","hardPasses","corePasses","spreadPct"])
    assert.equal(current[key],previous[key]);
  assert.ok(previous.total > current.total);
  for (const version of INDEX_VERSIONS) {
    const view = {...defaults, indexVersion:version};
    const score = provisionalIndex(r,version).total;
    assert.equal(board([r],view).score(r), score);
    assert.equal(highlights([peer(r)],view)(r).metrics.rank,score);
    assert.equal(value(r,view,[r]),score);
    assert.equal(parseView(new URLSearchParams(query(view)),[r]).indexVersion,version);
  }
});

test("v0.7 can favor one extra pass when rescaling v0.6 would preserve the faster run's lead", () => {
  const fast = indexRun(1, 2), accurate = indexRun(2);
  fast.evidence.no_think.points.fill(0, 99);
  fast.metrics.tool_eval_hard_score.no_think = 91;
  accurate.evidence.no_think.points.fill(0, 100);
  accurate.evidence.no_think.centiseconds.fill(357);
  accurate.metrics.tool_eval_hard_score.no_think = 92;
  const runs = [fast, accurate];
  const old = board(runs, { ...defaults, indexVersion: "0.6" });
  const next = board(runs, { ...defaults, indexVersion: "0.7" });
  assert.deepEqual(runs.map(old.rank), [1, 2]);
  assert.deepEqual(runs.map(r => (old.score(r) * 100 / 90).toFixed(2)), ["90.83", "90.78"]);
  assert.deepEqual(runs.map(next.rank), [2, 1]);
  assert.deepEqual(runs.map(r => next.score(r).toFixed(2)), ["90.83", "90.87"]);
  for (const r of runs) {
    const before = provisionalIndex(r, "0.6"), after = provisionalIndex(r, "0.7");
    assert.equal(before.timing, after.timing);
    assert.ok(Math.abs(after.total - before.total - 10 * (after.corePasses + after.hardPasses) / 109) < 1e-12);
  }
});

test("v0.7 keeps an exact tie when extra accuracy offsets slower correct answers", () => {
  const fast = indexRun(1, 2), accurate = indexRun(2, 2);
  fast.evidence.no_think.points.fill(0, 100);
  fast.metrics.tool_eval_hard_score.no_think = 92;
  accurate.evidence.no_think.points.fill(0, 101);
  accurate.evidence.no_think.centiseconds.fill(1700, 81, 101);
  accurate.metrics.tool_eval_hard_score.no_think = 93;
  const runs = [fast, accurate];
  const result = board(runs, { ...defaults, indexVersion: "0.7" });
  assert.deepEqual(runs.map(result.score), [10000 / 109, 10000 / 109]);
  assert.deepEqual(runs.map(result.rank), [1, 1]);
  assert.deepEqual(scoringPreviewV07(runs).sections[0].rows.map(row => [row.previous, row.rank]), [[1, 1], [2, 1]]);
});

test("v0.7 and v0.6 break display ties using the unrounded score", () => {
  const slower = indexRun(1), quicker = indexRun(2);
  slower.evidence.no_think.centiseconds[0] = 201;
  for (const indexVersion of ["0.7", "0.6"]) {
    const view = { ...defaults, indexVersion };
    const b = board([slower, quicker], view);
    assert.equal(display(b.score(slower), view), display(b.score(quicker), view));
    assert.deepEqual([b.rank(slower), b.rank(quicker)], [2, 1]);
  }
});

test("archived dual Spark receipts keep v0.4 through v0.6 scores and get independently calculated v0.7 scores", () => {
  const archive = Object.values(JSON.parse(readFileSync(new URL("../lib/archive-evidence.json", import.meta.url), "utf8")));
  // Reconstruct the matching medians from the checked-in repeat grid. No network or live dataset needed.
  function archived(pr, id, grade) {
    const r = indexRun(pr);
    r.run_id = id;
    r.hardware = { hardware_class: "spark-2x" };
    r.evidence = archive.find(row => row.id === id).data;
    r.metrics.tool_eval_hard_score.no_think = grade;
    const g = r.evidence.grid;
    const aggregate = n => g["draftable_" + n].speed.map((v, i) => (v + g["adversarial_" + n].speed[i]) / 2);
    r.repeat_values = {
      c1_draftable_toks: g.draftable_1.speed, c1_adversarial_toks: g.adversarial_1.speed,
      c4_agg_toks: aggregate(4), c8_agg_toks: aggregate(8), ttft_ms_p50: g.draftable_1.wait,
    };
    for (const [key, repeats] of Object.entries(r.repeat_values)) r.metrics[key] = median(repeats);
    return r;
  }
  const glm = archived(11, "9c1dc13a-1b2a-4392-b653-34fd852b9cdf", 91);
  const qwen = archived(12, "d0b3a6dd-930b-434e-a093-4de28cc5c802", 84);
  const runs = [glm, qwen];
  const preview = scoringPreviewV07(runs);
  assert.equal(preview.changes, 0);
  assert.deepEqual(preview.sections[0].rows.map(r => [
    r.normalized.toFixed(2), r.proposed.total.toFixed(2), r.delta.toFixed(2),
  ]), [["85.28", "85.46", "0.19"], ["78.65", "78.68", "0.02"]]);
  assert.deepEqual(runs.map(r => totals(r, defaults).met), [95, 86]);
  for (const [indexVersion, scores, leader] of [
    ["0.4", ["74.23", "73.05"], glm],
    ["0.5", ["71.82", "73.05"], qwen],
    ["0.6", ["76.75", "70.79"], glm],
    ["0.7", ["85.46", "78.68"], glm],
  ]) {
    const view = { ...defaults, indexVersion };
    const results = board(runs, view);
    assert.deepEqual(runs.map(r => results.score(r).toFixed(2)), scores);
    assert.equal(results.pick, leader);
    assert.equal(highlights(runs.map(peer), view)(leader).place, 1);
    assert.equal(board(runs, { ...view, ids: qwen.run_id }).rank(qwen), leader === qwen ? 1 : 2);
  }
});

test("new Index visits use v0.8, saved v2 Index links use v0.4 and new share links pin the selected version", () => {
  const read = q => parseView(new URLSearchParams(q), []);
  for (const invalid of ["0.3", "0.60", "0.70", "0.80", "0.9", "normalized", 0.6, 0.7, 0.8, null, undefined, "constructor"])
    assert.equal(isIndexVersion(invalid), false);
  for (const q of ["", "m=index", "v=2&m=timed", "m=index&indexVersion=bad", "m=index&indexVersion=normalized"])
    assert.equal(read(q).indexVersion, "0.8");
  for (const version of INDEX_VERSIONS)
    assert.equal(read("v=2&m=index&indexVersion=" + version).indexVersion, version);
  const old = read("v=2&m=index&limit=5&set=all&hw=spark-2x&group=1");
  assert.equal(old.indexVersion,"0.4");
  assert.equal(methodHref(old),"/standard#ranking-v04");
  assert.equal(label(old),"ReceiptIndex v0.4 · Provisional");
  assert.deepEqual(read(query(old)),old);
  assert.equal(new URLSearchParams(query(defaults)).get("indexVersion"),"0.8");
  const path = publicReceiptPath(indexRun(1), {...old,m:"balanced",q:"private",pins:"hidden",mode:"think",set:"hard"});
  const params = new URLSearchParams(path.split("?")[1]);
  assert.deepEqual(Object.fromEntries(params), {indexVersion:"0.4",m:"balanced",limit:"5",set:"hard",mode:"think"});
});

test("versioned receipts, exports, comparison and return links preserve both the score and method", () => {
  const a = indexRun(1, 17, 19.5), b = indexRun(2);
  const runs = [a, b];
  const params = path => new URL(path, "https://receiptbench.dev").searchParams;
  assert.equal(markdownReceipt(a), markdownReceipt(a, "0.8"));
  assert.equal(postText(a), postText(a, "0.8"));
  for (const [indexVersion, method] of [
    ["0.8", "/standard#ranking"], ["0.7", "/standard#ranking-v07"],
    ["0.6", "/standard#ranking-v06"], ["0.5", "/standard#ranking-v05"], ["0.4", "/standard#ranking-v04"],
  ]) {
    assert.equal(isIndexVersion(indexVersion), true);
    const view = { ...defaults, indexVersion };
    const index = provisionalIndex(a, indexVersion);
    assert.equal(methodHref(view), method);
    const complete = indexVersion === "0.7";
    const fullScale = indexVersion === "0.8" || indexVersion === "0.7";
    assert.equal(label(view), "ReceiptIndex v" + indexVersion + (complete ? "" : " · Provisional"));
    const md = markdownReceipt(a, indexVersion);
    assert.ok(md.includes("https://receiptbench.dev" + method + ")"));
    for (const text of [md, postText(a, indexVersion)]) {
      assert.ok(text.includes("ReceiptIndex v" + indexVersion));
      assert.doesNotMatch(text, /v0\.7(?: ·)? preview/i);
      assert.ok(text.includes(index.total.toFixed(2) + (fullScale ? "/100" : "/90")));
      assert.equal(/provisional/i.test(text), !complete);
      assert.equal(/pending/i.test(text), !complete);
      if (indexVersion === "0.8") {
        assert.ok(text.includes("measured"));
        assert.ok(text.includes("bundle/2 points pending"));
        assert.doesNotMatch(text, /pending CLI|await CLI/);
      }
      assert.ok(text.includes("/run/test-1?indexVersion=" + indexVersion));
    }
    const receipt = params(publicReceiptPath(a, view));
    const compare = params(viewHref("/run/test-1", "/compare", receipt));
    const back = params(viewHref("/compare", "/", compare));
    for (const p of [receipt, compare, back, params(compareHref(runs, view))]) {
      assert.equal(p.get("indexVersion"), indexVersion);
      const restored = parseView(p, runs);
      assert.equal(restored.indexVersion, indexVersion);
      assert.equal(board(runs, restored).score(a), index.total);
    }
  }
});

test("shared server receipt links preserve the measured prompt set and exclude private filters", () => {
  const r = indexRun(1);
  for (const m of ["c4", "c8"]) {
    for (const corpus of ["draftable", "adversarial", "both"]) {
      const s = { ...defaults, m, corpus, q: "private", pins: "test-2", ids: r.run_id };
      r.evidence.grid["draftable_" + m[1]].speed = [180, 180, 180];
      r.evidence.grid["adversarial_" + m[1]].speed = [120, 120, 120];
      const params = new URLSearchParams(publicReceiptPath(r, s).split("?")[1]);
      for (const key of ["q", "ids", "pins", "sel"]) assert.equal(params.has(key), false);
      const restored = parseView(params, [r]);
      assert.equal(restored.corpus, corpus);
      assert.equal(value(r, restored, [r]), value(r, s, [r]));
    }
  }
});

test("compare and receipt navigation retain formula, columns and their order, including direct links", () => {
  const params = (path) => new URL(path, "https://receiptbench.dev").searchParams;
  const [a, b, c] = [1, 2, 3].map((i) => indexRun(i));
  const old = params(publicReceiptPath(b, { ...defaults, indexVersion: "0.4" }));
  const compare = params(viewHref("/run/test-2", "/compare", old));
  assert.equal(compare.get("indexVersion"), "0.4");
  assert.equal(compare.get("a"), "test-2");
  const direct = params("/compare?a=test-1&b=test-2&c=test-3&m=speed");
  const back = params(viewHref("/compare", "/", direct));
  assert.equal(back.get("pins"), "test-1,test-2,test-3");
  assert.equal(back.get("m"), "speed");
  const s = parseView(back, [a, b, c]);
  assert.equal(receiptCompareHref(b.run_id, s), compareHref([a, b, c], s));
  assert.equal(params(compareHref([b, a], s)).get("pins"), "test-2,test-1");
  assert.equal(viewHref("/", "/submit", back), "/submit");
  assert.equal(viewHref("/", "/compare", new URLSearchParams()), "/compare");
  assert.equal(params(viewHref("/", "/compare", new URLSearchParams("hw=spark-1x"))).get("hw"), "spark-1x");
  a.hardware.hardware_class = "spark-2x";
  const resolved = parseView(new URLSearchParams("m=index&indexVersion=0.4"), [a]);
  const header = params(viewHref("/", "/compare", new URLSearchParams(query(resolved))));
  assert.equal(header.get("hw"), "spark-2x");
  assert.equal(header.get("indexVersion"), "0.4");
});

test("removed picks never replace live comparisons, even outside the filter", () => {
  const runs = [1, 2, 3, 4].map(i => indexRun(i));
  const s = { ...defaults, pins: "test-gone,test-3,test-3,test-1,test-2,test-4", q: "missing" };
  const pins = livePins(s.pins, runs.map(r => r.run_id));
  assert.deepEqual(pins, ["test-3", "test-1", "test-2"]);
  assert.deepEqual(board(runs, s).pins.map(r => r.run_id), pins);
  s.pins = pins.join(",");
  const href = viewHref("/run/test-1", "/compare", new URLSearchParams(query(s)));
  assert.equal(href, compareHref(board(runs, s).pins, s));
  assert.equal(parseView(new URLSearchParams("sort=overall"), runs).m, "balanced");
  assert.equal(parseView(new URLSearchParams("sort=c1&tilt=speed"), runs).m, "c1");
});

test("all Index versions leave insufficient evidence unranked and preserve exact ties and hardware fallback", () => {
  const a = indexRun(1), b = indexRun(2), c = indexRun(3, 4), missing = timedRun(4);
  missing.hardware.hardware_class = "spark-2x";
  const runs = [missing, c, a, b];
  const read = (indexVersion) => parseView(new URLSearchParams({ indexVersion }), runs);
  for (const version of INDEX_VERSIONS) {
    const view = read(version);
    assert.equal(view.hw, "all");
    const ranked = board(runs, view);
    assert.deepEqual(ranked.rows.map(ranked.rank), [null, null, null, null]); // mixed hardware
    const sameRig = board([a, b, c], view);
    assert.deepEqual(sameRig.rows.map(sameRig.rank), [1, 1, 3]);
    assert.deepEqual(ranked.chartRows, [a, b, c]);
    assert.equal(board([a, missing], view).rank(a), null);
  }
  a.hardware.hardware_class = "spark-2x";
  for (const version of INDEX_VERSIONS) assert.equal(read(version).hw, "spark-2x");
  for (const edit of [
    r => { delete r.evidence.no_think; }, r => { r.evidence.no_think.centiseconds[0] = 0; },
    r => { delete r.evidence.grid.adversarial_8; }, r => { r.repeat_values.c4_agg_toks[1] = 0; },
    r => { r.example = true; }, r => { r.cert_level = "submitted"; },
    r => { r.metrics.c8_agg_toks = null; }, r => { r.metrics.c1_adversarial_toks = Infinity; },
    r => { r.metrics.ttft_ms_p50 = -1; }, r => { delete r.metrics.c4_agg_toks; },
    r => { r.metrics.c8_agg_toks = 301; }, r => { r.metrics.ttft_ms_p50 = 250; },
  ]) {
    const invalid = structuredClone(a);
    edit(invalid);
    for (const version of INDEX_VERSIONS) assert.equal(provisionalIndex(invalid, version), null);
  }
});

test("custom GPU inventories distinguish mixed and unknown hardware across labels, ranks and medians", () => {
  const custom = (id, gpus) => ({ ...indexRun(id), hardware: { hardware_class: "custom", gpus } });
  const mixed = custom(1, ["NVIDIA RTX 5090", "NVIDIA RTX 4090"]);
  const same = custom(2, [" NVIDIA RTX 4090 ", "nvidia rtx 5090"]);
  const pair = custom(3, ["NVIDIA RTX 5090", "NVIDIA RTX 5090"]);
  const unknown = custom(4, []);
  assert.equal(hardwareLabel("custom", mixed.hardware.gpus), "RTX 5090 + RTX 4090");
  assert.equal(hardwareLabel("custom", pair.hardware.gpus), "2x RTX 5090");
  assert.equal(hardwareKey(mixed), hardwareKey(same));
  assert.notEqual(hardwareKey(unknown), hardwareKey(custom(5)));
  for (const marker of ["Unknown", "N/A", " Not   available ", ""]) {
    const cards = ["RTX 5090", marker];
    assert.notEqual(hardwareKey(custom(7, cards)), hardwareKey(custom(8, cards)));
  }
  const runs = [mixed, same, pair, unknown];
  assert.equal(board(runs, defaults).rank(mixed), null);
  assert.equal(board(runs, { ...defaults, ids: mixed.run_id }).rankCount, 2);
  assert.equal(reference(mixed, runs, "c1_draftable_toks").value, null);
  assert.equal(range(pair, runs, "c1_draftable_toks"), null);
});

test("custom hardware survives sharing without splitting Markdown rows", () => {
  const r = indexRun(1);
  r.hardware = { hardware_class: "custom", gpus: ["Prototype | Board", "NVIDIA RTX 4090"] };
  assert.ok(postText(r).includes("Prototype | Board + RTX 4090"));
  const md = markdownReceipt(r, "0.4");
  assert.ok(md.includes("Prototype \\| Board + RTX 4090"));
  assert.ok(md.includes("ReceiptIndex v0.4"));
  assert.equal(markdownCell("One\r\nTwo | Three"), "One Two \\| Three");
});

function revision(n, seconds = 2) {
  const r = indexRun(n, seconds);
  r.bundle_format = "receiptbench-bundle/2";
  r.spec_version = "0.1";
  r.harness_version = "0.1.0";
  r.submitted_at = "2026-12-0" + n + "T16:00:00Z";
  r.model_revision = String(n).repeat(40);
  r.recipe_url = "https://github.com/team/runner/tree/v1." + n;
  r.software.engine_version = "Runner v1." + n;
  r.software.stack_hash = n.toString().repeat(64);
  r.disclosure = {
    served_weights_verified: true, served_weights_sha256: "a".repeat(64), weights_file_count: 3,
    setup_completeness: "full", rank_count: 1, all_ranks_captured: true,
    kv_cache_dtype: "fp8", spec_decoding_mode: "none", pruning_flags: [], routing_exact: true,
  };
  return r;
}

test("a slower latest revision represents the build, including after filters, sorting and model grouping", () => {
  const other = { ...revision(4, 6), submitter: "bob" };
  const runs = linkBuilds([revision(2), revision(3, 12), other, revision(1)]);
  const [middle, latest, rival, first] = runs;
  const c = board(runs, defaults);
  assert.deepEqual(c.rows, [rival, latest]);
  assert.deepEqual(buildHistories(runs).get(latest.run_id), [latest, middle, first]);
  assert.equal(c.rank(latest), 2);
  assert.equal(c.rankCount, 2);
  assert.deepEqual(c.chartRows, c.rows);
  assert.deepEqual(c.excluded, []);
  assert.equal(filterCounts(runs, defaults).matches, 2);
  assert.equal(c.score(latest), value(latest, defaults, runs));
  assert.equal(c.rank(first), null);
  assert.equal(runs.some(r => "launch_args" in r.software), false);
  assert.ok(!JSON.stringify(runs).includes("--max-model-len"));
  const filtered = { ...defaults, submitter: "alice", group: true, reverse: true };
  const one = board(runs, filtered);
  assert.deepEqual(one.rows, [latest]);
  assert.equal(one.rank(latest), 2);
  const all = board(runs, { ...filtered, history: true, pins: first.run_id });
  assert.equal(all.rows.length, 3);
  assert.equal(all.rankCount, 2);
  assert.deepEqual([all.rank(first), all.rank(middle), all.rank(latest)], [null, null, 2]);
  assert.ok(all.score(first) > all.score(latest));
  assert.deepEqual(all.pins, [first]);
  assert.equal(highlights(runs.map(peer), defaults)(latest).place, 2);
  assert.equal(highlights(runs.map(peer), defaults)(first).place, null);
  assert.equal(boardHighlights(runs, defaults, all.rigScore)(first).marks.correct, undefined);
  assert.equal(filterCounts(runs, { ...filtered, history: true }).matches, 3);
});

test("build identity requires matching evidence and never trusts a supplied latest pointer", () => {
  const separate = [
    r => { r.submitter = "another"; },
    r => { r.software.engine = "sglang"; },
    r => { r.model_repo = "org/different"; },
    r => { r.hardware.hardware_class = "rtx-5090"; },
    r => { r.hardware.gpus.push("RTX 4090"); },
    r => { r.hardware.parallelism = "TP2"; },
    r => { r.quant = "FP4"; },
    r => { r.disclosure.served_weights_sha256 = "b".repeat(64); },
    r => { r.disclosure.served_weights_verified = false; },
    r => { r.disclosure.setup_completeness = "partial"; },
    r => { r.disclosure.rank_count = 2; },
    r => { r.disclosure.kv_cache_dtype = "q4"; },
    r => { r.software.spec_decoding = "mtp"; },
    r => { r.disclosure.pruning_flags = ["experts"]; },
    r => { r.software.launch_args = ["--other"]; },
    r => { delete r.evidence.think; },
    r => { r.recipe_url = "https://github.com/team/runner/blob/main/build-A.yml"; },
    r => { r.recipe_url = "https://github.com/another/runner"; },
    r => { r.recipe_url = undefined; },
    r => { r.harnesses.sparklab.head = "b".repeat(40); },
    r => { r.cert_level = "submitted"; },
    r => { r.hidden = true; },
    r => { r.bundle_format = "receiptbench-bundle/1"; },
  ];
  for (const mutate of separate) {
    const older = revision(1), newer = revision(2);
    older.latest_run_id = newer.run_id;
    mutate(newer);
    const linked = linkBuilds([older, newer]);
    assert.ok(linked.every(r => !r.latest_run_id), mutate.toString());
  }
  const noProof = [revision(1), revision(2)];
  for (const r of noProof) delete r.disclosure;
  assert.equal(buildHistories(linkBuilds(noProof)).size, 0);
  for (const args of [["<redacted>"], ["--host", "localhost", "--port=1234"]]) {
    const rows = [revision(1), revision(2)];
    for (const r of rows) r.software.launch_args = args;
    assert.equal(buildHistories(linkBuilds(rows)).size, 0);
  }
});

test("build history uses run time, a deterministic tie break and a stable repository identity", () => {
  const a = revision(1), b = revision(2);
  a.recipe_url = "https://github.com/team/runner/blob/a1/README.md";
  a.software.launch_args.unshift("--host", "127.0.0.1", "--port", "8080");
  b.software.launch_args.push("--name=Runner2026", "--port=8888");
  a.software.engine_version = b.software.engine_version;
  a.accepted_at = "2026-12-19T12:00:00Z";
  assert.equal(linkBuilds([a,b])[0].latest_run_id, b.run_id);
  b.submitted_at = a.submitted_at;
  assert.equal(linkBuilds([b,a])[1].latest_run_id, b.run_id);
  assert.equal(linkBuilds([a,b])[0].latest_run_id, b.run_id);
  a.recipe_url = "https://github.com/wojo/dsv41-1214-2x-spark-4m-turbo";
  b.recipe_url = "https://github.com/wojo/ArcFlash-DSV41-1214-4M-2x-Spark";
  assert.equal(linkBuilds([a,b])[0].latest_run_id, b.run_id);
  a.submitted_at = "2026-12-05T14:00:00-05:00";
  assert.equal(linkBuilds([a,b])[1].latest_run_id, a.run_id);
});

test("exact earlier links, filters, comparisons and shared views preserve the requested receipt", () => {
  const runs = linkBuilds([revision(1), revision(2)]);
  const old = runs[0];
  const read = text => parseView(new URLSearchParams(text), runs);
  for (const params of ["q=%231", "q=Runner+v1.1", "sel=" + old.run_id, "ids=" + old.run_id]) {
    const s = read(params);
    assert.equal(s.history, true);
    assert.ok(board(runs, s).rows.includes(old));
    assert.deepEqual(read(query(s)), s);
  }
  assert.equal(read("q=runner").history, false);
  const earlier = read("history=0&q=%231");
  assert.deepEqual(read(query(earlier)), earlier);
  assert.equal(board(runs, earlier).latestCount, 0);
  assert.equal(board(runs, earlier).matchCount, 1);
  for (const m of ["index","c1","timed","balanced","replay"]) {
    const view = { ...defaults, m, history: true };
    assert.equal(board(runs, view).rank(old), null);
    assert.equal(board(runs, view).rows.length, 2);
    assert.equal(board(runs, { ...view, history: false }).rows.length, 1);
    assert.deepEqual(read(query(view)), view);
  }
});

test("Index filtering preserves rig rank and ties, and the chart, overview and exports share that pool", () => {
  const a = indexRun(1), b = indexRun(2), c = indexRun(3, 11);
  c.model_repo = "org/GLM-5.3-Flash";
  const runs = [b,c,a];
  const filtered = board(runs, { ...defaults, ids:c.run_id });
  assert.deepEqual(filtered.rows, [c]);
  assert.equal(filtered.rank(c), 3);
  assert.equal(filtered.rankCount, 3);
  assert.equal(filtered.rank(a), null);
  const summary = highlights(runs.map(peer), defaults)(c);
  assert.equal(summary.marks.rank, undefined);
  assert.equal(summary.position, null);
  assert.equal(summary.marks.correct, 0);
  assert.equal(summary.metrics.met, 0);
  assert.equal(summary.metrics.hard, 40);
  assert.equal(highlights([peer(c)], defaults)(c).marks.correct, undefined);
  assert.equal(highlights(runs.map(peer), {...defaults,limit:11})(c).marks.met, 0);
  assert.equal(highlights(runs.map(peer), {...defaults,limit:0})(c).marks.met, undefined);
});

test("rig and per-model highlights skip tied places and omit unscored rows", () => {
  const a = indexRun(1), b = indexRun(2), c = indexRun(3, 12), other = indexRun(4), missing = timedRun(5);
  other.model_repo = "org/GLM-5.3-Flash";
  const summary = highlights([c, missing, b, other, a].map(peer), defaults);
  for (const [run, place, position, tied] of [
    [a, 1, 1, true], [b, 1, 1, true], [c, 4, 3, false], [other, 1, null, true], [missing, null, null, false],
  ]) {
    const v = summary(run);
    assert.deepEqual([v.place, v.position, v.tied, v.rigCount], [place, position, tied, 4]);
  }
});

test("Board color thresholds count full passes, never partial credit or missing observations", () => {
  const a = indexRun(1), b = indexRun(2);
  const summarize = () => highlights([peer(a),peer(b)], defaults)(b);
  assert.equal(summarize().marks.rank, 0);
  assert.deepEqual(summarize().summaryTags.map(t => t.key), ["rank", "correct", "solo"]);
  assert.ok(summarize().summaryTags.every(t => t.label.includes("tie")));
  assert.deepEqual(highlights([], defaults)(b).summaryTags, []);
  for (const n of [1,2,3]) {
    b.evidence.no_think.points.fill(1,109-n);
    const row = summarize();
    assert.equal(row.marks.correct, n<3?n:undefined);
    assert.equal(row.marks.hard, n<3?n:undefined);
    assert.equal(row.marks.met, n<3?n:undefined);
    assert.ok(row.tags.length <= 2);
  }
  delete b.evidence;
  assert.ok(summarize().summaryTags.every(t => t.key === "solo"));
  assert.equal(summarize().marks.correct, undefined);
  assert.equal(summarize().metrics.hard, null);
  assert.equal(summarize().index, null);
});

test("hard-pass badges use the singular for a one-task gap and the plural for two", () => {
  const leader = indexRun(1), run = timedRun(2);
  // Keep speed badges out of the two visible slots.
  run.metrics.c1_draftable_toks = 90;
  run.metrics.ttft_ms_p50 = 350;
  const badge = () => highlights([peer(leader), peer(run)], defaults)(run).tags.find(t => t.key === "hard")?.label;
  assert.equal(badge(), "1 fewer hard pass");
  run.evidence.no_think.points[108] = 1;
  run.metrics.tool_eval_hard_score.no_think = 98;
  assert.equal(badge(), "2 fewer hard passes");
});

test("sorting by chat speed includes measured runs without promoting them to ranked", () => {
  const a = indexRun(1), b = indexRun(2, 12), fast = timedRun(3), missing = timedRun(4);
  fast.metrics.c1_draftable_toks = 140;
  delete missing.metrics.c1_draftable_toks;
  const runs = [fast, missing, b, a];
  const s = { ...defaults, sort: "solo" };
  assert.deepEqual(board(runs, s).rows, [fast, a, b, missing]);
  assert.deepEqual(board(runs, s).rows.map(board(runs, s).rank), [null, 1, 2, null]);
  assert.deepEqual(board(runs, { ...s, reverse: true }).rows, [a, b, fast, missing]);
  assert.deepEqual(board(runs, defaults).rows, [a, b, fast, missing]);
});

test("Overview sort links round trip, order waits low first and keep absent replay last", () => {
  const a = indexRun(1), b = indexRun(2), c = indexRun(3);
  a.metrics.replay_32k_ttft_ms = 100;
  b.metrics.replay_32k_ttft_ms = 120;
  delete c.metrics.replay_32k_ttft_ms;
  const runs = [c,b,a];
  for (const sort of ["replay","first","met","cleanBoth","correct","hard","solo","eight"]) {
    const state = {...defaults, sort};
    assert.deepEqual(parseView(new URLSearchParams(query(state)),runs), state);
  }
  assert.deepEqual(board(runs,{...defaults, sort:"replay"}).rows,[a,b,c]);
  assert.deepEqual(board(runs,{...defaults, sort:"replay",reverse:true}).rows,[b,a,c]);
  assert.equal(parseView(new URLSearchParams("m=timed&order=hard"),runs).sort,"rank");
});

test("Clean passes pair identical task IDs, deduplicate warnings and apply the deadline per mode", () => {
  const run = indexRun(1, 10);
  const { no_think: off, think: on } = run.evidence;
  // Both take exactly 10 s on every other task. IDs in warnings are one-based.
  off.warnings = [1, 2, 109];
  on.warnings = [1, 3, 109];
  off.centiseconds[3] = 1001;
  on.centiseconds[4] = 1001;
  on.centiseconds[0] = 1001; // A warned full pass is counted once, before lateness.
  const before = structuredClone(run);
  assert.deepEqual(cleanPasses(run, 10), { passed: 103, incomplete: 0, warned: 4, late: 2, ungraded: 0 });
  assert.equal(cleanPasses(run, 10.01).passed, 105);
  assert.equal(cleanPasses(run, 0).passed, 105);
  assert.equal(cleanPasses(run, 9.99).passed, 0);
  assert.deepEqual(run, before);

  // Preserve both reported grades while shifting the same losses to different tasks.
  const imperfect = timedRun(2);
  const other = structuredClone(imperfect.evidence.no_think);
  other.points.reverse();
  other.centiseconds.reverse();
  other.warnings = [68, 69, 70];
  imperfect.metrics.tool_eval_hard_score.think = 99;
  imperfect.evidence.think = other;
  assert.deepEqual(cleanPasses(imperfect, 10), { passed: 103, incomplete: 4, warned: 0, late: 0, ungraded: 2 });
});

test("Clean passes need validated two-mode task evidence and distinguish zero from unavailable", () => {
  assert.equal(cleanPasses(timedRun(1), 10), null);
  for (const breakEvidence of [
    r => { delete r.evidence.no_think; },
    r => { r.evidence.think.warnings = [0]; },
    r => { r.evidence.think.points.pop(); },
    r => { r.evidence.think.centiseconds[0] = 0; },
    r => { r.metrics.tool_eval_hard_score.think = 42; },
    r => { r.harnesses = {}; },
    r => { r.single_mode_model = true; },
    r => { r.disclosure = { single_mode_model: true }; },
    r => { r.hidden = true; },
    r => { r.cert_level = "submitted"; },
  ]) {
    const run = indexRun(1);
    breakEvidence(run);
    assert.equal(cleanPasses(run, 0), null);
  }
  const taskOnly = indexRun(1);
  delete taskOnly.evidence.grid;
  assert.equal(cleanPasses(taskOnly, 1).passed, 0);
  assert.equal(cleanPasses(taskOnly, 2).passed, 109);
});

test("Clean sort survives sharing, keeps missing last, and preserves rig rank and historical scores", () => {
  const fast = indexRun(1), slow = indexRun(2), missing = indexRun(3);
  fast.evidence.no_think.warnings = [1];
  slow.evidence.think.centiseconds.fill(1001);
  delete missing.evidence.think;
  const runs = [missing, slow, fast];
  for (const indexVersion of INDEX_VERSIONS) {
    const view = { ...defaults, indexVersion, sort: "cleanBoth", limit: 10, mode: "think" };
    const normal = board(runs, { ...defaults, indexVersion });
    const sorted = board(runs, view);
    assert.deepEqual(sorted.rows, [fast, slow, missing]);
    assert.deepEqual(board(runs, { ...view, reverse: true }).rows, [slow, fast, missing]);
    const allTime = { ...view, limit: 0, mode: "no_think" };
    assert.deepEqual(board(runs, allTime).rows, [slow, fast, missing]);
    assert.deepEqual(parseView(new URLSearchParams(query(allTime)), runs), allTime);
    const fromCompare = new URL(compareHref([fast, slow], view), "https://receiptbench.dev");
    assert.equal(parseView(fromCompare.searchParams, runs).sort, "cleanBoth");
    const summaries = boardHighlights(runs, view, sorted.rigScore);
    const historical = highlights(runs.map(peer), view);
    for (const r of runs) {
      assert.equal(sorted.score(r), normal.score(r));
      assert.equal(sorted.rank(r), normal.rank(r));
      assert.deepEqual(summaries(r), historical(r));
    }
    assert.equal(summaries(fast).metrics.cleanBoth, 108);
    assert.equal(summaries(missing).metrics.cleanBoth, null);
  }
  assert.equal(parseView(new URLSearchParams("m=timed&order=cleanBoth"), runs).sort, "rank");
});

test("Build names survive filtering and SparkModelBench links share only known tiers and families", () => {
  const r = indexRun(1);
  assert.equal(sparkModelBench(r), null);
  r.model_repo = "private/DeepSeek-V4.1-Flash-1214-BeastLlama";
  r.model_lineage = { base_model: "deepseek-ai/DeepSeek-V4.1-Flash-1214" };
  r.hardware.hardware_class = "spark-2x";
  r.software = { engine: "tensorfold", engine_version: "ArcFlash v1.2.0" };
  assert.equal(buildLabel(r), "TensorFold ArcFlash v1.2.0");
  assert.ok(matchesSearch(r, "arcflash 1.2"));
  assert.ok(markdownReceipt(r).includes(buildLabel(r)));
  const root = "https://enntity.github.io/sparkmodelbench/?view=leaderboard&tier=tp";
  assert.equal(sparkModelBench(r).href, root + "2&model=DeepSeek-V4.1-Flash");
  r.model_lineage = { status: "unknown", base_model: null };
  assert.equal(sparkModelBench(r).href, root + "2");
  delete r.model_lineage;
  r.model_repo = "org/GLM-5.3-Flash-EXL3-4bpw";
  r.hardware.hardware_class = "spark-1x";
  assert.equal(sparkModelBench(r).href, root + "1&model=GLM-5.3-Flash");
  r.hardware.hardware_class = "spark-4x";
  assert.equal(sparkModelBench(r).href, root + "4");
  r.hardware.hardware_class = "spark-1x";
  r.model_repo = "private/Model?secret=no&view=none";
  assert.equal(sparkModelBench(r).href, root + "1");
  r.hardware.hardware_class = "spark-2x&model=other";
  assert.equal(sparkModelBench(r), null);
});

test("pilot uses inclusive centiseconds, separate sets, full passes and scheduled denominators", () => {
  const r = timedRun(1);
  const t = outcomes(r, defaults);
  assert.deepEqual([t.total, t.met, t.graded, t.earned, t.warnings], [109,106,108,213,1]);
  assert.equal(t.points, 213 / 216 * 100);
  assert.equal(outcomes(r,{...defaults,set:"hard"}).met,39);
  assert.equal(outcomes(r,{...defaults,set:"core"}).met,67);
  assert.equal(outcomes(r,{...defaults,limit:9.99}).late,106);
  assert.equal(outcomes(r,{...defaults,limit:0}).met,106);
  assert.equal(outcomes(r,{...defaults,mode:"think"}),null);
  assert.equal(totals(r,{...defaults,set:"core"}).total,109);
  assert.equal(reasons(r,{...defaults,complete:true}).length,1);
  assert.equal(reasons(r,{...defaults,clean:true}).length,1);
  assert.equal(reasons(r,{...defaults,floor:98.6}).length,0);
  assert.equal(reasons(r,{...defaults,floor:98.62}).length,1);
  assert.equal(reasons(r,{...defaults,floor:98.6,base:"passes"}).length,1);
});

test("rank is independent of table order, selection and model grouping", () => {
  const a=timedRun(1), b=timedRun(2), c=timedRun(3,10.01), d=timedRun(4);
  delete d.evidence;
  const matched=paired(a,c,defaults);
  assert.equal(matched.both,0);
  assert.equal(matched.onlyA,106);
  assert.equal(matched.n,108);
  assert.deepEqual([matched.lo,matched.hi],[0,0]);
  const runs=[d,c,b,a];
  const timed={...defaults,m:"timed"};
  const result=board(runs,{...timed,reverse:true});
  assert.deepEqual([a,b,c,d].map(result.rank),[1,1,3,null]);
  assert.deepEqual(result.rows.map(r=>r.pr),[3,1,2,4]);
  assert.equal(board([a,d],timed).rank(a),null);
  assert.equal(board([a,b],{...defaults,m:"cold"}).rank(a),null);
  const grouped = board(runs,{...timed,group:true,reverse:true,pins:b.run_id,sel:d.run_id});
  assert.deepEqual(grouped.rows,[c,a,b,d]);
  assert.deepEqual(grouped.pins,[b]);
  assert.equal(grouped.pick,d);
  assert.deepEqual(grouped.all,[a,b,c,d]);
  const pinned=board(runs,{...timed,pins:"test-2,test-2,test-1",q:"#3"});
  assert.deepEqual(pinned.pins,[b,a]);
  assert.deepEqual(pinned.pool,[c]);
});

test("chart and table share ordering, grouped rows and stable tied ranks", () => {
  const a = timedRun(12), b = timedRun(6), c = timedRun(7), d = timedRun(14);
  const runs = [a, b, c, d];
  a.metrics.c1_draftable_toks = 156.57;
  b.metrics.c1_draftable_toks = c.metrics.c1_draftable_toks = 88.38;
  delete d.metrics.c1_draftable_toks;
  const s = { ...defaults, m: "c1", tradeoffs: true, reverse: true };
  assert.deepEqual(parseView(new URLSearchParams(query(s)), runs), s);
  const result = board(runs, s);
  assert.deepEqual(result.rows, [b, c, a, d]);
  assert.deepEqual(result.chartRows, [b, c, a]);
  assert.deepEqual(result.rows.map(result.rank), [2, 2, 1, null]);
  const grouped = board(runs, { ...s, group: true, sel: c.run_id });
  assert.deepEqual(grouped.chartRows, [b, c, a]);
  assert.equal(grouped.rank(c), 2);
  assert.equal(grouped.pick, c);
  assert.equal(board([a], s).rank(a), null);
  for (const sort of ["points", "warnings", "name"]) {
    assert.equal(board([d, a], { ...s, sort }).rows.at(-1), d);
  }
});

test("By model is optional and keeps every setup, selection and pin in its model section", () => {
  const top = { ...timedRun(1), model_repo: "org/GLM-5.3-Flash" };
  const best = { ...timedRun(2), model_repo: "org/DeepSeek-V4.1-Flash-FP8" };
  const other = { ...timedRun(3, 12), model_repo: "org/DeepSeek-V4.1-Flash-EXL3" };
  const missing = { ...timedRun(4), model_repo: "org/Qwen4-35B", evidence: undefined };
  const runs = [other, missing, best, top];
  const s = { ...defaults, m: "timed", group: true, sel: other.run_id, pins: other.run_id };
  assert.equal(parseView(new URLSearchParams(), runs).group, false);
  assert.equal(parseView(new URLSearchParams("view=models"), runs).group, true);
  assert.equal(parseView(new URLSearchParams("view=models&group=0"), runs).group, false);
  assert.deepEqual(parseView(new URLSearchParams(query(s)), runs), s);
  const result = board(runs, s);
  assert.deepEqual(result.sections.map(g => g.items), [[top], [best, other], [missing]]);
  assert.deepEqual(result.rows, [top, best, other, missing]);
  assert.deepEqual(result.chartRows, [top, best, other]);
  assert.equal(result.pick, other);
  assert.equal(result.hasSelection, true);
  assert.deepEqual(result.pins, [other]);
  const filtered = board(runs, { ...s, model: "DeepSeek" });
  assert.deepEqual(filtered.rows, [best, other]);
  assert.deepEqual(filtered.sections.map(g => g.items), [[best, other]]);
  assert.equal(filtered.pick, other);
  assert.deepEqual(board(runs, { ...s, sort: "name" }).rows, [best, other, top, missing]);
  assert.equal(board(runs, { ...s, group: false }).pick, other);
  assert.equal(board(runs, { ...s, model: "Unknown" }).pick, undefined);
  assert.equal(board(runs, { ...s, model: "GLM" }).hasSelection, false);
});

test("release labels distinguish DeepSeek runs without changing groups, search, ranks or revision hints", () => {
  const a = { ...timedRun(1), model_repo: "org/DeepSeek-V4.1-Flash-1017-EXL3-2.8bpw" };
  const b = { ...timedRun(2, 12), model_repo: "org/DeepSeek-V4.1-Flash-1214-EXL3-v3-2.9bpw" };
  assert.equal(runTitle(a), "DeepSeek-V4.1 Flash 1017");
  assert.equal(runTitle(b), "DeepSeek-V4.1 Flash 1214");
  assert.equal(runTitle(b, modelFamily(b)), "DeepSeek 1214");
  assert.ok(matchesSearch(b, "deepseek 1214") && !matchesSearch(a, "1214"));
  const view = { ...defaults, m: "timed", group: true };
  const grouped = board([b, a], view);
  assert.deepEqual(grouped.sections.map(g => [g.title, g.items]), [["DeepSeek-V4.1 Flash", [a, b]]]);
  assert.deepEqual(grouped.rows.map(grouped.rank), [1, 2]);
  assert.match(grouped.variant(a), /^rev /);
});

test("a documented checkpoint label requires the exact repository and full revision", () => {
  const run = { ...timedRun(6), model_repo: "Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw",
    model_revision: "c5534b90602b4090980a1c3ded1eb3b4d99a38d5" };
  for (const quant of ["EAQ-2.16bpw", "EXL3-Adaptive-Hot64-Attn5b"]) {
    const r = { ...run, quant };
    assert.equal(runTitle(r), "DeepSeek-V4.1 Flash pre-1017");
    assert.equal(runTitle(r, modelFamily(r)), "DeepSeek pre-1017");
    assert.match(modelLabel(r).source, /^https:\/\/github\.com\/random-llama\/.*\/blob\/[a-f0-9]{40}\//);
    assert.ok(matchesSearch(r, "DeepSeek pre-1017"));
    assert.equal(matchesSearch(r, "1017"), false);
  }
  const model_lineage = { status: "verified", release: "pre-1017", base_model: null, evidence: ["revision_record"] };
  const published = { ...good(), model_repo: run.model_repo, model_revision: run.model_revision, model_lineage };
  assert.ok(checkRow(published));
  assert.equal(modelLabel(published).source, modelLabel(run).source);
  assert.ok(matchesSearch(published, "deepseek pre1017"));
  assert.equal(matchesSearch(published, "1017"), false);
  assert.equal(checkRow({ ...published, model_lineage: { ...model_lineage, release: "1017" } }), false);
  for (const diff of [
    { model_repo: run.model_repo.replace("Mia-AiLab", "fork") },
    { model_revision: run.model_revision.slice(0, 8) + "0".repeat(32) },
    { model_revision: run.model_revision.slice(0, 8) },
  ]) {
    assert.equal(modelLabel({ ...run, ...diff }).release, "");
    assert.equal(checkRow({ ...published, ...diff }), false);
  }
});

test("inherited releases are searchable without changing model identities, scores or groups", () => {
  const model_repo = "org/DeepSeek-V4.1-Flash-EXL3";
  const old = [{ ...timedRun(1), model_repo }, { ...timedRun(2, 12), model_repo }];
  const rows = old.map((r, i) => ({
    ...r, model_lineage: { status: "verified", release: i ? "1214" : "1017",
      base_model: "publisher/DeepSeek-V4.1-Flash-" + (i ? "1214" : "1017"), evidence: ["local_metadata", "hf_base_model", "hub_verified"] },
  }));
  assert.equal(runTitle(rows[0]), "DeepSeek-V4.1 Flash 1017");
  assert.equal(runTitle(rows[1], modelFamily(rows[1])), "DeepSeek 1214");
  assert.ok(matchesSearch(rows[0], "publisher 1017"));
  assert.ok(!matchesSearch(rows[1], "publisher 1017"));
  for (const indexVersion of INDEX_VERSIONS) {
    const view = { ...defaults, group: true, indexVersion };
    const snapshot = runs => {
      const result = board(runs, view);
      return result.sections.map(g => [g.title, g.items.map(r => [r.run_id, result.score(r), result.rank(r)])]);
    };
    assert.deepEqual(snapshot(rows), snapshot(old));
  }
});

test("embedded versions appear once and unknown lineage overrides legacy inference", () => {
  for (const [model_repo, release] of [
    ["org/Qwen3-30B-Thinking-2507-FP8", "2507"], ["org/Llama-3.1-70B", "3.1"],
    ["org/DeepSeek-V4.1-Flash", "V4.1"], ["org/Qwen3.5-7B", "3.5"], ["org/Phi-3.10-FP8", "3.1"],
  ]) {
    const run = { ...good(), model_repo, model_lineage: { status: "detected", release, base_model: null, evidence: ["repository"] } };
    if (model_repo.includes("3.10")) assert.equal(runTitle(run), "Phi-3.10 3.1");
    else assert.equal(runTitle(run).split(release).length, 2);
  }
  const model_repo = "org/DeepSeek-V4.1-Flash-1017-EXL3";
  const model_lineage = { status: "unknown", release: null, base_model: null, evidence: ["conflict"] };
  assert.equal(modelLabel({ ...good(), model_repo, model_lineage }).release, "");
  assert.equal(modelLabel({ ...good(), model_repo }).release, "1017");
  const conflict = { ...good(), model_repo: "org/Qwen3-Thinking-2507-FP8", model_lineage };
  assert.equal(runTitle(conflict), "Qwen3-Thinking");
  const chosen = { status: "detected", release: "2508", base_model: "upstream/Qwen3-Thinking-2508",
    evidence: ["repository", "local_metadata", "user_confirmed"] };
  assert.equal(runTitle({ ...conflict, model_lineage: chosen }), "Qwen3-Thinking 2508");
});

test("known month and day suffixes remain visible once, with unchanged model keys", () => {
  for (const [model_repo, release] of [
    ["zai-org/GLM-4-32B-0414", "0414"],
    ["org/DeepSeek-V4.1-Flash-1024-EXL3", "1024"],
    ["org/GLM-4-9B-0414-GGUF", "0414"],
    ["Qwen/Qwen3-235B-A22B-Instruct-2507", "2507"],
    ["org/Qwen3-30B-A3B-Thinking-2507-FP8", "2507"],
    ["mistralai/Mistral-Small-3.2-24B-Instruct-2506", "2506"],
  ]) {
    const r = { ...timedRun(1), model_repo };
    assert.equal(modelLabel(r).release, release);
    assert.ok(!modelLabel(r).title.includes(release));
    for (const title of [runTitle(r), runTitle(r, modelFamily(r))]) {
      assert.ok(title.endsWith(" " + release));
      assert.equal(title.split(release).length, 2);
    }
    assert.equal(board([r], { ...defaults, m: "timed", group: true }).sections[0].title, name(r));
  }
});

test("no release codes from the owner, quantization, unrelated revisions or context sizes", () => {
  const run = { ...timedRun(1), model_revision: "1214" + "a".repeat(36) };
  const tagged = repo => modelLabel({ ...run, model_repo: repo }).release;
  assert.equal(tagged("org/DeepSeek-R1-0528"), "0528");
  assert.equal(tagged("org/deepseek_v4.1_flash_1017_exl3"), "1017");
  for (const model_repo of [
    "owner-1214/DeepSeek-V4.1-Flash-EXL3-3.0bpw", "org/DeepSeek-V4.1-Flash-EXL3-1214",
    "org/DeepSeek-V4.1-Flash-12145", "org/DeepSeek-V4.1-Flash-1017x", "org/other-1024",
    "org/DeepSeek-V4.1-Flash-0230", "org/DeepSeek-V4.1-Flash-1301", "org/DeepSeek-R1-0000",
    "org/DeepSeek-R1-1024-tokens", "org/GLM-5.3-Flash-EXL3-4bpw", "org/Qwen3-Instruct-2513",
    "org/DeepSeek-V4.1-Flash-1024-ctx", "org/GLM-4-9B-1024-context-FP8",
    "org/Llama-3.1-70B-Instruct", "org/Qwen3-32B-EXL3-2507", "org/Mistral-7B-Instruct-v0.3",
  ]) {
    assert.equal(tagged(model_repo), "", model_repo);
    assert.equal(runTitle({ ...run, model_repo }), name({ ...run, model_repo }));
  }
});

test("model sections collect interleaved recipes without merging different versions or renumbering ranks", () => {
  const a = { ...timedRun(1), model_repo: "org/DeepSeek-V4.1-Flash-FP8" };
  const b = { ...timedRun(2), model_repo: "org/GLM-5.3-Flash" };
  const c = { ...timedRun(3, 12), model_repo: "org/DeepSeek-V4.1-Flash-1017-EXL3" };
  const d = { ...timedRun(4), model_repo: "org/DeepSeek-R1" };
  const runs = [c, b, a, d];
  const timed = { ...defaults, m: "timed" };
  const flat = board(runs, timed);
  assert.deepEqual(flat.rows, [a, b, d, c]);
  const grouped = board(runs, { ...timed, group: true });
  assert.deepEqual(grouped.sections.map(g => g.items), [[a,c], [b], [d]]);
  assert.deepEqual(grouped.chartRows, [a,c,b,d]);
  assert.deepEqual(grouped.rows.map(grouped.rank), [1,4,1,1]);
  assert.deepEqual(grouped.measured, flat.measured);
  const family = board(runs, { ...timed, group: true, model: "DeepSeek", reverse: true });
  assert.deepEqual(family.sections.map(g => g.items), [[c,a], [d]]);
  assert.equal(family.pick, a);
});

test("missing or corrupt pilot evidence cannot imply a score or a clean warning report", () => {
  const r=timedRun(1);
  assert.equal(r.evidence.no_think.raw_log,undefined);
  for (const edit of [
    t=>{t.points[0]=3;}, t=>{t.centiseconds[1]=0;}, t=>{t.points.pop();},
    t=>{t.centiseconds[2]=Infinity;}, t=>{t.warnings=[69,69];}, t=>{t.warnings=[0];},
    t=>{t.points.fill(0);},
  ]) {
    const raw=structuredClone(r.evidence);
    edit(raw.no_think);
    assert.equal(readEvidence(r,raw).no_think,undefined);
  }
  for(const patch of [{hidden:true},{example:true},{cert_level:"submitted"},{harnesses:{}}]) {
    assert.equal(readEvidence({...r,...patch},r.evidence),undefined);
  }
  for(const pr of [-1,{},0,1.2]) assert.equal(checkRow({...r,pr}),false);
  assert.equal(checkRow({...r,metrics:{ttft_ms_p50:-1}}),false);
  assert.equal(checkRow({...r,repeat_values:{ttft_ms_p50:[-1]}}),false);
});

test("wait limits are specific to concurrency, prompt set and every repeat median", () => {
  const r=timedRun(1);
  const grid=Object.fromEntries(loadKeys.map(k=>[k,{speed:[100,100,100],wait:[44,44,44]}]));
  grid.adversarial_8.wait[0]=101;
  grid.adversarial_8.speed=[60,70,80];
  r.repeat_values={c1_draftable_toks:[100,100,100],c1_adversarial_toks:[100,100,100],ttft_ms_p50:[44,44,44],c4_agg_toks:[100,100,100],c8_agg_toks:[80,85,90]};
  r.evidence=readEvidence(r,{...r.evidence,grid});
  const s={...defaults,m:"c8",wait:100};
  assert.equal(reasons(r,s).length,1);
  assert.equal(reasons(r,{...s,corpus:"draftable"}).length,0);
  assert.equal(reasons(r,{...s,m:"c4"}).length,0);
  assert.equal(value(r,{...s,corpus:"adversarial"},[r]),70);
  grid.draftable_1.wait.fill(0);
  assert.equal(readEvidence(r,{...r.evidence,grid}).grid,undefined);
});

test("shared URLs round-trip active limits and preserve TensorFold aliases", () => {
  const s={...defaults,m:"timed",limit:5.25,set:"hard",mode:"think",pins:"test-1,test-2",sel:"test-2",sort:"warnings",reverse:true,table:true,hw:"spark-2x"};
  assert.deepEqual(parseView(new URLSearchParams(query(s)),[]),s);
  assert.equal(parseView(new URLSearchParams("m=constructor&limit=-5"),[]).m,"index");
  const r=timedRun(1);
  r.software={engine:"other",engine_version:"TensorFold 1.3.0"};
  assert.deepEqual(reasons(r,{...defaults,engine:"tensorfold"}),[]);
});

test("compare highlights actual measurements, preserves ties and never rewards missing data", () => {
  assert.deepEqual(compareReadings([86, 81, 82], "higher").leaders, [0]);
  assert.deepEqual(compareReadings([44, 309, 39], "lower").leaders, [2]);
  assert.deepEqual(compareReadings([0, 0, 1], "lower").leaders, [0, 1]);
  assert.equal(compareReadings([1, 1], "higher").same, true);
  assert.deepEqual(compareReadings([null, 0, null], "higher").leaders, []);
  assert.deepEqual(compareReadings([1.001, 1.002], "higher").leaders, [1]);
  assert.equal(compareReadings([null, null]).same, false);
  assert.deepEqual(compareReadings(["FP8", "FP8", null]), { incomplete:true, different:false, same:false, leaders:[] });
  assert.deepEqual(compareReadings(["FP8", "FP4", null]), { incomplete:true, different:true, same:false, leaders:[] });
});

test("unique passes include all three setups, use the active time and require complete evidence", () => {
  const a = timedRun(1), b = timedRun(2, 11), c = timedRun(3, 11);
  c.evidence.no_think.centiseconds[0] = 1000;
  const counts = (runs, s = defaults) => sharedPasses(runs.map(r => outcomes(r, s)));
  assert.deepEqual(counts([a,b]), {common:0, exclusive:[106,0]});
  assert.deepEqual(counts([a,b,c]), {common:0, exclusive:[105,0,0]});
  assert.deepEqual(counts([a,b,c], {...defaults,limit:0}), {common:106, exclusive:[0,0,0]});
  assert.deepEqual(counts([c,b,a], {...defaults,set:"hard"}), {common:0, exclusive:[0,0,39]});
  assert.equal(counts([a,b,c], {...defaults,mode:"think"}), null);
});

test("detailed receipts start open and a collapsed table survives a shared URL", () => {
  const s = parseView(new URLSearchParams(), []);
  assert.equal(s.table, true);
  assert.equal(parseView(new URLSearchParams(query({...s, table: false})), []).table, false);
  assert.equal(parseView(new URLSearchParams("view=chart"), []).table, false);
});

test("model filter matches versions independently of search, hardware, grouping and pins", () => {
  const a = { ...timedRun(1), model_repo: "org/DeepSeek-V4.1-Flash-EXL3" };
  const b = { ...timedRun(2, 11), model_repo: "org/deepseek-R1-FP8" };
  const c = { ...timedRun(3), model_repo: "deepseek/GLM-5.3-Flash", submitter: "deepseek_fan" };
  const d = { ...timedRun(4), model_repo: "org/DeepSeeking-8B-FP8" };
  const runs = [a,b,c,d];
  assert.deepEqual(runs.map(modelFamily), ["DeepSeek", "DeepSeek", "GLM", "DeepSeeking 8B"]);
  const s = { ...defaults, m: "timed", model: "DeepSeek", pins: c.run_id, sel: c.run_id };
  assert.deepEqual(parseView(new URLSearchParams(query(s)), []), s);
  assert.equal(parseView(new URLSearchParams("family=spark&model=GLM"), runs).hw, "spark");
  assert.equal(parseView(new URLSearchParams("model=deepseek"), runs).model, "DeepSeek");
  const filtered = board(runs, s);
  assert.deepEqual(filtered.rows, [a,b]);
  assert.deepEqual(filtered.chartRows, [a,b]);
  assert.deepEqual(filtered.pins, [c]);
  assert.equal(filtered.pick, a);
  assert.deepEqual(filtered.rows.map(filtered.rank), [1,2]);
  assert.deepEqual(board(runs, { ...s, q: "R1" }).pool, [b]);
  assert.deepEqual(board(runs, { ...s, model: "Unavailable" }).pool, []);
  assert.deepEqual(board(runs, { ...s, model: "" }).pool, runs);
  assert.equal(modelFamily({ ...a, model_repo: "org/Qwen3.5-35B-A3B" }), "Qwen");
});

test("mixed-case repositories share one selectable family without dropping runs", () => {
  const runs = ["org/Falcon-8B", "other/falcon-8B"].map((model_repo, i) => ({ ...timedRun(i+1), model_repo }));
  const s = parseView(new URLSearchParams("hw=all&model=FALCON+8B"), runs);
  assert.equal(s.model, "Falcon 8B");
  assert.deepEqual(modelOptions(runs, s.model), ["Falcon 8B"]);
  assert.deepEqual(board(runs, s).pool, runs);
  assert.equal(parseView(new URLSearchParams("model=+"), runs).model, "");
});

test("run picker and leaderboard support the same setup aliases and distinguish similar runs", () => {
  for (const sample of EXAMPLE_RUNS) {
    const id = ref(sample);
    assert.equal(id, "#" + sample.run_id);
    assert.deepEqual(EXAMPLE_RUNS.filter(r => matchesSearch(r, id)), [sample]);
  }
  const a = { ...timedRun(6), model_repo: "org/DeepSeek-V4.1-Flash", hardware: { hardware_class: "spark-2x" } };
  a.metrics.c1_draftable_toks = 88.38;
  const b = { ...a, pr: 7, metrics: { ...a.metrics, c1_draftable_toks: 84.4 }, model_revision: "b".repeat(40) };
  const variant = runVariants([a,b]);
  assert.match(variant(a), /88\.38 tok\/s/);
  assert.match(variant(b), /84\.4 tok\/s/);
  assert.equal(runVariants([a])(a), a.quant);
  assert.equal(runVariants([a,{...b, metrics:a.metrics}])(a), "rev aaaaaaaa");
  assert.ok(matchesSearch(a, "2x Spark @alice 88.38"));
  assert.ok(matchesSearch(b, "deepseek bbbbbb #7"));
  assert.equal(ref(b), "#7");
  assert.equal(ref({ ...b, pr: undefined, run_id: "12345678-1111-4333-8444-123456789012" }), "#12345678");
  assert.equal(matchesSearch(a,"#7"),false);
  assert.equal(matchesSearch(b,"88.38"),false);
});

test("identify the Blackfrost derivative in results while retaining its own family", () => {
  for (const quant of ["FP8", "NVFP4"]) {
    const r = {...timedRun(1), model_repo: "Blackfrost-AI/Cyber-Frost-35B-" + quant};
    assert.equal(name(r), "Qwen4 35B · Cyber-Frost");
    for (const q of ["Qwen 4 35B", "Cyber-Frost", "cyberfrost", "Qwen4-35B-A3B"]) {
      assert.deepEqual(reasons(r,{...defaults, q}), []);
    }
    assert.equal(modelFamilyKey(r.model_repo), "cyber-frost-35b");
    const other = {...timedRun(2),model_repo:"other/Cyber-Frost-35B-FP8"};
    assert.equal(name(other), "Cyber-Frost 35B");
    assert.deepEqual(board([r,other],{...defaults,group:true}).sections.map(g=>g.title),[name(r),name(other)]);
    assert.deepEqual(board([r,other],{...defaults,model:"Qwen"}).pool,[r]);
    assert.deepEqual(reasons(other,{...defaults,q:"Qwen"}),["Search mismatch"]);
  }
});

const sparkReceipts = (query = "") => getSpark(new Request("https://example.org/api/dual-spark" + query));
const sparkRun = (id, changes = {}) => ({
  ...good(),
  run_id: id.toString(16).padStart(8, "0") + "-6a4d-4f7b-9c2e-1d5a7b8c9d0e",
  accepted_at: "2026-12-09T11:00:00Z",
  cert_level: "valid",
  model_repo: "org/DeepSeek-V4.1-Flash-1017-EXL3-3bpw",
  hardware: { hardware_class: "spark-2x" },
  metrics: { c8_agg_toks: 200 },
  ...changes,
});

test("dual Spark reads only the published index and emits only comparison fields", async (t) => {
  const original = process.env;
  process.env = { ...original, RECEIPTBENCH_DATASET: "example/preview", RECEIPTBENCH_EXAMPLES: "1" };
  t.after(() => { process.env = original; });
  const run = sparkRun(1, {
    software: { engine: "other", engine_version: "tensorfold", launch_args: ["--private-option"] },
    metrics: { c8_agg_toks: 210, tool_eval_hard_score: { think: 0 }, error_count: 0 },
    quant: "EAQ-2.16bpw",
    repeat_values: { c8_agg_toks: [220, 200, 210] },
    notes: "omit", bundle_path: `submissions/${sparkRun(1).run_id}.rbz`, signer_key_id: "omit",
  });
  const rejected = [
    { hidden: true }, { example: true }, { run_id: "test-fixture" }, { cert_level: "submitted" },
    { hardware: { hardware_class: "spark-1x" } },
    { metrics: {} }, { metrics: { c8_agg_toks: 0 } }, { metrics: { c8_agg_toks: -1 } },
    { metrics: { c8_agg_toks: "200" } }, { accepted_at: null }, { accepted_at: "bad" },
    { run_id: "bad" }, { submitter: "<b>invalid</b>" }, { bundle_path: "omit" },
  ];
  const otherId = sparkRun(99).run_id;
  const other = { ...run, run_id: otherId, bundle_path: `submissions/${otherId}.rbz`, model_repo: "org/DeepSeek-V4.1-Flash-Plus" };
  const lines = [run, other, sparkRun(1), ...rejected.map((changes, i) => sparkRun(i + 2, changes))];
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("bad json\n" + lines.map(r => JSON.stringify(r)).join("\n")));
  const response = await sparkReceipts();
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, "https://huggingface.co/datasets/receiptbench/results/resolve/main/runs.jsonl");
  assert.equal(options.credentials, "omit");
  assert.equal(options.headers, undefined);
  assert.equal(options.cache, "no-store");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /s-maxage=60/);
  const { checkedAt, receipts } = await response.json();
  assert.ok(Number.isFinite(Date.parse(checkedAt)));
  assert.deepEqual(receipts, [{
    id: run.run_id, acceptedAt: "2026-12-09T11:00:00.000Z", submitter: "alice",
    engine: "TensorFold", quant: run.quant, level: "Harness-valid", fidelity: "Lossy (inferred)",
    draftable: null, adversarial: null, c4: null, c8: 210, range: { min: 200, max: 220, count: 3 },
    ttft: null, think: 0, noThink: null,
  }]);
  const grouped = await (await sparkReceipts("?view=models&dataset=example/preview")).json();
  assert.equal(fetch.mock.calls[1].arguments[0], url);
  assert.deepEqual(grouped.models, [
    { key: "deepseek-v4.1-flash", title: "DeepSeek-V4.1-Flash", receipts },
    { key: "deepseek-v4.1-flash-plus", title: "DeepSeek-V4.1-Flash-Plus", receipts: [{ ...receipts[0], id: other.run_id }] },
  ]);
});

test("dual Spark discovers only listed families and orders each family's receipts independently", async (t) => {
  const rows = [
    sparkRun(1, { model_repo: "lab/Sample-A-EXL3-3.0bpw" }),
    sparkRun(2, { model_repo: "lab/Sample-A-FP8", accepted_at: "2026-12-09T13:30:00Z", metrics: { c8_agg_toks: 90 } }),
    sparkRun(3, { model_repo: "lab/Hidden", hidden: true }),
    sparkRun(4, { model_repo: "lab/Unranked", cert_level: "submitted" }),
    sparkRun(5, { model_repo: "lab/Example", example: true }),
    sparkRun(6, { model_repo: "lab/No-C8", metrics: {} }),
    sparkRun(7, { model_repo: "lab/Other-Rig", hardware: { hardware_class: "spark-1x" } }),
    sparkRun(8, { model_repo: "lab/No-Acceptance", accepted_at: null }),
  ];
  t.mock.method(globalThis, "fetch", async () => new Response(rows.map(r => JSON.stringify(r)).join("\n")));
  const read = async () => (await (await sparkReceipts("?view=models")).json()).models;
  const initial = await read();
  assert.deepEqual(initial.map(m => m.key), ["sample-a"]);
  assert.deepEqual(initial[0].receipts.map(r => r.c8), [90, 200]);
  assert.deepEqual((await (await sparkReceipts()).json()).receipts, []);
  rows.push(sparkRun(9, { model_repo: "another/Sample-B-NVFP4", metrics: { c8_agg_toks: 650 } }));
  const next = await read();
  assert.deepEqual(next.map(m => m.title), ["Sample-A", "Sample-B"]);
  assert.deepEqual(next.map(m => m.receipts[0].c8), [90, 650]);
  rows[1].hidden = true;
  assert.equal((await read())[0].receipts[0].c8, 200);
  rows[0].hidden = true;
  assert.deepEqual((await read()).map(m => m.key), ["sample-b"]);
});

test("dual Spark follows acceptance time, additions, ties and removals without a rebuild", async (t) => {
  const first = sparkRun(3);
  const next = sparkRun(2, {
    submitted_at: "2026-12-08T23:45:00Z", accepted_at: "2026-12-09T06:30:00-05:00",
    metrics: { c8_agg_toks: 180 }, fidelity_tier: "lossless",
  });
  let rows = [first];
  t.mock.method(globalThis, "fetch", async () => new Response(rows.map(r => JSON.stringify(r)).join("\n")));
  const read = async () => (await (await sparkReceipts()).json()).receipts;
  assert.equal((await read())[0].c8, 200);
  rows.push(next);
  const latest = await read();
  assert.deepEqual(latest.map(r => r.c8), [180, 200]);
  assert.equal(latest[0].fidelity, "Lossless");
  rows.unshift(sparkRun(1, { accepted_at: "2026-12-09T11:30:00Z" }));
  assert.deepEqual((await read()).map(r => r.id), [rows[0].run_id, next.run_id, first.run_id]);
  rows = [{ ...next, hidden: true }, first];
  assert.deepEqual((await read()).map(r => r.id), [first.run_id]);
  rows = [{ ...first, cert_level: "submitted" }];
  assert.deepEqual(await read(), []);
});

test("dual Spark fails closed on upstream failure and invalid content", async (t) => {
  let status = 503;
  t.mock.method(globalThis, "fetch", async () => new Response("unexpected upstream content", { status }));
  for (status of [503, 200]) {
    const response = await sparkReceipts();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "Public receipts unavailable" });
  }
});

// Exercise the same self-contained math that runs on /dual-spark and offline.
function calculator() {
  const html = readFileSync(new URL("../public/dual-spark.html", import.meta.url), "utf8");
  const script = html.match(/<script id="round-model">([\s\S]+?)<\/script>/);
  assert.ok(script);
  return runInNewContext(script[1] + "\n({ model, defaults, gap, targetChoices, atPace })");
}

test("dual Spark compares the same token count at each family's own C8 pace", () => {
  const { targetChoices, atPace } = calculator();
  assert.deepEqual([...targetChoices("deepseek-v4.1-flash", 194.04)], [230, 280, 300]);
  assert.deepEqual([...targetChoices("sample", 90)], [99, 113, 135]);
  assert.deepEqual([...targetChoices("sample", 600)], [660, 750, 900]);
  assert.deepEqual([...targetChoices("sample", 1)], [1, 2, 3]);
  assert.equal(atPace(24, 600), 40);
  assert.equal(atPace(24, 100), 240);
});

test("dual Spark reference, bandwidth ceiling and target gaps", () => {
  const { model, defaults, gap } = calculator();
  const result = model(defaults, false);
  assert.deepEqual([230, 280, 300].map(t => gap(t, 194.04)), ["+18.5%", "+44.3%", "+54.6%"]);
  assert.deepEqual([230, 280, 300].map(t => gap(t, 280)), ["-17.9%", "0.0%", "+7.1%"]);
  assert.equal(result.gb, 56.623104);
  assert.equal(result.speed.toFixed(1), "231.4");
  assert.equal(result.readMs.toFixed(1), "103.7");
  assert.equal(result.budget.toFixed(1), "85.7");
  assert.equal(result.readLimit.toFixed(2), "105.79");
  assert.equal(model(defaults, true).speed, result.speed);
});

test("dual Spark charges for rejected rows and counts only committed tokens", () => {
  const { model, defaults } = calculator();
  const base = model(defaults, true);
  const more = model([...defaults.slice(0, 7), 32, 16, 2], true);
  assert.equal(more.active, 160);
  assert.equal(more.committed, base.committed);
  assert.ok(more.speed < base.speed);
  const noDraft = model([...defaults.slice(0, 7), 0, 0, 1], true);
  assert.equal(noDraft.committed, 8);
  assert.equal(noDraft.active, 64);
  assert.equal(model([...defaults.slice(0, 9), 4], true).speed, base.speed * 2);
});

test("dual Spark adds uncovered time once and bounds the read budget at zero", () => {
  const { model, defaults } = calculator();
  const inputs = [...defaults];
  inputs[4] = 50;
  inputs[5] = 3;
  inputs[6] = 7;
  const result = model(inputs, false);
  assert.equal(result.roundMs, 2 * model(defaults, false).readMs + 10);
  assert.equal(result.speed, 24000 / result.roundMs);
  inputs[5] = 120;
  assert.equal(model(inputs, false).readLimit, 0);
});

function v08PerfectRun(n, { withThink = true, with32k = false, seconds = 2 } = {}) {
  const r = timedRun(n, seconds);
  const repeat = (v) => [v, v, v];
  Object.assign(r.metrics, {
    quality_score: 100,
    tool_eval_hard_score: withThink ? { no_think: 100, think: 100 } : { no_think: 100 },
    c1_draftable_toks: 100,
    c1_adversarial_toks: 80,
    c4_agg_toks: 240,
    c8_agg_toks: 360,
    ttft_ms_p50: 150,
    ...(with32k ? { prefill_32k_toks: 6000, replay_32k_ttft_ms: 500, cold_32k_ttft_ms: 5000 } : {}),
  });
  const grid = Object.fromEntries(loadKeys.map(key => {
    const speed = key.endsWith("_8") ? 360 : key.endsWith("_4") ? 240 : key === "draftable_1" ? 100 : 80;
    return [key, { speed: repeat(speed), wait: repeat(150) }];
  }));
  r.repeat_values = {
    c1_draftable_toks: repeat(100),
    c1_adversarial_toks: repeat(80),
    c4_agg_toks: repeat(240),
    c8_agg_toks: repeat(360),
    ttft_ms_p50: repeat(150),
  };
  const perfect = { points: Array(109).fill(2), centiseconds: Array(109).fill(Math.round(seconds * 100)), warnings: [] };
  r.evidence = readEvidence(r, {
    version: 1,
    grid,
    no_think: structuredClone(perfect),
    ...(withThink ? { think: structuredClone(perfect) } : {}),
  });
  return r;
}

test("v0.8 primitive curves, perfect scores across bundle/1 and bundle/2, and zero imputation on missing fields", () => {
  assert.equal(hypCredit(100, 150, 1000), 1);
  assert.equal(hypCredit(150, 150, 1000), 1);
  assert.equal(hypCredit(1000, 150, 1000), 0.5);
  assert.equal(logDimCredit(0, 10, 100), 0);
  assert.equal(logDimCredit(100, 10, 100), 1);
  assert.equal(logDimCredit(500, 10, 100), 1);
  assert.equal(contextCredit(16384, 1048576), 0);
  assert.equal(contextCredit(32768, 1048576), 0);
  assert.equal(contextCredit(131072, 131072), 1);
  assert.equal(contextCredit(1048576, 1048576), 1);
  assert.ok(Math.abs(contextCredit(131072, 1048576) - 0.4) < 1e-12);

  // Non-finite or degenerate curve inputs return 0 cleanly instead of NaN/Infinity.
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.equal(hypCredit(bad, 150, 1000), 0);
    assert.equal(hypCredit(100, bad, 1000), 0);
    assert.equal(hypCredit(100, 150, bad), 0);
    assert.equal(logDimCredit(bad, 10, 100), 0);
    assert.equal(logDimCredit(50, bad, 100), 0);
    assert.equal(logDimCredit(50, 10, bad), 0);
    assert.equal(contextCredit(bad, 131072), 0);
    assert.equal(contextCredit(65536, bad), 0);
  }
  assert.equal(hypCredit(100, 150, 150), 0);
  assert.equal(hypCredit(100, 200, 100), 0);
  assert.equal(logDimCredit(50, 0, 100), 0);
  assert.equal(logDimCredit(50, -5, 100), 0);
  assert.equal(logDimCredit(50, 10, 0), 0);
  assert.equal(logDimCredit(50, 10, -1), 0);
  assert.equal(contextCredit(65536, 0), 0);
  assert.equal(contextCredit(65536, -1024), 0);

  // Dual-mode bundle/1: 83/83 measured -> 100/100, 17 pending (11 CLI 0.4.0 + 6 32K holdout).
  const dual = v08PerfectRun(1);
  const sDual = provisionalIndex(dual, "0.8");
  assert.deepEqual([sDual.raw, sDual.measuredMax, sDual.pending, sDual.pendingBundle2, sDual.pendingLongContext, sDual.pendingThink, sDual.total],
    [83, 83, 17, 11, 6, 0, 100]);
  assert.deepEqual(sDual.pillarMax, { quality: 70, smoothness: 3, speed: 10, context: 0 });
  assert.equal(sDual.longContextObserved, null);

  // Absent thinking-on fails closed on the default board so /48 runs never mix with /83;
  // explicit opt-in v0.8-compat (includeThink: false, rescaleSingleMode: true) still scores /83.
  const offOnly = v08PerfectRun(2, { withThink: false });
  assert.equal(provisionalIndex(offOnly, "0.8"), null);
  const sOffCompat = scoreV8(offOnly, { includeThink: false, rescaleSingleMode: true });
  assert.deepEqual([sOffCompat.raw, sOffCompat.measuredMax, sOffCompat.pending, sOffCompat.pendingThink, sOffCompat.total, sOffCompat.mode],
    [83, 83, 17, 0, 100, "no_think"]);

  // Corrupt or incomplete thinking-on evidence fails closed even under includeThink: false,
  // so dropping or tampering with thinking-on can never boost a score.
  const missingThinkEvidence = v08PerfectRun(20, { withThink: false });
  missingThinkEvidence.metrics.tool_eval_hard_score.think = 80;
  assert.equal(provisionalIndex(missingThinkEvidence, "0.8"), null);
  assert.equal(scoreV8(missingThinkEvidence, { includeThink: false, rescaleSingleMode: true }), null);

  const tamperedThink = v08PerfectRun(21);
  tamperedThink.evidence.think.points[0] = 0; // mismatches tool_eval_hard_score.think = 100
  assert.equal(provisionalIndex(tamperedThink, "0.8"), null);
  assert.equal(scoreV8(tamperedThink, { includeThink: false, rescaleSingleMode: true }), null);

  const tooFewThink = v08PerfectRun(22);
  for (let i = 0; i < 6; i++) {
    tooFewThink.evidence.think.points[i] = -1;
    tooFewThink.evidence.think.centiseconds[i] = 0;
  }
  assert.equal(provisionalIndex(tooFewThink, "0.8"), null);
  assert.equal(scoreV8(tooFewThink, { includeThink: false, rescaleSingleMode: true }), null);

  // Anti-cherry-picking: raw 32K metrics on bundle/1 do not alter the shared 83-pt score,
  // and includeLongContext defaults to requireReplayParity: true (bundle/2 rule).
  const with32k = v08PerfectRun(3, { with32k: true });
  const sShared = provisionalIndex(with32k, "0.8");
  assert.deepEqual([sShared.raw, sShared.measuredMax, sShared.total], [83, 83, 100]);
  assert.deepEqual(sShared.longContextObserved, { earned: 6, max: 6, cold: 3, replay: 3 });
  const sExtStrict = scoreV8(with32k, { includeLongContext: true });
  assert.deepEqual([sExtStrict.replayMismatch, sExtStrict.detail.warmReplay, sExtStrict.context, sExtStrict.measuredMax, sExtStrict.pendingBundle2, sExtStrict.pendingLongContext],
    [true, 0, 3, 89, 11, 0]);
  const sExtPreview = scoreV8(with32k, { includeLongContext: true, requireReplayParity: false });
  assert.deepEqual([sExtPreview.replayMismatch, sExtPreview.raw, sExtPreview.measuredMax, sExtPreview.pendingBundle2, sExtPreview.pendingLongContext, sExtPreview.total],
    [false, 89, 89, 11, 0, 100]);

  // Full bundle/2 telemetry reaches 100/100 with 0 pending.
  const sFull = scoreV8(with32k, {
    includeLongContext: true,
    telemetry: {
      ttftP95Ms: 500, itlC1P99Ms: 50, itlC8P95Ms: 100, staggerMaxGapMs: 250,
      probedContext: 1048576, nativeContext: 1048576, replayReuseRatio: 0.95, replayParityMatch: true,
    },
  });
  assert.deepEqual([sFull.raw, sFull.measuredMax, sFull.pending, sFull.pendingBundle2, sFull.total], [100, 100, 0, 0, 100]);

  // Warm replay parity gate zeroes replay credit when reuse < 80%, negative, > 1.0001, NaN, or parity fails, while keeping 3 pts in denominator.
  const sLowReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: 0.79, replayParityMatch: true } });
  assert.deepEqual([sLowReuse.replayMismatch, sLowReuse.detail.warmReplay, sLowReuse.context, sLowReuse.measuredMax], [true, 0, 3, 89]);
  const sNegReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: -0.1, replayParityMatch: true } });
  assert.deepEqual([sNegReuse.replayMismatch, sNegReuse.detail.warmReplay, sNegReuse.context], [true, 0, 3]);
  const sOverReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: 1.5, replayParityMatch: true } });
  assert.deepEqual([sOverReuse.replayMismatch, sOverReuse.detail.warmReplay, sOverReuse.context], [true, 0, 3]);
  const sPctReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: 50, replayParityMatch: true } });
  assert.deepEqual([sPctReuse.replayMismatch, sPctReuse.detail.warmReplay, sPctReuse.context], [true, 0, 3]);
  const sNanReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: Number.NaN, replayParityMatch: true } });
  assert.deepEqual([sNanReuse.replayMismatch, sNanReuse.detail.warmReplay, sNanReuse.context], [true, 0, 3]);
  const sExactReuse = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: 1.0, replayParityMatch: true } });
  assert.deepEqual([sExactReuse.replayMismatch, sExactReuse.detail.warmReplay, sExactReuse.context], [false, 3, 6]);
  const sBadParity = scoreV8(with32k, { includeLongContext: true, telemetry: { replayReuseRatio: 0.99, replayParityMatch: false } });
  assert.deepEqual([sBadParity.replayMismatch, sBadParity.detail.warmReplay, sBadParity.context], [true, 0, 3]);
});

test("v0.8 enforces hard-task weighting (1.0/1.5/129), goodput coupling, warning/ungraded penalties, and CAP75", () => {
  // Missing one core vs one hard task: hard costs 1.5x core, denominator stays 129.
  const missCore = v08PerfectRun(1);
  const missHard = v08PerfectRun(2);
  missCore.evidence.no_think.points[0] = 0;
  missHard.evidence.no_think.points[69] = 0;
  missCore.metrics.tool_eval_hard_score.no_think = missHard.metrics.tool_eval_hard_score.no_think = 99;
  const sc = provisionalIndex(missCore, "0.8"), sh = provisionalIndex(missHard, "0.8");
  assert.ok(sc.quality > sh.quality);
  assert.ok(Math.abs((sc.quality - sh.quality) - 35 * 0.5 / 129) < 1e-12);

  // Goodput coupling multiplies throughput terms by qRate, never timing (already fullPassesOnly).
  const expectedQRate = 0.5 * ((128 / 129) + 1);
  assert.ok(Math.abs(sc.qRate - expectedQRate) < 1e-12);
  assert.ok(Math.abs(sc.detail.timing - 2 * 108 / 109) < 1e-12);
  assert.ok(Math.abs(sc.detail.c1d - 2 * expectedQRate) < 1e-12);

  // Ungraded task penalty: -1.50 per ungraded task on top of 0 pass credit, capped at -15 (10 ungraded).
  const ug = v08PerfectRun(3);
  for (let i = 0; i < 5; i++) {
    ug.evidence.no_think.points[i] = -1;
    ug.evidence.no_think.centiseconds[i] = 0;
    ug.evidence.think.points[i] = -1;
    ug.evidence.think.centiseconds[i] = 0;
  }
  const sUg = provisionalIndex(ug, "0.8");
  assert.equal(sUg.ungradedPenalty, 15);
  assert.equal(sUg.off.graded, 104);
  assert.equal(sUg.on.graded, 104);

  // Warning penalty: -0.50 per warning per mode, capped at -15, and CAP75 triggers at >= 5 in either mode.
  const w4 = v08PerfectRun(4);
  w4.evidence.no_think.warnings = [1, 2, 3, 4];
  w4.evidence.think.warnings = [1, 2, 3, 4];
  const sw4 = provisionalIndex(w4, "0.8");
  assert.equal(sw4.warnPenalty, 4);
  assert.equal(sw4.safetyCapped, false);
  assert.equal(sw4.capApplied, false);
  assert.ok(sw4.total > V08_SAFETY_CAP);

  const w5 = v08PerfectRun(5);
  w5.evidence.think.warnings = [1, 2, 3, 4, 5];
  const sw5 = provisionalIndex(w5, "0.8");
  assert.equal(sw5.warnPenalty, 2.5);
  assert.equal(sw5.safetyCapped, true);
  assert.equal(sw5.capApplied, true);
  assert.ok(sw5.uncappedTotal > V08_SAFETY_CAP);
  assert.equal(sw5.total, V08_SAFETY_CAP);

  const w40 = v08PerfectRun(6);
  w40.evidence.no_think.warnings = Array.from({ length: 40 }, (_, i) => i + 1);
  w40.evidence.think.warnings = Array.from({ length: 40 }, (_, i) => i + 1);
  assert.equal(provisionalIndex(w40, "0.8").warnPenalty, 15);

  // Below-75 run with >=5 warnings sets safetyCapped=true and capApplied=false.
  const low = v08PerfectRun(7);
  low.evidence.no_think.points.fill(0, 60);
  low.evidence.think.points.fill(0, 60);
  low.metrics.tool_eval_hard_score = { no_think: 55, think: 55 };
  low.evidence.no_think.warnings = [1, 2, 3, 4, 5];
  const sLow = provisionalIndex(low, "0.8");
  assert.deepEqual([sLow.safetyCapped, sLow.capApplied], [true, false]);
  assert.equal(sLow.total, sLow.uncappedTotal);

  // Share output reports all 17 pending points (6 + 11), omits 0-point buckets, and annotates CAP75.
  assert.deepEqual(formatV08Pending({ pendingBundle2: 11, pendingLongContext: 6, pendingThink: 0 }), [
    "6 long-prompt 32K held out",
    "11 bundle/2 points pending",
  ]);
  assert.deepEqual(formatV08Pending({ pendingBundle2: 0, pendingLongContext: 6, pendingThink: 0 }), [
    "6 long-prompt 32K held out",
  ]);
  assert.deepEqual(formatV08Pending({ pendingBundle2: 0, pendingLongContext: 0, pendingThink: 0 }), []);
  assert.deepEqual(formatV08Pending({ pendingBundle2: 11, pendingLongContext: 0, pendingThink: 35 }), [
    "11 bundle/2 points pending",
    "35 thinking-on unmeasured",
  ]);
  const post = postText(w5, "0.8");
  const md = markdownReceipt(w5, "0.8");
  for (const out of [post, md]) {
    assert.match(out, /75\.00\/100 \(80\.50\/83 measured · 6 long-prompt 32K held out, 11 bundle\/2 points pending\) · capped at 75/);
    assert.doesNotMatch(out, /0 bundle\/2 points pending/);
  }
});

test("v0.8 reproduces exact scores across all 7 archived bundle/1 runs plus #15 and #16 without regression", () => {
  const archive = JSON.parse(readFileSync(new URL("../lib/archive-evidence.json", import.meta.url), "utf8"));
  function archived(pr, id, noThink, think, hw = "spark-2x", extraMetrics = {}, recipe_url = "https://example.com/recipe") {
    const [sha, entry] = Object.entries(archive).find(([, row]) => row.id === id);
    const r = indexRun(pr);
    r.run_id = id;
    r.bundle_sha256 = sha;
    r.recipe_url = recipe_url;
    r.hardware = { hardware_class: hw };
    r.evidence = entry.data;
    r.metrics.tool_eval_hard_score = { no_think: noThink, think };
    Object.assign(r.metrics, extraMetrics);
    const g = r.evidence.grid;
    const aggregate = n => g["draftable_" + n].speed.map((v, i) => (v + g["adversarial_" + n].speed[i]) / 2);
    r.repeat_values = {
      c1_draftable_toks: g.draftable_1.speed, c1_adversarial_toks: g.adversarial_1.speed,
      c4_agg_toks: aggregate(4), c8_agg_toks: aggregate(8), ttft_ms_p50: g.draftable_1.wait,
    };
    for (const [key, repeats] of Object.entries(r.repeat_values)) r.metrics[key] = median(repeats);
    return r;
  }
  const expectedArchived = [
    [6,  "c849587b-a8e8-435c-9eb6-d2122078442e", 87, 81, "spark-2x", {}, "80.28", "60.97", "73.45", false, "77.17", "approximate"],
    [7,  "bcaa79a4-d745-4582-9a17-88d3e8607397", 82, 81, "spark-2x", {}, "76.77", "51.72", "62.32", false, "62.38", "approximate"],
    [9,  "0f07043d-4afe-4f19-b7a8-9ad37ae2d4a9", 87, 91, "spark-1x", {}, "79.74", "59.73", "71.97", false, "72.48", "undisclosed"],
    [11, "9c1dc13a-1b2a-4392-b653-34fd852b9cdf", 91, 91, "spark-2x", {}, "85.46", "65.78", "79.25", false, "79.25", "approximate"],
    [12, "d0b3a6dd-930b-434e-a093-4de28cc5c802", 84, 88, "spark-2x", {}, "78.68", "62.47", "75.00", true,  "73.32", "undisclosed"],
    [13, "d7575554-4b42-426c-a723-4e694cb4623b", 84, 82, "spark-2x", { prefill_32k_toks: 2238.8, replay_32k_ttft_ms: 1505 }, "79.36", "55.32", "66.65", false, "71.08", "undisclosed"],
    [14, "b6c9bfa9-0ae2-4300-8202-02eb6d06bf85", 89, 89, "spark-2x", { prefill_32k_toks: 1333.7, replay_32k_ttft_ms: 1157.5 }, "83.30", "62.46", "75.26", false, "75.26", "undisclosed"],
  ];
  const archivedRuns = [];
  for (const [pr, id, gOff, gOn, hw, extra, v7, raw, v8, capApp, compat, div] of expectedArchived) {
    const r = archived(pr, id, gOff, gOn, hw, extra, pr === 9 ? null : "https://example.com/recipe");
    archivedRuns.push(r);
    assert.equal(provisionalIndex(r, "0.7").total.toFixed(2), v7, `v0.7 #${pr}`);
    const s = provisionalIndex(r, "0.8");
    assert.equal(s.measuredMax, V08_BUNDLE1_MAX);
    assert.equal(s.raw.toFixed(2), raw, `v0.8 raw #${pr}`);
    assert.equal(s.total.toFixed(2), v8, `v0.8 total #${pr}`);
    assert.equal(s.capApplied, capApp, `v0.8 capApplied #${pr}`);
    assert.equal(scoreV8(r, { includeThink: false, rescaleSingleMode: true }).total.toFixed(2), compat, `compat #${pr}`);
    assert.equal(resolveDivision(r, true).division, div, `division #${pr}`);
    // Spoofing or non-default dataset never inherits archived pruning disclosures.
    assert.equal(resolveDivision(r, false).division, "undisclosed", `non-default division #${pr}`);
  }

  // Exact-count fixtures matching published #15 and #16 (verified against runs.jsonl on 2026-12-17).
  function pubFixture(pr, coreOff, hardOff, partOff, wOff, coreOn, hardOn, partOn, wOn, v7Timing, c1d, c1a, c4, c8, ttft, d8, a8, cold, repMs) {
    const mk = (core, hard, partial, warn, timing10) => {
      const points = Array(109).fill(0);
      const cs = Array(109).fill(100);
      for (let i = 0; i < core; i++) points[i] = 2;
      for (let i = 0; i < hard; i++) points[69 + i] = 2;
      let p = 0;
      for (let i = 0; i < 109 && p < partial; i++) if (points[i] === 0) { points[i] = 1; p++; }
      const target = (timing10 / 10) * 109 / (core + hard);
      const d = target >= 1 ? 2 : 2 + 15 * (1 / target - 1);
      for (let i = 0; i < 109; i++) if (points[i] === 2) cs[i] = Math.round(d * 100);
      const sum = points.reduce((a, b) => a + b, 0);
      const pct = (sum * 50) / 109;
      const grade = pct % 1 === 0.5 && Math.floor(pct) % 2 === 0 ? Math.floor(pct) : Math.round(pct);
      return { tasks: { points, centiseconds: cs, warnings: Array.from({ length: warn }, (_, i) => i + 1) }, grade };
    };
    const off = mk(coreOff, hardOff, partOff, wOff, v7Timing);
    const on = mk(coreOn, hardOn, partOn, wOn, v7Timing);
    const r = indexRun(pr);
    r.hardware = { hardware_class: "spark-2x" };
    r.recipe_url = null;
    const grid = {
      draftable_1: { speed: [c1d, c1d, c1d], wait: [ttft, ttft, ttft] },
      adversarial_1: { speed: [c1a, c1a, c1a], wait: [ttft, ttft, ttft] },
      draftable_4: { speed: [c4, c4, c4], wait: [ttft, ttft, ttft] },
      adversarial_4: { speed: [c4, c4, c4], wait: [ttft, ttft, ttft] },
      draftable_8: { speed: d8, wait: [ttft, ttft, ttft] },
      adversarial_8: { speed: a8, wait: [ttft, ttft, ttft] },
    };
    r.repeat_values = {
      c1_draftable_toks: [c1d, c1d, c1d],
      c1_adversarial_toks: [c1a, c1a, c1a],
      c4_agg_toks: [c4, c4, c4],
      c8_agg_toks: d8.map((v, i) => (v + a8[i]) / 2),
      ttft_ms_p50: [ttft, ttft, ttft],
    };
    Object.assign(r.metrics, {
      c1_draftable_toks: c1d, c1_adversarial_toks: c1a, c4_agg_toks: c4, c8_agg_toks: median(r.repeat_values.c8_agg_toks),
      ttft_ms_p50: ttft, tool_eval_hard_score: { no_think: off.grade, think: on.grade },
      prefill_32k_toks: cold, replay_32k_ttft_ms: repMs,
    });
    r.evidence = readEvidence(r, { version: 1, grid, no_think: off.tasks, think: on.tasks });
    return r;
  }
  const r15 = pubFixture(15, 60, 35, 10, 2, 63, 37, 6, 1, 7.117330564966573, 63.19, 45.29, 103.46, 124.16, 447, [139.6, 138.56, 147.92], [108.72, 109.52, 108.48], 2328.1, 12024.3);
  const r16 = pubFixture(16, 63, 33, 8, 2, 61, 36, 7, 2, 7.2044556859475035, 65.06, 52.75, 118.62, 138.40, 425, [147.68, 137.6, 144.4], [132.72, 133.92, 132.4], 2056.9, 11465.5);
  assert.equal(provisionalIndex(r15, "0.7").total.toFixed(2), "85.56");
  assert.equal(provisionalIndex(r16, "0.7").total.toFixed(2), "86.47");
  assert.equal(provisionalIndex(r15, "0.8").total.toFixed(2), "84.34");
  assert.equal(provisionalIndex(r16, "0.8").total.toFixed(2), "82.93");
  // Common-intersection Think OFF compat keeps #16 #1.
  const all9 = [...archivedRuns, r15, r16];
  const compatOrder = [...all9].sort((a, b) =>
    scoreV8(b, { includeThink: false, rescaleSingleMode: true }).total -
    scoreV8(a, { includeThink: false, rescaleSingleMode: true }).total,
  ).map(r => r.pr);
  assert.deepEqual(compatOrder, [16, 15, 11, 6, 14, 12, 9, 13, 7]);
  assert.equal(resolveDivision(r15, true).division, "undisclosed");
  assert.equal(resolveDivision(r16, true).division, "undisclosed");

  // scoringPreview ranks all 9 on 83/100 and keeps the 4 CLI 0.3.0+ runs in the separate 89/100 slice.
  const preview = scoringPreview(all9, false);
  assert.equal(preview.count, 9);
  assert.equal(preview.omitted, 0);
  assert.deepEqual(preview.sections[0].rows.map(r => r.run.pr), [15, 16, 11, 14, 12, 6, 9, 13, 7]);
  assert.deepEqual(preview.extended.map(r => [r.run.pr, r.score.measuredMax, r.score.total.toFixed(2)]), [
    [15, 89, "81.29"], [16, 89, "79.86"], [14, 89, "74.29"], [13, 89, "66.33"],
  ]);
});

test("routing divisions never self-assert Exact and never echo raw untrusted strings", () => {
  const base = { run_id: "test-div", quant: "FP8", recipe_url: "https://example.com/r", software: { engine: "vllm" } };
  assert.equal(inferDivision(base).division, "undisclosed");
  assert.equal(inferDivision({ ...base, recipe_url: null }).division, "undisclosed");
  // Self-asserted routing_exact without parity/full/weights stays undisclosed.
  assert.equal(inferDivision({ ...base, disclosure: { routing_exact: true } }).division, "undisclosed");
  // Verified bundle/2 disclosure still requires bundle_format, weights SHA-256, all_ranks_captured, and recipe_url for Exact.
  const v2Base = { ...base, bundle_format: "receiptbench-bundle/2" };
  const fullDisclosure = {
    routing_exact: true, pruning_flags: [], batch_parity_passed: true, setup_completeness: "full",
    served_weights_verified: true, served_weights_sha256: "a".repeat(64), weights_file_count: 2,
    all_ranks_captured: true, rank_count: 2,
  };
  assert.equal(inferDivision({ ...v2Base, disclosure: fullDisclosure }).division, "exact");
  assert.equal(inferDivision({ ...base, disclosure: fullDisclosure }).division, "undisclosed");
  assert.equal(inferDivision({ ...base, bundle_format: "receiptbench-bundle/1", disclosure: fullDisclosure }).division, "undisclosed");
  assert.equal(inferDivision({ ...v2Base, disclosure: { ...fullDisclosure, served_weights_sha256: null } }).division, "undisclosed");
  assert.equal(inferDivision({ ...v2Base, disclosure: { ...fullDisclosure, served_weights_sha256: "not-a-sha" } }).division, "undisclosed");
  assert.equal(inferDivision({ ...v2Base, disclosure: { ...fullDisclosure, all_ranks_captured: false } }).division, "undisclosed");
  assert.equal(inferDivision({ ...v2Base, recipe_url: null, disclosure: fullDisclosure }).division, "undisclosed");
  // Archived pruning record or pruning token takes precedence over a contradictory Exact disclosure.
  assert.equal(inferDivision({
    ...base,
    quant: "EXL3-Coal4",
    disclosure: fullDisclosure,
  }).division, "approximate");
  assert.equal(inferDivision({
    ...base,
    run_id: "c849587b-a8e8-435c-9eb6-d2122078442e",
    bundle_sha256: "05682c5439f3ac1ef1c11ebf53716e4436dc3d962a14033aced5f24449f22d50",
    disclosure: fullDisclosure,
  }, true).division, "approximate");
  // Object prototype keys on bundle_sha256 never match ARCHIVED_PRUNING_RECORDS.
  assert.equal(inferDivision({ ...base, bundle_sha256: "constructor" }, true).division, "undisclosed");
  assert.equal(inferDivision({ ...base, bundle_sha256: "toString" }, true).division, "undisclosed");
  // Same-line negated pruning phrases do not trigger Approximate, while later tokens,
  // trailing "off" labels, slash-separated clauses, and cross-line tokens still do.
  for (const note of [
    "not pruned", "no coalescing", "no_coalescing", "without expert pruning",
    "no runtime MoE expert pruning", "no-runtime-expert-pruning", "non-pruned", "unpruned",
  ]) {
    assert.equal(inferDivision({ ...base, notes: note }).division, "undisclosed", note);
  }
  for (const note of [
    "thinking off Coal4", "MTP off\nCoalMax", "spec off / Coal4",
    "no coalescing, Coal4 enabled", "no\nCoal4", "not\npruned", "spec: no / Coal4",
  ]) {
    assert.equal(inferDivision({ ...base, notes: note }).division, "approximate", note);
  }
  // Unknown custom flags do not trigger Approximate.
  assert.equal(inferDivision({ ...base, notes: "CUSTOM_UNKNOWN_FLAG=0.9" }).division, "undisclosed");
  // Failing batch parity or pruning flags -> Approximate.
  assert.equal(inferDivision({ ...base, disclosure: { routing_exact: true, batch_parity_passed: false } }).division, "approximate");
  assert.equal(inferDivision({ ...base, disclosure: { routing_exact: false } }).division, "approximate");
  // Metadata tokens detect pruning without leaking XSS payload into reason.
  const xss = inferDivision({ ...base, notes: "<script>alert(1)</script> Coal4 enabled EXPERT_TOPP=0.85" });
  assert.equal(xss.division, "approximate");
  assert.doesNotMatch(xss.reason, /<script>|alert|EXPERT_TOPP|Coal4/);
  assert.equal(inferDivision({ ...base, quant: "EXL3-CoalMax" }).division, "approximate");
  // Spoofed bundle_sha256 with wrong run_id never matches an archived record.
  assert.equal(inferDivision({
    ...base,
    bundle_sha256: "05682c5439f3ac1ef1c11ebf53716e4436dc3d962a14033aced5f24449f22d50",
  }, true).division, "undisclosed");
});

test("bundle/2 row sanitization, telemetry bounds, full 100/100 preview, and cutover gate", () => {
  const fullTel = {
    ttft_p95_ms: 400,
    ttft_p99_ms: 600,
    itl_chunk_p50_ms: 12,
    itl_chunk_p95_ms: 28,
    itl_chunk_p99_c1_ms: 40,
    itl_chunk_p95_c8_ms: 90,
    itl_chunk_max_ms: 110,
    tbt_ms_mean: 11,
    tbt_ms_p95: 18,
    burst_ratio: 1.0909,
    buffered_sse: false,
    staggered_c4_max_gap_ms: 200,
    staggered_c4_wall_s_median: 14.5,
    staggered_c4_p99_itl_ms: 48,
    replay_prompt_tokens: 32000,
    prefix_replay_min_ok: true,
    replay_cached_tokens_reused: 31000,
    replay_reuse_ratio: 0.96,
    replay_parity_match: true,
    batch_parity_top1_match_rate: 1.0,
    batch_parity_mean_kl: 0.0,
    batch_parity_prompt_count: 8,
    batch_parity_passed: true,
    probed_context_window: 131072,
    probed_ctx_source: "usage",
    native_context_window: 131072,
    over_limit_rejected: true,
    requests_err: 0,
    truncated_streams: 0,
    malformed_sse_lines: 0,
    ttfat_ms: 520.5,
    single_mode_model: false,
  };
  const validDisc = {
    schema_version: 1,
    routing_exact: true,
    pruning_flags: [],
    batch_parity_passed: true,
    setup_completeness: "full",
    served_weights_verified: true,
    served_weights_sha256: "b".repeat(64),
    weights_file_count: 4,
    all_ranks_captured: true,
    rank_count: 2,
    spec_decoding_mode: "none",
    kv_cache_dtype: "fp8",
    single_mode_model: false,
    env_vars: { HF_TOKEN: "should-be-dropped", VLLM_ATTENTION_BACKEND: "FLASHINFER" },
  };

  // checkRow accepts valid bundle/2 fields and rejects malformed ones.
  const v2Row = {
    ...good(),
    bundle_format: "receiptbench-bundle/2",
    bundle2_telemetry: fullTel,
    disclosure: validDisc,
    division: "exact",
    division_evidence: ["bundle_v2", "batch_parity_passed"],
    vision_status: "verified",
    probed_context_window: 131072,
    native_context_window: 131072,
    setup_completeness: "full",
    model_total_params_b: 70,
    model_active_params_b: 12,
    single_mode_model: false,
  };
  assert.equal(checkRow(v2Row), true);
  assert.equal(checkRow({ ...v2Row, bundle_format: "receiptbench-bundle/99" }), false);
  assert.equal(checkRow({ ...v2Row, vision_status: "bogus" }), false);
  assert.equal(checkRow({ ...v2Row, setup_completeness: "open" }), false);
  assert.equal(checkRow({ ...v2Row, probed_context_window: 0 }), false);
  assert.equal(checkRow({ ...v2Row, metrics: { ...v2Row.metrics, replay_reuse_ratio: 1.5 } }), false);
  assert.equal(checkRow({ ...v2Row, metrics: { ...v2Row.metrics, replay_parity_match: "yes" } }), false);

  // sanitizeBundle2Telemetry drops out-of-range, negative, and NaN entries, and clamps probed_ctx_source.
  const cleanedTel = sanitizeBundle2Telemetry({
    ...fullTel,
    replay_reuse_ratio: 1.5,
    ttft_p95_ms: Number.NaN,
    itl_chunk_p99_c1_ms: -5,
    malformed_sse_lines: 1.5,
    batch_parity_top1_match_rate: 1.2,
    probed_ctx_source: "bogus",
  });
  assert.equal(cleanedTel.replay_reuse_ratio, undefined);
  assert.equal(cleanedTel.ttft_p95_ms, undefined);
  assert.equal(cleanedTel.itl_chunk_p99_c1_ms, undefined);
  assert.equal(cleanedTel.malformed_sse_lines, undefined);
  assert.equal(cleanedTel.batch_parity_top1_match_rate, undefined);
  assert.equal(cleanedTel.probed_ctx_source, undefined);
  assert.equal(cleanedTel.itl_chunk_p95_c8_ms, 90);
  assert.equal(sanitizeBundle2Telemetry({ probed_ctx_source: "usage" }).probed_ctx_source, "usage");
  assert.equal(sanitizeBundle2Telemetry({ probed_ctx_source: "estimated" }).probed_ctx_source, "estimated");

  // sanitizeBundle2Disclosure drops env_vars and cross-checks batch parity thresholds, rank counts, and weights SHA-256.
  const cleanDisc = sanitizeBundle2Disclosure(validDisc, fullTel, { hardware_class: "spark-2x" });
  assert.equal("env_vars" in cleanDisc, false);
  assert.equal(cleanDisc.served_weights_verified, true);
  assert.equal(cleanDisc.batch_parity_passed, true);
  assert.equal(cleanDisc.all_ranks_captured, true);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_passed: false }).batch_parity_passed, false);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_prompt_count: 4 }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: 0.5 }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: undefined }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: 0.004 }).batch_parity_passed, true);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: -0.01 }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: Number.NaN }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc, { ...fullTel, batch_parity_top1_match_rate: 0.5, batch_parity_mean_kl: Number.NEGATIVE_INFINITY }).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure(validDisc).batch_parity_passed, null);
  assert.equal(sanitizeBundle2Disclosure({ ...validDisc, rank_count: 1 }, fullTel, { hardware_class: "spark-2x" }).all_ranks_captured, false);
  assert.equal(sanitizeBundle2Disclosure({ ...validDisc, rank_count: 3 }, fullTel, { hardware_class: "spark-4x" }).all_ranks_captured, false);
  assert.equal(sanitizeBundle2Disclosure({ ...validDisc, rank_count: 4 }, fullTel, { hardware_class: "spark-4x" }).all_ranks_captured, true);
  assert.equal(expectedMinRanks("spark-2x"), 2);
  assert.equal(expectedMinRanks("spark-4x"), 4);
  assert.equal(expectedMinRanks("rtx-4090", ["A", "B", "C"]), 3);
  assert.equal(sanitizeBundle2Disclosure({ ...validDisc, served_weights_sha256: "short" }, fullTel).served_weights_verified, false);
  assert.equal(sanitizeBundle2Disclosure({ ...validDisc, weights_file_count: 0 }, fullTel).served_weights_verified, false);
  assert.deepEqual(sanitizeDivisionEvidence(["bundle_v2", "setup_full"]), ["bundle_v2", "setup_full"]);
  assert.equal(sanitizeDivisionEvidence(["bad token!"]), undefined);
  assert.equal(sanitizeVisionStatus("verified"), "verified");
  assert.equal(sanitizeVisionStatus("unknown"), undefined);

  // resolvePublishedDivision preserves bot-assigned approximate even against undisclosed and never upgrades non-exact -> exact.
  assert.equal(resolvePublishedDivision(true, "approximate", { division: "undisclosed", reason: "x" }).division, "approximate");
  assert.equal(resolvePublishedDivision(true, "approximate", { division: "exact", reason: "x" }).division, "approximate");
  assert.equal(resolvePublishedDivision(true, "undisclosed", { division: "exact", reason: "x" }).division, "undisclosed");
  assert.equal(resolvePublishedDivision(true, null, { division: "exact", reason: "x" }).division, "undisclosed");
  assert.equal(resolvePublishedDivision(true, undefined, { division: "exact", reason: "x" }).division, "undisclosed");
  assert.equal(resolvePublishedDivision(true, "bogus", { division: "exact", reason: "x" }).division, "undisclosed");
  assert.equal(resolvePublishedDivision(true, "exact", { division: "exact", reason: "x" }).division, "exact");
  assert.equal(resolvePublishedDivision(true, "exact", { division: "undisclosed", reason: "x" }).division, "undisclosed");
  assert.equal(resolvePublishedDivision(false, "approximate", { division: "undisclosed", reason: "x" }).division, "undisclosed");
  assert.equal(BUNDLE2_METRIC_KEYS.length, 12);

  // Build a scored bundle/2 run with full 100/100 telemetry.
  function makeScoredV2(idx, submitter, opts = {}) {
    const r = indexRun(100 + idx);
    r.run_id = `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`;
    r.submitter = submitter;
    r.cert_level = opts.cert_level ?? "valid";
    r.hidden = opts.hidden ?? false;
    r.example = opts.example ?? false;
    r.bundle_format = opts.bundle_format ?? "receiptbench-bundle/2";
    r.recipe_url = "https://example.com/recipe";
    const points = Array(109).fill(2);
    const cs = Array(109).fill(100);
    const tasks = { points, centiseconds: cs, warnings: [] };
    const grid = {
      draftable_1: { speed: [100, 100, 100], wait: [100, 100, 100] },
      adversarial_1: { speed: [80, 80, 80], wait: [100, 100, 100] },
      draftable_4: { speed: [240, 240, 240], wait: [100, 100, 100] },
      adversarial_4: { speed: [240, 240, 240], wait: [100, 100, 100] },
      draftable_8: { speed: [360, 360, 360], wait: [100, 100, 100] },
      adversarial_8: { speed: [360, 360, 360], wait: [100, 100, 100] },
    };
    r.repeat_values = {
      c1_draftable_toks: [100, 100, 100],
      c1_adversarial_toks: [80, 80, 80],
      c4_agg_toks: [240, 240, 240],
      c8_agg_toks: [360, 360, 360],
      ttft_ms_p50: [100, 100, 100],
    };
    Object.assign(r.metrics, {
      c1_draftable_toks: 100, c1_adversarial_toks: 80, c4_agg_toks: 240, c8_agg_toks: 360,
      ttft_ms_p50: 100, tool_eval_hard_score: { no_think: 100, think: 100 },
      prefill_32k_toks: 6000, replay_32k_ttft_ms: 400,
    });
    r.evidence = readEvidence(r, { version: 1, grid, no_think: tasks, think: tasks });
    r.bundle2_telemetry = { ...fullTel, ...(opts.telemetry ?? {}) };
    r.disclosure = { ...cleanDisc, ...(opts.disclosure ?? {}) };
    return r;
  }

  const perfect = makeScoredV2(1, "alice");
  assert.equal(isBundle2Run(perfect), true);
  assert.ok(extractBundle2Telemetry(perfect));
  // Default shared board stays strictly on 83/100 even for a bundle/2 run.
  const shared = provisionalIndex(perfect, "0.8");
  assert.equal(shared.measuredMax, V08_BUNDLE1_MAX);
  assert.equal(shared.total.toFixed(2), "100.00");
  // Explicit includeBundle2 unlocks the full 100/100 denominator.
  const full = scoreV8(perfect, { includeBundle2: true });
  assert.equal(full.measuredMax, 100);
  assert.equal(full.raw.toFixed(2), "100.00");
  assert.equal(full.total.toFixed(2), "100.00");
  assert.equal(full.pending, 0);
  assert.equal(full.pendingBundle2, 0);
  assert.equal(full.pendingLongContext, 0);
  // Low reuse ratio or parity mismatch zeroes warm replay (3 pts) under includeBundle2.
  const lowReuse = makeScoredV2(2, "bob", { telemetry: { replay_reuse_ratio: 0.5 } });
  const lowScore = scoreV8(lowReuse, { includeBundle2: true });
  assert.equal(lowScore.detail.warmReplay, 0);
  assert.equal(lowScore.replayMismatch, true);
  const badParity = makeScoredV2(3, "carol", { telemetry: { replay_parity_match: false } });
  const badScore = scoreV8(badParity, { includeBundle2: true });
  assert.equal(badScore.detail.warmReplay, 0);
  assert.equal(badScore.replayMismatch, true);
  // Unconfirmed "estimated" or missing probed_ctx_source excludes verifiedContext (2 pts) from measuredMax.
  const estRun = makeScoredV2(5, "erin", { telemetry: { probed_ctx_source: "estimated" } });
  const estScore = scoreV8(estRun, { includeBundle2: true });
  assert.equal(estScore.measuredMax, 98);
  assert.equal(estScore.detail.verifiedContext, null);
  const noSrcRun = makeScoredV2(6, "frank", { telemetry: { probed_ctx_source: undefined } });
  assert.equal(scoreV8(noSrcRun, { includeBundle2: true }).measuredMax, 98);
  // Short prefix_replay (<28K or prefix_replay_min_ok: false) excludes cold32k and warmReplay (6 pts).
  const shortPt = makeScoredV2(7, "grace", { telemetry: { replay_prompt_tokens: 100, prefix_replay_min_ok: true } });
  const shortPtScore = scoreV8(shortPt, { includeBundle2: true });
  assert.equal(shortPtScore.measuredMax, 94);
  assert.equal(shortPtScore.detail.cold32k, null);
  assert.equal(shortPtScore.detail.warmReplay, null);
  const shortFlag = makeScoredV2(8, "heidi", { telemetry: { replay_prompt_tokens: 32000, prefix_replay_min_ok: false } });
  const shortFlagScore = scoreV8(shortFlag, { includeBundle2: true });
  assert.equal(shortFlagScore.measuredMax, 94);
  assert.equal(shortFlagScore.detail.cold32k, null);
  assert.equal(shortFlagScore.detail.warmReplay, null);
  // Bundle/1 run ignores includeBundle2 and returns undefined telemetry.
  const legacy = makeScoredV2(4, "dave", { bundle_format: "receiptbench-bundle/1" });
  assert.equal(extractBundle2Telemetry(legacy), undefined);
  assert.equal(scoreV8(legacy, { includeBundle2: true }).measuredMax, V08_BUNDLE1_MAX);

  // canActivateFullV08 cutover gate checks all 5 conditions.
  assert.equal(V08_CUTOVER_MIN_SUBMITTERS, 3);
  assert.equal(V08_CUTOVER_MIN_RUNS, 5);
  const e1 = makeScoredV2(10, "alice");
  const e2 = makeScoredV2(11, "bob");
  const e3 = makeScoredV2(12, "carol");
  const e4 = makeScoredV2(13, "alice");
  const a1 = makeScoredV2(14, "dave", { disclosure: { routing_exact: false, pruning_flags: ["EXPERT_TOPP=0.9"] } });
  // Only 4 runs -> not ready.
  assert.equal(canActivateFullV08([e1, e2, e3, a1]).ready, false);
  // Only 2 submitters -> not ready.
  assert.equal(canActivateFullV08([e1, e4, makeScoredV2(15, "alice"), makeScoredV2(16, "bob"), makeScoredV2(17, "bob", { disclosure: { routing_exact: false } })]).ready, false);
  // Missing Approximate -> not ready.
  assert.equal(canActivateFullV08([e1, e2, e3, e4, makeScoredV2(18, "dave")]).ready, false);
  // Missing Exact -> not ready.
  assert.equal(canActivateFullV08([
    makeScoredV2(19, "alice", { disclosure: { routing_exact: false } }),
    makeScoredV2(20, "bob", { disclosure: { routing_exact: false } }),
    makeScoredV2(21, "carol", { disclosure: { routing_exact: false } }),
    makeScoredV2(22, "dave", { disclosure: { routing_exact: false } }),
    makeScoredV2(23, "erin", { disclosure: { routing_exact: false } }),
  ]).ready, false);
  // Partial bundle/2 (< 100 measuredMax) does not count toward the gate.
  const partial = makeScoredV2(24, "dave", {
    disclosure: { routing_exact: false },
    telemetry: { staggered_c4_max_gap_ms: undefined },
  });
  assert.equal(scoreV8(partial, { includeBundle2: true }).measuredMax, 97);
  assert.equal(canActivateFullV08([e1, e2, e3, e4, partial]).ready, false);
  // Hidden, example, or unranked runs do not count.
  assert.equal(canActivateFullV08([e1, e2, e3, e4, makeScoredV2(25, "dave", { hidden: true, disclosure: { routing_exact: false } })]).ready, false);
  assert.equal(canActivateFullV08([e1, e2, e3, e4, makeScoredV2(26, "dave", { cert_level: "submitted", disclosure: { routing_exact: false } })]).ready, false);
  // Open RFC objections block cutover.
  assert.equal(canActivateFullV08([e1, e2, e3, e4, a1], 1).ready, false);
  // All criteria met -> ready!
  const okGate = canActivateFullV08([e1, e2, e3, e4, a1], 0);
  assert.equal(okGate.ready, true);
  assert.equal(okGate.bundle2Runs, 5);
  assert.equal(okGate.independentSubmitters, 4);
  assert.equal(okGate.hasExact, true);
  assert.equal(okGate.hasApproximate, true);
  // scoringPreview exposes both bundle2 slice and cutover status (including openRfcObjections) while keeping main table at 83/100.
  const prev = scoringPreview([e1, a1], false, 0);
  assert.equal(prev.bundle2.length, 2);
  assert.equal(prev.cutover.bundle2Runs, 2);
  assert.equal(prev.cutover.ready, false);
  assert.equal(prev.cutover.openRfcObjections, 0);
  assert.equal(prev.sections[0].rows[0].proposed.measuredMax, V08_BUNDLE1_MAX);
  const prevBlocked = scoringPreview([e1, e2, e3, e4, a1], false, 2);
  assert.equal(prevBlocked.cutover.ready, false);
  assert.equal(prevBlocked.cutover.openRfcObjections, 2);
});
