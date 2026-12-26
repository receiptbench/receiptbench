// Browser checks run only on a hosted Linux runner. Use its ChromeDriver and the
// existing production build. All measurements and screenshots use synthetic runs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { loadKeys } from "../lib/evidence.ts";
import { HARNESSES } from "../lib/harnesses.ts";
import { checkRow } from "../lib/rowcheck.ts";

if (process.platform !== "linux" || process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  throw new Error("Leaderboard browser tests require a GitHub-hosted Linux runner.");
}

function fixture(pr, build, model = "DeepSeek-V4.1-Flash-1214") {
  const repeat = n => [n, n, n];
  const rates = { 1: 90 + pr, 4: 185, 8: 260 };
  const tasks = () => ({ points: Array(109).fill(2), centiseconds: Array(109).fill(450), warnings: [] });
  const think = tasks();
  if (pr === 1) {
    think.centiseconds.fill(1200, 0, 12);
    think.warnings = [109];
  } else {
    think.centiseconds.fill(600, 0, 10);
  }
  const row = {
    pr, run_id: pr + "f2b8c1e-6a4d-4f7b-9c2e-1d5a7b8c9d0e", cert_level: "valid",
    submitter: "tester", submitted_at: "2026-12-16T10:00:00Z",
    model_repo: "sample/" + model, model_revision: "a".repeat(40), quant: "EXL3",
    hardware: { hardware_class: "spark-2x", gpus: ["GB10", "GB10"] },
    software: { engine: "tensorfold", engine_version: build },
    harnesses: Object.fromEntries(HARNESSES.map(h => [h.name, { head: h.commit }])),
    metrics: {
      c1_draftable_toks: rates[1], c1_adversarial_toks: rates[1], c4_agg_toks: rates[4], c8_agg_toks: rates[8],
      ttft_ms_p50: 200, quality_score: 100, repeats: 3, error_count: 0,
      tool_eval_hard_score: { no_think: 100, think: 100 },
    },
    repeat_values: {
      c1_draftable_toks: repeat(rates[1]), c1_adversarial_toks: repeat(rates[1]), ttft_ms_p50: repeat(200),
      c4_agg_toks: repeat(rates[4]), c8_agg_toks: repeat(rates[8]),
    },
    evidence: {
      version: 1, no_think: tasks(), think: pr === 3 ? undefined : think,
      grid: Object.fromEntries(loadKeys.map(k => [k, { speed: repeat(rates[k.at(-1)]), wait: repeat(200) }])),
    },
  };
  if (pr === 1 || pr === 4) {
    // The faster old run must remain inspectable without winning a second place.
    row.bundle_format = "receiptbench-bundle/2";
    row.submitted_at = pr === 1 ? "2026-12-16T10:00:00Z" : "2026-12-14T10:00:00Z";
    row.recipe_url = "https://github.com/example/demo/tree/" + pr;
    row.software.launch_args = ["--fixture-config"];
    row.disclosure = {
      schema_version: 1, setup_completeness: "full", rank_count: 2, all_ranks_captured: true,
      served_weights_sha256: "b".repeat(64), weights_file_count: 2, served_weights_verified: true,
      routing_exact: true, pruning_flags: [], kv_cache_dtype: "fp8", spec_decoding_mode: "none",
    };
  }
  assert.ok(checkRow(row), "Invalid browser fixture " + pr);
  return row;
}

const rows = [
  fixture(1, "Example v1.1 (1ce28b96+0001..0202)"),
  fixture(2, "Example v1.2 (1ce28b96+0001..0220)"),
  fixture(3, "Example v2.0+spark.dual.experimental.20261220.rev." + "d18f29c037".repeat(4), "GLM-5.3-Flash"),
  fixture(4, "Example v1.0"),
];
const hub = createServer((req, res) => {
  if (req.url.endsWith("/runs.jsonl")) res.end(rows.map(r => JSON.stringify(r)).join("\n") + "\n");
  else res.writeHead(404).end();
});
const out = resolve("leaderboard-screens");
await mkdir(out, { recursive: true });
const site = "http://127.0.0.1:18768";
const driver = "http://127.0.0.1:9515";
let session;
async function until(check, label) {
  const end = Date.now() + 12_000;
  do {
    if (await check()) return;
    await delay(100);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + label);
}

async function command(path, body, method = body ? "POST" : "GET") {
  const url = driver + (session ? "/session/" + session : "") + path;
  const response = await fetch(url, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const { value } = await response.json();
  if (!response.ok) throw new Error(path + " " + value.message);
  return value;
}
const js = (script, ...args) => command("/execute/sync", { script, args });
const waitFor = expression => until(() => js("return " + expression), expression);
async function click(selector) {
  const el = await command("/element", { using: "css selector", value: selector });
  await command("/element/" + el["element-6066-11e4-a52e-4f735466cecf"] + "/click", {});
}
const capture = async name => writeFile(resolve(out, name + ".png"), Buffer.from(await command("/screenshot"), "base64"));
const viewport = width => command("/goog/cdp/execute", {
  cmd: "Emulation.setDeviceMetricsOverride", params: { width, height: 1024, mobile: width <= 600, deviceScaleFactor: 1 },
});
const fits = async width => {
  const [windowWidth, available, content] = await js("return [innerWidth, document.documentElement.clientWidth, document.documentElement.scrollWidth]");
  assert.equal(windowWidth, width, "Unexpected window width at " + width + "px");
  assert.ok(content <= available, "Horizontal overflow at " + width + "px: " + content + "px in " + available + "px");
};
const row = i => '.result-line[data-run="' + rows[i - 1].run_id + '"]';
const metric = i => row(i) + ' td[data-key="cleanBoth"]';
const header = '.result-grid thead [data-key="cleanBoth"] button';
const limit = '.rb-limit select';
const pick = i => row(i) + " input";
const number = selector => js("return document.querySelector(arguments[0]).innerText.trim().split('\\n').at(-1).trim()", selector);
const navigate = path => command("/url", { url: site + path });

await new Promise(resolve => hub.listen(18767, "127.0.0.1", resolve));
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "18768"], {
  stdio: "inherit", env: { ...process.env, RECEIPTBENCH_HF_BASE: "http://127.0.0.1:18767", RECEIPTBENCH_EXAMPLES: "", VERCEL_ENV: "" },
});
const chrome = spawn("chromedriver", ["--port=9515"], { stdio: "inherit" });
try {
  for (const url of [driver + "/status", site]) {
    await until(() => fetch(url).then(r => r.ok, () => false), url);
  }
  const created = await command("/session", { capabilities: { alwaysMatch: {
    browserName: "chrome",
    "goog:chromeOptions": {
      args: ["--headless=new", "--disable-dev-shm-usage", "--no-first-run"],
      prefs: { "download.default_directory": out, "download.prompt_for_download": false },
    },
  } } });
  session = created.sessionId;
  await viewport(1440);
  await navigate("/");
  await waitFor("document.querySelectorAll('.result-line').length === 3 && document.fonts.status === 'loaded'");
  await capture("desktop");
  await viewport(390);
  await fits(390);
  await capture("phone");
  await viewport(1440);
  assert.equal(await number(metric(1)), "96");
  assert.equal(await number(metric(2)), "109");
  assert.equal(await number(metric(3)), "—");
  assert.match(await js("return document.querySelector(arguments[0]).href", row(1) + " .result-notes a"), /mode=think.*#warnings$/);
  const rank = await number(row(1) + " td:nth-child(2)");
  assert.equal(await js("return document.querySelectorAll('.result-stub').length"), 2);
  assert.equal(await js("return document.documentElement.innerHTML.includes('--fixture-config')"), false);
  assert.equal(await js("return document.querySelector(arguments[0]).textContent", row(1) + " .build-count"), "2 runs");
  await click(".build-scope button:last-child");
  await waitFor("document.querySelectorAll('.result-line').length === 4 && location.search.includes('history=1')");
  assert.equal(await number(row(1) + " td:nth-child(2)"), rank);
  assert.ok(await js("return !!document.querySelector(arguments[0])", row(4) + '[data-earlier=true] .result-place'));
  assert.equal(await js("return document.querySelectorAll('.result-stub').length"), 2);
  await click(".build-scope button:first-child");
  await waitFor("document.querySelectorAll('.result-line').length === 3");
  for (const mode of ["think", "no_think"]) {
    await click(".result-options");
    await waitFor("document.querySelector('dialog[open] select')");
    await click('dialog[open] select[aria-label="Thinking mode for task columns"] option[value="' + mode + '"]');
    await click("dialog[open] button.primary");
    await waitFor("location.search.includes('mode=" + mode + "') && !document.querySelector('dialog[open]')");
    assert.equal(await number(row(3) + ' td[data-key="correct"]'), mode === "think" ? "—" : "109");
    assert.equal(await number(metric(1)), "96");
    assert.equal(await number(row(1) + " td:nth-child(2)"), rank);
  }
  await click(header);
  await waitFor("location.search.includes('order=cleanBoth')");
  await click(header);
  await waitFor("document.querySelector('.result-line').dataset.run === '" + rows[0].run_id + "'");
  await click(limit + ' option[value="5"]');
  await waitFor("location.search.includes('limit=5')");
  assert.equal(await number(metric(2)), "99");
  assert.equal(await number(row(1) + " td:nth-child(2)"), rank);
  await click('.overview-tools select[name="model"] option:nth-child(2)');
  await waitFor("document.querySelectorAll('.result-line').length === 2");
  await click(row(1) + " .result-recipe");
  await waitFor("document.querySelector('.result-clean')");
  assert.equal(await js("return document.querySelectorAll('.build-history li').length"), 2);
  assert.ok(await js("return document.querySelector('.build-history li:first-child [data-change]')?.textContent.startsWith('-')"));
  assert.deepEqual(await js("return [...document.querySelectorAll('.result-clean dd')].map(el => el.innerText)"),
    ["0", "0", "1", "12", "96"]);
  assert.equal(await js("return document.querySelector('.result-expanded a[rel=noreferrer]').href"),
    "https://enntity.github.io/sparkmodelbench/?view=leaderboard&tier=tp2&model=DeepSeek-V4.1-Flash");
  await capture("expanded");
  await click(row(1) + " .result-recipe");
  await waitFor("!document.querySelector('.result-expanded')");
  await click('.result-tools > .rb-switch button:nth-child(2)');
  await waitFor("document.querySelector('[data-summary=false]')");
  for (const width of [1440, 1100, 1024, 768, 661, 390, 320]) {
    await viewport(width);
    await fits(width);
    if (width === 1100 || width === 390) await capture("all-metrics-" + width);
  }
  await click(".result-tools > .rb-switch button:first-child");
  await waitFor("document.querySelector('[data-summary=true]')");
  await click(limit + ' option[value="0"]');
  await waitFor("location.search.includes('limit=0')");
  assert.equal(await number(metric(1)), "108");
  await click('.result-sort option[value="cleanBoth"]');
  await waitFor("document.querySelector('.result-line').dataset.run === '" + rows[1].run_id + "'");
  await click('.result-sort option[value="cleanBoth-reverse"]');
  await waitFor("document.querySelector('.result-line').dataset.run === '" + rows[0].run_id + "'");
  for (const width of [320, 768, 390]) {
    await viewport(width);
    await fits(width);
    assert.ok(await js(`
      const sort = document.querySelector('.result-sort').getBoundingClientRect();
      const guide = document.querySelector('.result-key button').getBoundingClientRect();
      return guide.top < sort.bottom && guide.bottom > sort.top;
    `), "Guide wrapped below the sort control at " + width + "px");
    await js("window.scrollTo(0, 0)");
    await capture("summary-" + width);
    await click(pick(1));
    await waitFor("document.querySelector('.rb-pins')");
    if (width !== 390) {
      await click(pick(1));
      await waitFor("!document.querySelector('.rb-pins')");
    }
  }
  await click(pick(2));
  await waitFor("document.querySelector('.rb-pins a.primary')?.innerText.includes('2')");
  await click(".rb-pins a.primary");
  await waitFor("location.pathname === '/compare' && document.body.innerText.includes('Clean passes')");
  await fits(390);
  await capture("compare-phone");
  await click('button[aria-label="Share or export"]');
  await waitFor("document.querySelector('dialog[open]')");
  await js("Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent.trim()==='JSON').click()");
  const json = resolve(out, "receiptbench.json");
  await until(() => readFile(json).then(() => true, () => false), "Compare JSON");
  const exported = JSON.parse(await readFile(json, "utf8")).derivedResults;
  assert.deepEqual(exported.map(r => r.overview.cleanPassesBothModes), [108, 109]);
  assert.ok(exported.every(r => r.overview.timeLimitSecondsPerMode === null && r.build.includes("Example")));
  await navigate("/?m=index&clean=1&mode=no_think");
  await waitFor("document.querySelector('.result-active')?.textContent.includes('Zero warnings · thinking off')");
  assert.ok(await js("return !!document.querySelector(arguments[0])", row(1)));
  await navigate("/?m=index&clean=1&mode=think");
  await waitFor("document.querySelector('.result-active')?.textContent.includes('Zero warnings · thinking on')");
  assert.equal(await js("return document.querySelector('.result-line').dataset.run"), rows[1].run_id);
  assert.equal(await js("return document.querySelectorAll('.result-line').length"), 1);
  await navigate("/?m=index&q=%234");
  await waitFor("document.querySelector('.result-line[data-earlier=true]')");
  await click(row(4) + " .result-recipe");
  await waitFor("document.querySelector('.build-history li[aria-current]')");
  for (const width of [390, 320]) {
    await viewport(width);
    await fits(width);
    await capture("history-" + width);
  }
  await click(".build-history .build-compare");
  await waitFor("location.pathname === '/compare' && document.querySelector('.rb-matrix')");
  assert.ok(await js("return location.search.includes(arguments[0]) && location.search.includes(arguments[1])", rows[0].run_id, rows[3].run_id));
  await navigate("/run/" + rows[3].run_id);
  await waitFor("document.querySelector('.build-notice a')");
  assert.ok(await js("return document.querySelector('.build-notice a').href.includes(arguments[0])", rows[0].run_id));
  await click(".build-notice a");
  await waitFor("location.pathname.endsWith('" + rows[0].run_id + "') && !document.querySelector('.build-notice')");
  console.log("Desktop and mobile leaderboard interactions passed.");
} catch (error) {
  if (session) await capture("failure").catch(() => {});
  throw error;
} finally {
  if (session) await command("", undefined, "DELETE").catch(() => {});
  chrome.kill();
  app.kill();
  hub.close();
}
