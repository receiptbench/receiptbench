// End-to-end hostile-dataset check (not part of CI: it builds the site). Run with: node tests/e2e-hostile.mjs
// A fake Hugging Face on 127.0.0.1 serves a runs.jsonl full of attacker rows. The site is built and started against it,
// then the pages are fetched and checked.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const PORT_HF = 18765;
const PORT_SITE = 18766;
const repo = path.resolve(import.meta.dirname, "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "rb-e2e-"));
const A = "3f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const B = "4a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const C = "5a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e";
const base = (id, extra = {}) => ({
  run_id: id, submitter: "alice", submitted_at: "2026-12-09T10:00:00+00:00", model_repo: "org/model-8B", model_revision: "a".repeat(40), quant: "FP8",
  cert_level: "valid", hardware: { hardware_class: "rtx-4090", gpus: ["RTX 4090"] }, software: { engine: "vllm", engine_version: "0.11", spec_decoding: "none", launch_args: [] },
  metrics: { c1_draftable_toks: 100, c4_agg_toks: 300, ttft_ms_p50: 120, quality_score: 70, repeats: 3, error_count: 0 }, ...extra,
});
const rows = [
  base(A, { notes: "<script>alert(1)<\/script>XSSNOTE", hardware: { hardware_class: "rtx-4090", gpus: ["RTX 4090"], cooling: "COOLINGXSS" }, software: { engine: "vllm", launch_args: ["<img src=x onerror=alert(1)>"] } }),
  base(B, { cert_level: "submitted", model_repo: "org/submitted-only" }),
  base(C, { hidden: true, model_repo: "org/hidden-one" }),
  base("6a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { submitted_at: 123, model_repo: "org/wrong-type" }),
  base("7a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { model_repo: "org/x; rm -rf /" }),
  base("8a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", { model_repo: "org/bad-verif", verifications: [{ verifier: "x", at: "nope", result: "pass" }] }),
  base(A, { model_repo: "org/DUPLICATE-HIJACK" }),
];
const body = rows.map((r) => JSON.stringify(r)).join("\n") + "\n" + "x".repeat(5 * 1024 * 1024) + "\n" + "{not json\n";
const hf = http.createServer((req, res) => {
  if (req.url === "/datasets/receiptbench/results/resolve/main/runs.jsonl") { res.writeHead(200, { "content-type": "text/plain" }); res.end(body); } else { res.writeHead(404); res.end(); }
}).listen(PORT_HF, "127.0.0.1");

try {
  spawnSync("rsync", ["-a", "--exclude", ".next", "--exclude", "node_modules", "--exclude", ".git", repo + "/", work + "/"], { stdio: "inherit" });
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(work, "node_modules"));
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
  const srv = spawn(process.execPath, [nextBin, "start", "-p", String(PORT_SITE)], { cwd: work, env, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 4000));
  const get = async (p) => { const r = await fetch("http://127.0.0.1:" + PORT_SITE + p); const buf = Buffer.from(await r.arrayBuffer()); return { status: r.status, text: buf.toString("utf8"), buf }; };
  try {
    const home = await get("/");
    assert.equal(home.status, 200);
    assert.ok(home.text.includes("model-8B"), "ranked row A shows on the homepage" + (process.env.DEBUG_E2E ? home.text.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1500) : ""));
    for (const bad of ["submitted-only", "hidden-one", "wrong-type", "rm -rf", "bad-verif", "DUPLICATE-HIJACK", "XSSNOTE", "COOLINGXSS"]) assert.ok(!home.text.includes(bad), "home must not contain " + bad);
    const runA = await get("/run/" + A);
    assert.equal(runA.status, 200);
    for (const bad of ["XSSNOTE", "COOLINGXSS", "DUPLICATE-HIJACK", "<img src=x onerror"]) assert.ok(!runA.text.includes(bad), "run page must not contain " + bad);
    const runB = await get("/run/" + B);
    assert.equal(runB.status, 200, "a Submitted run still has a page");
    assert.match(runB.text, /noindex/, "a Submitted run page is noindex");
    assert.ok(runB.text.includes("Submitted, not ranked yet"));
    assert.equal((await get("/run/" + C)).status, 404, "a hidden run has no page");
    for (const id of ["6a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", "7a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", "8a2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e"]) assert.equal((await get("/run/" + id)).status, 404, id);
    const cmp = await get("/compare?a=" + B + "&b=" + A);
    assert.ok(!cmp.text.includes("submitted-only"), "unranked runs are not offered in compare");
    const sm = await get("/sitemap.xml");
    assert.ok(sm.text.includes(A) && !sm.text.includes(B) && !sm.text.includes(C), "sitemap lists ranked runs only");
    const ogB = await get("/run/" + B + "/opengraph-image");
    const ogNone = await get("/run/00000000-0000-4000-8000-000000000000/opengraph-image");
    assert.equal(ogB.status, ogNone.status);
    assert.ok(ogB.buf.equals(ogNone.buf), "the share image of a Submitted run is the same as for an unknown run");
    console.log("e2e hostile dataset: all checks passed");
  } finally {
    srv.kill();
  }
} finally {
  hf.close();
  fs.rmSync(work, { recursive: true, force: true });
}
