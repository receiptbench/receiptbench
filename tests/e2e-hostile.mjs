// End-to-end dataset and submission status check. Run with: node tests/e2e-hostile.mjs
// A fake Hugging Face on 127.0.0.1 serves a runs.jsonl full of attacker rows. The site is built and started against it,
// then the pages are fetched and checked.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { CLI_VERSION } from "../lib/site.ts";

const PORT_HF = 18765;
const PORT_SITE = 18766;
const repo = path.resolve(import.meta.dirname, "..");
// Webpack resolves entries through the node_modules link, which needs a same-volume relative path on Windows.
const scratch = path.parse(repo).root === path.parse(os.tmpdir()).root ? os.tmpdir() : path.join(repo, ".next");
fs.mkdirSync(scratch, { recursive: true });
const work = fs.mkdtempSync(path.join(scratch, "rb-e2e-"));
const A = "3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const B = "4a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const C = "5a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const D = "9a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const spoofed = "aa2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const base = (id, extra = {}) => ({
  run_id: id, submitter: "alice", submitted_at: "2026-12-09T10:00:00+00:00", model_repo: "org/model-8B", model_revision: "a".repeat(40), quant: "FP8",
  cert_level: "valid", hardware: { hardware_class: "rtx-4090", gpus: ["RTX 4090"] }, software: { engine: "vllm", engine_version: "0.11", spec_decoding: "none", launch_args: [] },
  metrics: { c1_draftable_toks: 100, c4_agg_toks: 300, ttft_ms_p50: 120, quality_score: 70, repeats: 3, error_count: 0 }, ...extra,
});
const rows = [
  base(A, { pr: 1, model_repo: "org/DeepSeek-V4.1-Flash-EXL3",
    inferred_division: "exact", division_reason: "SPOOFEDDIV",
    disclosure: { routing_exact: true, batch_parity_passed: true, setup_completeness: "full", served_weights_verified: true },
    model_lineage: { status: "verified", release: "1017", base_model: "upstream/DeepSeek-V4.1-Flash-1017", evidence: ["local_snapshot", "hf_base_model", "hub_verified"] },
    notes: "<script>alert(1)<\/script>XSSNOTE", hardware: { hardware_class: "rtx-4090", gpus: ["RTX 4090"], cooling: "COOLINGXSS" }, software: { engine: "vllm", launch_args: ["<img src=x onerror=alert(1)>"] } }),
  base(B, { pr: 2, cert_level: "submitted", model_repo: "org/submitted-only",
    model_lineage: { status: "unknown", release: null, base_model: null, evidence: ["conflict"] } }),
  base(C, { pr: 3, hidden: true, model_repo: "org/hidden-one" }),
  base(D, { cert_level: "submitted", model_repo: "org/Qwen3-30B-Thinking-2507-FP8",
    model_lineage: { status: "detected", release: "2507", base_model: null, evidence: ["repository"] } }),
  base(spoofed, { model_lineage: { status: "verified", release: "1214", base_model: null, evidence: ["user_confirmed"] } }),
  base("6a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { submitted_at: 123, model_repo: "org/wrong-type" }),
  base("7a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { model_repo: "org/x; rm -rf /" }),
  base("8a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { model_repo: "org/bad-verif", verifications: [{ verifier: "x", at: "nope", result: "pass" }] }),
  base(A, { model_repo: "org/DUPLICATE-HIJACK" }),
];
const body = rows.map((r) => JSON.stringify(r)).join("\n") + "\n" + "x".repeat(5 * 1024 * 1024) + "\n" + "{not json\n";
const prs = [1, 2, 3, 4].map((num) => ({
  num, isPullRequest: true, status: num === 4 ? "open" : "closed", title: `Submission ${num}`,
  createdAt: "2026-12-09T10:00:00Z", author: { name: "alice" },
}));
const discussions = "/api/datasets/receiptbench/results/discussions";
let failRuns = false;
const hf = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/datasets/receiptbench/results/resolve/main/runs.jsonl") {
    if (failRuns) res.writeHead(503).end();
    else res.writeHead(200, { "content-type": "text/plain" }).end(body);
  } else if (url.pathname === discussions) {
    const visible = url.searchParams.get("status") === "open" ? prs.filter((pr) => pr.status === "open") : prs.slice(0, 3);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ discussions: visible }));
  } else if (url.pathname === `${discussions}/5`) {
    res.writeHead(503).end();
  } else {
    const pr = prs.find((item) => url.pathname === `${discussions}/${item.num}`);
    if (pr) res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(pr));
    else res.writeHead(404).end();
  }
}).listen(PORT_HF, "127.0.0.1");

try {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: repo, encoding: "utf8" });
  for (const file of files.split("\0").filter(Boolean)) {
    const source = path.join(repo, file);
    const target = path.join(work, file);
    if (!fs.existsSync(source)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(work, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  const env = { ...process.env, RECEIPTBENCH_HF_BASE: "http://127.0.0.1:" + PORT_HF, RECEIPTBENCH_EXAMPLES: "", VERCEL_ENV: "" };
  const nextBin = path.join(repo, "node_modules/next/dist/bin/next");
  // Async on purpose: the fake Hub above lives in this process and must answer while the build prerenders.
  const build = await new Promise((resolve) => {
    const c = spawn(process.execPath, [nextBin, "build", "--webpack"], { cwd: work, env });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("close", (status) => resolve({ status, out }));
  });
  assert.equal(build.status, 0, build.out);
  const srv = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT_SITE)], { cwd: work, env });
  let serverLog = "";
  srv.stdout.on("data", (chunk) => (serverLog += chunk));
  srv.stderr.on("data", (chunk) => (serverLog += chunk));
  const stopped = new Promise((resolve) => srv.once("close", resolve));
  await new Promise((r) => setTimeout(r, 4000));
  const get = async (p) => { const r = await fetch("http://127.0.0.1:" + PORT_SITE + p); const buf = Buffer.from(await r.arrayBuffer()); return { status: r.status, text: buf.toString("utf8"), buf }; };
  try {
    const home = await get("/");
    assert.equal(home.status, 200);
    assert.ok(home.text.includes("Submit your run"));
    const metricKeys = html => Array.from(html.matchAll(/<td\b[^>]*\bdata-key="([^"]+)"/g), match => match[1]);
    const summaryKeys = ["rank", "cleanBoth", "correct", "first", "solo", "eight"];
    assert.deepEqual(metricKeys(home.text), summaryKeys);
    const cleanCell = home.text.match(/<td\b[^>]*\bdata-key="cleanBoth"[^>]*>([\s\S]*?)<\/td>/)?.[1];
    assert.ok(cleanCell?.includes("—"), "missing dual-mode evidence is unavailable, never zero");
    for (const [url, version] of [
      ["/", "0.8"], ["/?indexVersion=0.8", "0.8"], ["/?indexVersion=0.7", "0.7"],
      ["/?indexVersion=0.6", "0.6"], ["/?indexVersion=0.5", "0.5"], ["/?v=2&m=index", "0.4"],
    ]) {
      const page = url === "/" ? home : await get(url);
      const html = page.text.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--.*?-->/g, "");
      assert.ok(html.includes("Guide · v" + version), "expected scoring method v" + version + " at " + url);
      const scale = html.match(/<span class="result-scale">([^<]+)<\/span>/)?.[1];
      assert.ok(scale?.includes("ReceiptIndex v" + version));
      assert.equal(scale.includes("Provisional"), version !== "0.7");
      assert.ok(html.includes(version === "0.8" || version === "0.7" ? "out of 100" : "out of 90"));
      if (version === "0.8") {
        assert.ok(scale.includes("83/100 measured"));
        assert.ok(html.includes("Compare v0.7 vs v0.8"));
      }
      if (version === "0.7") assert.doesNotMatch(html, /long-prompt points (?:are )?pending|out of 90/i);
      assert.equal(html.includes("90 accuracy + 10 task speed"), version === "0.7");
      assert.equal(html.includes("80 accuracy + 10 task speed"), version === "0.6");
    }
    assert.ok(home.text.includes("Warnings unknown"), "missing task evidence must stay visible in Summary");
    assert.ok(home.text.includes("Undisclosed"), "v0.8 shows routing division pill on Summary");
    const comparison = await get("/scoring-preview");
    const cmpHtml = comparison.text.replace(/<!--.*?-->/g, "");
    assert.equal(comparison.status, 200);
    assert.match(comparison.text, /<title>Scoring comparison · ReceiptIndex v0\.8/);
    assert.ok(comparison.text.includes('rel="canonical" href="https://receiptbench.dev/scoring-preview"'));
    assert.ok(comparison.text.includes('href="/?m=index&amp;indexVersion=0.8&amp;hw=all"'));
    assert.ok(cmpHtml.includes("83 / 100"));
    assert.ok(cmpHtml.includes("11 / 100"));
    assert.match(comparison.text, /No published runs currently have the evidence/);
    assert.doesNotMatch(comparison.text, /XSSNOTE|hidden-one|DUPLICATE-HIJACK|COOLINGXSS/);
    const standard = await get("/standard");
    assert.equal(standard.status, 200);
    assert.ok(standard.text.includes('id="ranking"') && standard.text.includes('id="ranking-v07"'));
    assert.ok(standard.text.includes("ReceiptIndex v0.8"));
    const changelog = await get("/changelog");
    assert.equal(changelog.status, 200);
    assert.ok(changelog.text.includes("ReceiptIndex v0.8"));
    for (const version of ["0.8", "0.7", "0.6", "0.5", "0.4"]) {
      const page = await get("/?sel=" + A + "&indexVersion=" + version);
      const expanded = page.text.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--.*?-->/g, "")
        .match(/<tr class="result-expanded">([\s\S]*?)<\/tr>/)?.[1];
      assert.ok(expanded, "selected receipt must expand under v" + version);
      assert.ok(!expanded.includes("enntity.github.io/sparkmodelbench/"), "RTX runs have no Spark comparison link");
      assert.ok(expanded.includes("Scoring needs validated task times"), "missing evidence stays unscored");
      const actions = [...expanded.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
        .map(([, href, label]) => [new URL(href.replaceAll("&amp;", "&"), "https://receiptbench.dev"), label.replace(/<[^>]+>/g, "").trim()]);
      for (const [label, hash] of [["Full receipt", ""], ["Run locally", "#setup"]]) {
        const url = actions.find(([, text]) => text === label)?.[0];
        assert.equal(url?.pathname, "/run/" + A);
        assert.equal(url.searchParams.get("indexVersion"), version);
        assert.equal(url.hash, hash);
      }
      const taskOnly = version === "0.7" || version === "0.6";
      assert.equal(expanded.includes("Doesn’t affect score"), taskOnly);
      if (taskOnly) {
        const measurements = expanded.match(/<dl>([\s\S]*?)<\/dl>/)?.[1];
        assert.ok(measurements?.includes("First token"));
        const values = [...measurements.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map(([, value]) => value.replace(/<[^>]+>/g, "").trim());
        assert.deepEqual(values, ["120 ms", "—", "—"], "missing throughput and deviation must not appear as zero");
      }
    }
    const full = await get("/?full=1");
    assert.equal(full.status, 200);
    assert.deepEqual(metricKeys(full.text), [...summaryKeys, "hard", "met", "replay", "warnings"]);
    assert.ok(!full.text.includes("submitted-only") && !full.text.includes("hidden-one"));
    assert.ok(home.text.includes('href="https://huggingface.co/receiptbench"'));
    assert.match(home.text, /<link rel="canonical" href="https:\/\/receiptbench\.dev\/?"\/>/);
    assert.ok(home.text.includes("DeepSeek-V4.1 Flash"), "ranked row A shows on the homepage" + (process.env.DEBUG_E2E ? home.text.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1500) : ""));
    for (const bad of ["submitted-only", "hidden-one", "wrong-type", "rm -rf", "bad-verif", "DUPLICATE-HIJACK", "XSSNOTE", "COOLINGXSS", "SPOOFEDDIV", "Exact (Unpruned)"]) assert.ok(!home.text.includes(bad), "home must not contain " + bad);
    for (const mode of [home, full, await get("/?group=1")]) {
      const row = mode.text.match(/<button class="result-recipe"[^>]*>([\s\S]*?)<\/button>/)?.[1];
      assert.ok(row?.includes('class="result-release"'), "show the release directly on the recipe");
      assert.equal(row.replace(/<[^>]+>/g, "").match(/1017/g)?.length, 1, "render the release exactly once");
      assert.match(mode.text, /aria-label="Compare DeepSeek-V4\.1 Flash 1017 /);
    }
    const checkInstaller = (text) => {
      const pins = [...text.matchAll(/receiptbench\[hub\]==([0-9.]+)/g)].map(m => m[1]);
      assert.deepEqual([...new Set(pins)], [CLI_VERSION], "all commands must use the published CLI pin");
    };
    const agents = await get("/agents.md");
    assert.equal(agents.status, 200);
    checkInstaller(agents.text);
    assert.ok(agents.text.includes("receiptbench versions --json"));
    const runA = await get("/run/" + A);
    assert.equal(runA.status, 200);
    // The receipt renders the same scoring selector that View options opens on demand.
    const versions = ["0.8", "0.7", "0.6", "0.5", "0.4"];
    for (const version of versions) {
      const run = version === "0.8" ? runA : await get("/run/" + A + "?indexVersion=" + version);
      const selector = run.text.match(/<select\b[^>]*aria-label="Scoring version"[^>]*>([\s\S]*?)<\/select>/)?.[1];
      assert.ok(selector, "missing scoring selector on v" + version);
      const options = [...selector.matchAll(/<option\b[^>]*value="([^"]+)"[^>]*>([^<]*)<\/option>/g)];
      assert.deepEqual(options.map(([tag, value, label]) => [value, label, tag.includes(" selected")]),
        versions.map(v => [v, v === "0.8" ? "v0.8 · Current" : "v" + v, v === version]));
      const anchor = version === "0.8" ? "ranking" : "ranking-v" + version.replace(".", "");
      assert.ok(run.text.includes('href="/standard#' + anchor + '"'));
    }
    assert.ok(runA.text.includes("Undisclosed / Legacy"), "run detail page shows routing division");
    assert.ok(!runA.text.includes("SPOOFEDDIV") && !runA.text.includes("Exact (Unpruned)"), "spoofed division must be stripped");
    const receipt = "https://receiptbench.dev/run/" + A;
    assert.ok(runA.text.includes('rel="canonical" href="' + receipt + '"'));
    assert.ok(runA.text.includes('property="og:url" content="' + receipt + '"'));
    assert.ok(runA.text.includes('name="twitter:image" content="' + receipt + '/opengraph-image'));
    assert.ok(!runA.text.includes("Within the 10% limit"), "summary data cannot establish a pass");
    for (const bad of ["XSSNOTE", "COOLINGXSS", "DUPLICATE-HIJACK", "<img src=x onerror"]) assert.ok(!runA.text.includes(bad), "run page must not contain " + bad);
    const runB = await get("/run/" + B);
    assert.equal(runB.status, 200, "a Submitted run still has a page");
    const source = run => run.text.replace(/<!--.*?-->/g, "").match(/<section aria-labelledby="model-source"[^>]*>([\s\S]*?)<\/section>/)?.[1];
    assert.match(source(runA), />Verified<\/span>/);
    assert.match(source(runA), /href="https:\/\/huggingface.co\/upstream\/DeepSeek-V4.1-Flash-1017"/);
    assert.ok(source(runA).includes("Hugging Face revision check"));
    assert.ok(source(runA).includes("cannot prove which weights the server loaded"));
    assert.ok(runA.text.includes("Harness-valid"), "lineage does not change certification");
    assert.match(source(runB), />Unknown<\/span>/);
    assert.ok(source(runB).includes("sources disagree"));
    const runD = await get("/run/" + D);
    assert.match(source(runD), />Detected<\/span>/);
    assert.ok(source(runD).includes("Repository name"));
    assert.equal((await get("/run/" + spoofed)).status, 404, "an unsupported source claim must not be published");
    for (const run of [runA, runB]) {
      const html = run.text.replace(/<script[\s\S]*?<\/script>/g, "");
      checkInstaller(html);
      assert.ok(html.includes('href="#setup"'), "Run locally uses the same link across receipt types");
      assert.equal(html.match(/\bid="setup"/g)?.length, 1, "exactly one Setup destination");
      assert.ok(html.includes('id="run-setup"'), "keep the original unranked form anchor");
      for (const label of ["Copy setup", "Partial setup", "No upload", "Copy command", "Copy agent prompt"]) {
        assert.ok(html.includes(label), "local setup must include " + label);
      }
    }
    assert.ok(!runB.text.includes('rel="canonical"'), "no canonical for unranked data");
    assert.match(runB.text, /noindex/, "a Submitted run page is noindex");
    assert.equal((await get("/run/" + C)).status, 404, "a hidden run has no page");
    const status = await get("/submit");
    assert.equal(status.status, 200);
    checkInstaller(status.text.replace(/<script[\s\S]*?<\/script>/g, ""));
    for (const label of ["Listed on leaderboard", "Accepted · unranked", "Open · waiting for validation", "Closed · no public receipt"]) assert.ok(status.text.includes(label), label);
    assert.ok(status.text.includes(`/run/${A}`) && status.text.includes(`/run/${B}`));
    assert.ok(!status.text.includes(`/run/${C}`), "hidden receipts stay hidden in submission status");
    const lookup = await get("/submit?pr=1");
    assert.ok(lookup.text.includes("#1 Submission 1") && lookup.text.includes(`/run/${A}`));
    assert.ok(!lookup.text.includes("Submission 4"));
    assert.ok((await get("/submit?pr=5")).text.includes("Submission status is temporarily unavailable"));
    assert.ok((await get("/submit?pr=999")).text.includes("No pull request #999 was found"));
    failRuns = true;
    assert.ok((await get("/submit?pr=4")).text.includes("PR open · ranking status unavailable"));
    failRuns = false;
    for (const id of ["6a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", "7a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", "8a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e"]) assert.equal((await get("/run/" + id)).status, 404, id);
    const cmp = await get("/compare?a=" + B + "&b=" + A);
    assert.ok(!cmp.text.includes("submitted-only"), "unranked runs are not offered in compare");
    const sm = await get("/sitemap.xml");
    assert.ok(sm.text.includes("<loc>https://receiptbench.dev/dual-spark</loc>"));
    assert.ok(sm.text.includes(A) && !sm.text.includes(B) && !sm.text.includes(C), "sitemap lists ranked runs only");
    const ogB = await get("/run/" + B + "/opengraph-image");
    const ogNone = await get("/run/00000000-0000-4000-8000-000000000000/opengraph-image");
    assert.equal(ogB.status, ogNone.status);
    assert.ok(ogB.buf.equals(ogNone.buf), "the share image of a Submitted run is the same as for an unknown run");
    console.log("e2e hostile dataset: all checks passed");
  } catch (error) {
    console.error(serverLog);
    throw error;
  } finally {
    srv.kill();
    await stopped;
  }
} finally {
  hf.close();
  const target = fs.realpathSync(work);
  assert.equal(path.dirname(target), fs.realpathSync(scratch));
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 5 });
}
