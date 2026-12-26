import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { maxDeviationPct } from "@/lib/receipt-index";
import { loadKeys } from "@/lib/evidence";
import { ReceiptCompare, LegacyIndex } from "@/components/TaskEvidence";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Badge, DivisionBadge, ExampleTag, FidelityBadge } from "@/components/Badge";
import { Delta } from "@/components/Delta";
import { Icon, type IconName } from "@/components/Icon";
import { modelLabel, ref, runTitle } from "@/lib/board";
import { peer } from "@/lib/highlights";
import { ReceiptNav, ReceiptView } from "@/components/ReceiptView";
import { LocalRun } from "@/components/LocalRun";
import { CopyButton } from "@/components/CopyButton";
import { setupText } from "@/lib/local-run";
import { RunProofTabs } from "@/components/RunProofTabs";
import { VarianceChart } from "@/components/VarianceChart";
import ReceiptLoading from "@/components/ReceiptLoading";
import { Receipt } from "@/components/Receipt";
import { Tip } from "@/components/Tip";
import { markdownReceipt, postText } from "@/lib/share";
import { getRun, getRuns } from "@/lib/data";
import { day, modelName, num, recipeLabel, shortSha } from "@/lib/format";
import { resolveDivision } from "@/lib/divisions";
import { FIDELITY_META, computeDeltaNll, modelBaseFamily, resolveFidelity } from "@/lib/fidelity";
import { engineFullLabel, hardwareKey, hardwareLabel } from "@/lib/hardware";
import { LEVELS, independentChecks, isRanked } from "@/lib/levels";
import { frontierIds, indexBreakdown, overallScore, rankOverallWithTies, type RankTilt } from "@/lib/ranking";
import { datasetUrl, UVX } from "@/lib/site";
import { delta, range, reference, repeatRange, type Better } from "@/lib/stats";
import { MODEL_SOURCES, type Run } from "@/lib/types";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const run = await getRun((await params).id);
  if (!run) return { title: "Run not found", robots: { index: false } };
  const title = modelName(run) + " on " + hardwareLabel(run.hardware.hardware_class, run.hardware.gpus);
  if (run.example || !isRanked(run.cert_level)) return { title, robots: { index: false, follow: true } };
  const url = "/run/" + encodeURIComponent(run.run_id);
  const description = "Benchmark by @" + run.submitter + " · " + run.quant + ". See speed, tool results and signed evidence.";
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "ReceiptBench", title, description, url },
    twitter: { card: "summary_large_image", title, description, images: [url + "/opengraph-image"] },
  };
}

type Field =
  | "c1_draftable_toks"
  | "c1_adversarial_toks"
  | "c4_agg_toks"
  | "c8_agg_toks"
  | "prefill_32k_toks"
  | "replay_32k_ttft_ms"
  | "ttft_ms_p50"
  | "quality_score";
const HERO: { field: Field; label: string; unit: string; better: Better; digits: number; primary?: boolean }[] = [
  { field: "c1_draftable_toks", label: "C1 draftable", unit: "tok/s", better: "desc", digits: 1, primary: true },
  { field: "c1_adversarial_toks", label: "C1 adversarial", unit: "tok/s", better: "desc", digits: 1 },
  { field: "c4_agg_toks", label: "C4 aggregate", unit: "tok/s", better: "desc", digits: 1 },
  { field: "c8_agg_toks", label: "C8 aggregate", unit: "tok/s", better: "desc", digits: 1 },
  { field: "prefill_32k_toks", label: "Long prompt prefill", unit: "tok/s", better: "desc", digits: 0 },
  { field: "replay_32k_ttft_ms", label: "Long prompt replay", unit: "ms", better: "asc", digits: 0 },
  { field: "ttft_ms_p50", label: "TTFT p50", unit: "ms", better: "asc", digits: 0 },
  { field: "quality_score", label: "Tool-Eval Hard", unit: "/100", better: "desc", digits: 1 },
];

function HeroTile({ run, pool, t }: { run: Run; pool: Run[]; t: (typeof HERO)[number] }) {
  const v = run.metrics[t.field];
  const value = typeof v === "number" ? v : null;
  const ref = reference(run, pool, t.field);
  const d = delta(value, ref.value, t.better);
  const r = range(run, pool, t.field);
  const rr = repeatRange(run, t.field);
  const te = t.field === "quality_score" ? run.metrics.tool_eval_hard_score : null;
  const pos = (x: number) => {
    if (!r || r.max === r.min) return 50;
    const p = ((x - r.min) / (r.max - r.min)) * 100;
    return t.better === "asc" ? 100 - p : p;
  };
  const isV03Metric = t.field === "prefill_32k_toks" || t.field === "replay_32k_ttft_ms";
  return (
    <div className={"hero-tile overflow-hidden" + (t.primary ? " primary" : "")}>
      <dt className="text-sm font-semibold text-muted">{t.label}</dt>
      <dd className="flex flex-col gap-2">
        {value === null ? (
          <span className="font-mono text-base font-medium text-muted">not recorded</span>
        ) : (
          <span className="hero-num num">
            {num(value, t.digits)}
            <span className="ml-1 text-sm font-normal text-muted">{t.unit}</span>
          </span>
        )}
        {te && (typeof te.think === "number" || typeof te.no_think === "number") ? (
          <span className="font-mono text-xs text-muted">
            {typeof te.think === "number" ? `Think ${num(te.think, 1)}` : null}
            {typeof te.think === "number" && typeof te.no_think === "number" ? " · " : null}
            {typeof te.no_think === "number" ? `No-think ${num(te.no_think, 1)}` : null}
          </span>
        ) : null}
        {t.field === "prefill_32k_toks" && typeof run.metrics.cold_32k_ttft_ms === "number" ? (
          <span className="font-mono text-xs text-muted">First wait {num(run.metrics.cold_32k_ttft_ms, 0)} ms</span>
        ) : null}
        {t.field === "replay_32k_ttft_ms" && typeof run.metrics.replay_32k_speedup_x === "number" ? (
          <span className="font-mono text-xs text-muted">{num(run.metrics.replay_32k_speedup_x, 1)}x vs first</span>
        ) : null}
        {value !== null ? (
          <Delta d={d} label={ref.label} />
        ) : isV03Metric ? (
          <span className="text-xs text-muted">Captured on CLI v0.3+ (&gt;=34K ctx)</span>
        ) : null}
        {rr && value !== null ? <span className="text-xs text-muted">Repeats {num(rr.min, t.digits)} to {num(rr.max, t.digits)}</span> : null}
        {r && value !== null ? (
          <span className="block">
            <span className="range" aria-hidden="true">
              {ref.value != null ? <span className="range-ref" style={{ left: pos(ref.value) + "%" }} /> : null}
              <span className="range-dot" style={{ left: pos(value) + "%" }} />
            </span>
            <span className="mt-1 flex justify-between text-xs text-muted">
              <span>{t.better === "asc" ? "slower" : "lower"}</span>
              <span>{t.better === "asc" ? "faster" : "higher"} <span aria-hidden="true">-&gt;</span></span>
            </span>
            <span className="sr-only">
              Range across runs: {num(r.min, t.digits)} to {num(r.max, t.digits)} {t.unit}.
            </span>
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function ModelSource({ run }: { run: Run }) {
  const lineage = run.model_lineage;
  const model = modelLabel(run);
  const hfUrl = "https://huggingface.co/" + run.model_repo + "/tree/" + run.model_revision;
  const declared = <p className="wrap-anywhere text-sm">
    Declared model · {run.example ? run.model_repo : <a href={hfUrl} className="prose-link">{run.model_repo}</a>} · revision {shortSha(run.model_revision, 12)}
  </p>;
  const recipe = model.source && <p className="text-sm">
    The <a className="prose-link" href={model.source}>published recipe</a> identifies this declared revision as {model.release}.
  </p>;
  if (!lineage) return <>{declared}{recipe}</>;

  const { status, release, base_model, evidence } = lineage;
  const badge = {
    verified: { text: "Verified", style: "bg-panel2 text-[color:var(--success)]" },
    detected: { text: "Detected", style: "bg-[var(--rb-soft)] text-gold" },
    unknown: { text: "Unknown", style: "bg-panel2 text-muted" },
  }[status];
  const explanation = status === "verified" ? "The source matches the declared revision."
    : status === "detected" ? "The source was inferred from the available evidence."
    : evidence.includes("conflict") ? "The sources disagree, so the release is unknown."
    : "There wasn’t enough evidence to identify the release or base model.";
  return (
    <section aria-labelledby="model-source" className="card space-y-2 wrap-anywhere text-sm">
      <h2 id="model-source" className="flex flex-wrap items-center gap-2 text-base font-semibold">
        Model source
        <span className={"badge text-xs " + badge.style}>{badge.text}</span>
        {release && <span className="font-mono text-sm">Release {release}</span>}
      </h2>
      {declared}
      {base_model && <p>Base model · {run.example ? base_model :
        <a className="prose-link" href={"https://huggingface.co/" + base_model}>{base_model}</a>}</p>}
      {recipe}
      {evidence.length > 0 && <p>Evidence · {evidence.map(token => MODEL_SOURCES[token]).join(" · ")}</p>}
      <p className="text-muted">
        {explanation} This label is separate from run certification and cannot prove which weights the server loaded.
      </p>
    </section>
  );
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const run = await getRun((await params).id);
  if (!run) notFound();
  // Resolve missing receipts before a loading boundary can stream a 200.
  return <Suspense fallback={<ReceiptLoading />}><RunDetails run={run} /></Suspense>;
}

async function RunDetails({run}: {run: Run}) {
  // Honor the requested scoring version on first paint, including old shared links.
  await connection();
  const all = await getRuns();
  const pool = all.filter((r) => isRanked(r.cert_level));
  const m = run.metrics;
  const hw = run.hardware;
  const sw = run.software;
  const bundleUrl = run.example
    ? null
    : datasetUrl().replace(/\/$/, "") + "/resolve/main/" + (run.bundle_path?.replace(/^\/+/, "") || "submissions/" + encodeURIComponent(run.run_id) + ".rbz");
  const ranked = isRanked(run.cert_level);

  const current = pool.filter(r => !r.latest_run_id);
  const onFrontier = ranked && current.length >= 2 && frontierIds(current).has(run.run_id);
  // Use the leaderboard's exact ranks in this hardware class, independent of a visitor's filters.

  const key = hardwareKey(run);
  const cohort = current.filter(r => hardwareKey(r) === key);
  // Send only score summaries to the preset switcher, never the entire pool.
  const scoreForPreset = (tilt: RankTilt) => {
    const breakdown = indexBreakdown(run, tilt, pool);
    if (!breakdown) return { breakdown, count: 0, rigCount: 0 };
    const overallPool = current
      .filter((r) => overallScore(r, tilt, pool) !== null)
      .sort((a, b) => overallScore(b, tilt, pool)! - overallScore(a, tilt, pool)!);
    const rig = overallPool.filter((r) => hardwareKey(r) === key);
    const rankOf = (rows: Run[]) => {
      const idx = rows.findIndex((r) => r.run_id === run.run_id);
      if (idx < 0) return undefined;
      return rankOverallWithTies(rows, tilt, pool)[idx];
    };
    const rankAll = overallPool.length > 1 ? rankOf(overallPool) : undefined;
    const rankRig = rig.length > 1 ? rankOf(rig) : undefined;
    return { breakdown, rankAll, rankRig, rigCount: rig.length, count: overallPool.length };
  };

  const independent = independentChecks(run);
  const independentPasses = independent.filter(v => v.result === "pass").length;

  const receiptJson = JSON.stringify(
    {
      run_id: run.run_id,
      cert_level: run.cert_level,
      submitter: run.submitter,
      submitted_at: run.submitted_at,
      spec_version: run.spec_version,
      harness_version: run.harness_version,
      cli_version: run.cli_version ?? null,
      ...(run.bundle_format === "receiptbench-bundle/2" ? {
        bundle_format: run.bundle_format,
        disclosure: run.disclosure ?? null,
        bundle2_telemetry: run.bundle2_telemetry ?? null,
        vision_status: run.vision_status ?? null,
        probed_context_window: run.probed_context_window ?? null,
        native_context_window: run.native_context_window ?? null,
        setup_completeness: run.setup_completeness ?? null,
        model_total_params_b: run.model_total_params_b ?? null,
        model_active_params_b: run.model_active_params_b ?? null,
      } : {}),
      signer_key_id: run.signer_key_id ?? null,
      bundle_sha256: run.bundle_sha256 ?? null,
      raw_sha256: run.raw_sha256 ?? null,
      harnesses: run.harnesses ?? null,
      model_repo: run.model_repo,
      model_revision: run.model_revision,
      model_lineage: run.model_lineage,
      quant: run.quant,
      fidelity_tier: run.fidelity_tier ?? null,
      hardware: run.hardware,
      software: {
        engine: sw.engine,
        engine_version: sw.engine_version ?? null,
        stack_hash: sw.stack_hash ?? null,
        spec_decoding: sw.spec_decoding ?? null,
      },
      metrics: run.metrics,
      evidence: run.evidence ?? null,
      repeat_values: run.repeat_values ?? null,
      thermal: run.thermal ?? null,
      verifications: run.verifications ?? [],
    },
    null,
    2,
  );
  const verifyCmd = bundleUrl
    ? `${UVX} receiptbench validate ${run.run_id}.rbz`
    : null;

  const grid=run.evidence?.grid;
  const repeats = grid ? loadKeys.map(key=>({
    name:key.replace("draftable_", "D").replace("adversarial_", "A"),
    values:grid[key].speed,unit:"tok/s",
  })) : [
    { name: "C1 draft", values: run.repeat_values?.c1_draftable_toks ?? [], unit: "tok/s" },
    { name: "C1 adv", values: run.repeat_values?.c1_adversarial_toks ?? [], unit: "tok/s" },
    { name: "C4 agg", values: run.repeat_values?.c4_agg_toks ?? [], unit: "tok/s" },
    { name: "C8 agg", values: run.repeat_values?.c8_agg_toks ?? [], unit: "tok/s" },
  ];

  const history: { who: string; when: string; what: string; icon: IconName; tone: string }[] = [
    ...independent.map((v) => ({ who: v.verifier, when: v.at, what: v.note ?? (v.result === "pass" ? "Re-ran it and matched within tolerance." : "Re-ran it and did not match."), icon: "user-check" as IconName, tone: v.result === "pass" ? "text-gold" : "text-red" })),
    ...(ranked
      ? [{ who: "ReceiptBench bot", when: run.accepted_at ?? run.submitted_at, what: "Automated validation accepted this receipt.", icon: "bot" as IconName, tone: "text-muted" }]
      : run.accepted_at
        ? [{ who: "ReceiptBench bot", when: run.accepted_at, what: (run.pr ? "Accepted pull request #" + run.pr : "Accepted this receipt") + " under the previous review policy.", icon: "bot" as IconName, tone: "text-muted" }]
        : []),
    { who: run.submitter, when: run.submitted_at, what: "Uploaded one signed bundle.", icon: "upload" as IconName, tone: "text-muted" },
  ];

  const te = m.tool_eval_hard_score;
  const fid = resolveFidelity(run);
  const division = resolveDivision(run);
  const base = modelBaseFamily(run.model_repo);
  const deltaNll = computeDeltaNll(run, pool);
  const draftRatio =
    typeof m.c1_draftable_toks === "number" && typeof m.c1_adversarial_toks === "number" && m.c1_adversarial_toks > 0
      ? num(m.c1_draftable_toks / m.c1_adversarial_toks, 2)
      : null;
  const nllDisplay = deltaNll
    ? deltaNll.isRef
      ? `${deltaNll.nll.toFixed(4)} (self-reference)`
      : `${deltaNll.nll.toFixed(4)} (Δ ${deltaNll.delta >= 0 ? "+" : ""}${deltaNll.delta.toFixed(4)})`
    : null;
  const replay32kDisplay =
    typeof m.replay_32k_ttft_ms === "number"
      ? `${num(m.replay_32k_ttft_ms, 0)} ms${typeof m.replay_32k_speedup_x === "number" ? ` (${num(m.replay_32k_speedup_x, 1)}x)` : ""}`
      : null;
  const extra: [string, string | null, string][] = [
    ["Tool-Eval (thinking on)", num(te?.think, 1), "/100"],
    ["Tool-Eval (thinking off)", num(te?.no_think, 1), "/100"],
    ["Fidelity tier", `${FIDELITY_META[fid.tier].label}${fid.inferred ? " (inferred)" : ""}`, ""],
    ["Routing division", division.meta.label, ""],
    ["Teacher-forced NLL (v1)", nllDisplay, deltaNll ? "nats" : ""],
    ["Long prompt prefill", num(m.prefill_32k_toks, 0), "tok/s"],
    ["Long prompt first wait", num(m.cold_32k_ttft_ms, 0), "ms"],
    ["Long prompt replay", replay32kDisplay, ""],
    ["Draftable / adversarial ratio", draftRatio, "x"],
    ["Repeats", num(m.repeats), ""],
    [run.bundle_format === "receiptbench-bundle/2" ? "Total errors" : "Request errors", num(m.error_count), ""],
    ...(run.bundle_format === "receiptbench-bundle/2" && run.bundle2_telemetry ? ([
      ["TTFT p95 (C4/C8 avg)", num(run.bundle2_telemetry.ttft_p95_ms, 1), "ms"],
      ["ITL chunk p99 (C1)", num(run.bundle2_telemetry.itl_chunk_p99_c1_ms, 1), "ms"],
      ["ITL chunk p95 (C8)", num(run.bundle2_telemetry.itl_chunk_p95_c8_ms, 1), "ms"],
      ["Staggered 4x16K max gap", num(run.bundle2_telemetry.staggered_c4_max_gap_ms, 1), "ms"],
      ["Burst ratio (ITL p50 / TBT)", num(run.bundle2_telemetry.burst_ratio, 2), "x"],
      ["Replay cache reuse", typeof run.bundle2_telemetry.replay_reuse_ratio === "number" ? (run.bundle2_telemetry.replay_reuse_ratio * 100).toFixed(1) + "%" : null, ""],
      ["Replay greedy parity", typeof run.bundle2_telemetry.replay_parity_match === "boolean" ? (run.bundle2_telemetry.replay_parity_match ? "Match" : "Mismatch") : null, ""],
      ["C8-vs-C1 batch parity", typeof run.bundle2_telemetry.batch_parity_top1_match_rate === "number" ? (run.bundle2_telemetry.batch_parity_top1_match_rate * 100).toFixed(2) + "%" : null, ""],
      ["Probed context window", run.bundle2_telemetry.probed_ctx_source === "usage" && typeof run.probed_context_window === "number" ? num(run.probed_context_window, 0) : null, "tokens"],
      ["Malformed SSE lines", num(run.bundle2_telemetry.malformed_sse_lines, 0), ""],
      ["TTFAT (thinking on)", num(run.bundle2_telemetry.ttfat_ms, 1), "ms"],
    ] as [string, string | null, string][]) : []),
  ];
  const rawHashes = Object.entries(run.raw_sha256 ?? {}).filter(([k]) => !k.startsWith("parsed:"));
  const declared: [string, string | null | undefined][] = [
    ["Parallelism", hw.parallelism],
    ["Interconnect", hw.interconnect],
    ["Cable", hw.cable],
    ["GPUs", hw.gpus?.join(", ")],
    ["Kernel", hw.kernel],
    ["Driver / CUDA", hw.driver_cuda],
    ["Clock cap", hw.clock_cap_mhz ? hw.clock_cap_mhz + " MHz" : "none"],
    ["Ambient temp (self-reported)", typeof hw.ambient_c === "number" ? `${hw.ambient_c} °C` : undefined],
    ["Wall power load (self-reported)", typeof hw.wall_watts === "number" ? `${hw.wall_watts} W` : undefined],
    ["Wall power idle (self-reported)", typeof hw.wall_watts_idle === "number" ? `${hw.wall_watts_idle} W` : undefined],
    ["Start state (self-reported)", hw.start_state ?? undefined],
    ["Stack hash", sw.stack_hash ? "sha256:" + shortSha(sw.stack_hash, 12) : undefined],
    ["Setup", run.recipe_url ? "See the contributor’s setup guide" : "Server instructions not supplied"],
    ["Draft model", run.draft_model_repo ? run.draft_model_repo + "@" + shortSha(run.draft_model_revision) : undefined],
    ["CLI version", run.cli_version],
    ["Bundle format", run.bundle_format],
    ["Spec version", run.spec_version],
    ["Harness version", run.harness_version],
  ];

  const setup = <LocalRun key={run.run_id} run={run} />;
  const evidence = (
    <div className="space-y-4">
      <ModelSource run={run} />
      <section aria-labelledby="metrics">
        <h2 id="metrics" className="sr-only">Key metrics</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {HERO.map((t) => <HeroTile key={t.field} run={run} pool={current} t={t} />)}
        </dl>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <Receipt run={run} />
          <section aria-labelledby="history" className="card">
            <h2 id="history" className="flex items-center gap-2 text-xl font-semibold">
              Who checked it
              <Tip label="Who checked it" text="A verifier must be a different account with a different key." />
            </h2>
            <ol className="mt-3 space-y-4">
              {history.map((e, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden="true" className={"flex w-6 shrink-0 justify-center pt-1 " + e.tone}><Icon name={e.icon} /></span>
                  <div>
                    <p><span className="font-semibold">{e.who}</span> <span className="text-sm text-muted">· {day(e.when)}</span></p>
                    <p className="text-sm text-muted">{e.what}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <section aria-labelledby="variance" className="card">
            <h2 id="variance" className="flex items-center gap-2 text-xl font-semibold">
              Repeat spread
              <Tip label="Repeat spread" text="Each dot shows how far a repeat is from the average. The shaded band is ±5%. Each workload must stay within ±10%." />
            </h2>
            <div className="mt-3">
              <p className="mb-3 text-sm text-muted">{grid?"D and A show draftable and adversarial throughput at 1, 4 and 8 streams.":"Summary series only. Shared averages can hide variation within a workload."} See task evidence for first-token waits.</p>
              <VarianceChart series={repeats} deviation={maxDeviationPct(grid)} />
            </div>
          </section>
          <section aria-labelledby="more" className="card">
            <h2 id="more" className="text-xl font-semibold">More metrics</h2>
            <table className="mt-3 w-full rb-facts">
              <caption className="sr-only">More metrics for this run</caption>
              <tbody>
                {extra.map(([k, v, u]) => (
                  <tr key={k}>
                    <th scope="row" className="td text-left font-normal text-muted">{k}</th>
                    <td className="td num text-right font-mono">{v === null ? <span className="text-muted">not recorded</span> : <>{v}{u ? <span className="ml-1 text-sm text-muted">{u}</span> : null}</>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="disclosure mt-3">
              <summary>Full hardware declaration</summary>
              <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
                {declared.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-sm text-muted">{k}</dt>
                    <dd className="break-all font-mono text-sm">{v}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {rawHashes.length ? (
              <details className="disclosure mt-3">
                <summary>Raw artifact SHA-256 hashes ({rawHashes.length})</summary>
                <dl className="mt-2 space-y-2">
                  {rawHashes.map(([file, sha]) => (
                    <div key={file} className="min-w-0">
                      <dt className="break-all font-mono text-xs text-muted">{file}</dt>
                      <dd className="break-all font-mono text-xs text-ink">{sha}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ) : null}
          </section>
        </div>
      </div>

      {run.thermal && run.thermal.series && run.thermal.series.length > 0 ? (
        <section aria-labelledby="heat-soak" className="card space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="heat-soak" className="flex items-center gap-2 text-xl font-semibold">
                Heat soak &amp; sustained performance
                <Tip
                  label="Heat soak"
                  text="Reconstructed from signed SparkLab telemetry and GPU snapshots. v0.8 scores repeat spread inside Smoothness & tail. Versions 0.7 and 0.6 report stability separately. Versions 0.5 and 0.4 score throughput variation. In v0.3, thermal slowdown halves the stability points."
                />
              </h2>
              <p className="mt-1 text-sm text-muted">
                {run.thermal.has_gpu_telemetry ? (
                  <>
                    {typeof run.thermal.before_temp_c === "number" ? `GPU temp before benchmark ${Math.round(run.thermal.before_temp_c)}°C` : null}
                    {typeof run.thermal.before_temp_c === "number" && typeof run.thermal.peak_temp_c === "number" ? " · " : null}
                    {typeof run.thermal.peak_temp_c === "number" ? `Peak ${Math.round(run.thermal.peak_temp_c)}°C` : null}
                    {(typeof run.thermal.before_temp_c === "number" || typeof run.thermal.peak_temp_c === "number") &&
                    (typeof run.thermal.before_power_w === "number" || typeof run.thermal.peak_power_w === "number")
                      ? " · "
                      : null}
                    {typeof run.thermal.before_power_w === "number" ? `Power before ${run.thermal.before_power_w.toFixed(1)} W` : null}
                    {typeof run.thermal.before_power_w === "number" && typeof run.thermal.peak_power_w === "number" ? " · " : null}
                    {typeof run.thermal.peak_power_w === "number" ? `Peak ${run.thermal.peak_power_w.toFixed(1)} W` : null}
                    {typeof run.thermal.min_sm_clock_mhz === "number" ? ` · Min SM ${Math.round(run.thermal.min_sm_clock_mhz)} MHz` : null}
                  </>
                ) : (
                  "Per-workload repeat drift and spread from signed SparkLab CSVs (GPU sensor telemetry unavailable on this host)."
                )}
              </p>
            </div>
            <span className="req-pill text-xs">
              {run.thermal.thermal_slowdown
                ? "Thermal slowdown seen"
                : run.thermal.throttle_malformed
                  ? "Throttle field unavailable"
                  : "No thermal slowdown recorded"}
            </span>
          </div>

          <div className="overflow-x-auto" role="region" aria-label="Thermal measurements" tabIndex={0}>
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Per-workload heat soak, temperature progression, drift, and repeat spread</caption>
              <thead>
                <tr>
                  <th scope="col" className="th text-left">Workload</th>
                  {run.thermal.has_gpu_telemetry ? <th scope="col" className="th text-right">Temp °C</th> : null}
                  {run.thermal.has_gpu_telemetry ? <th scope="col" className="th text-right">Sustained W</th> : null}
                  <th scope="col" className="th text-right">Drift</th>
                  <th scope="col" className="th text-right">Spread</th>
                </tr>
              </thead>
              <tbody className="num font-mono">
                {run.thermal.series.map((s) => {
                  const lbl = `${s.workload === "draftable" ? "Draft" : "Adv"} C${s.concurrency}`;
                  const tempProg =
                    s.temp_c_by_repeat && s.temp_c_by_repeat.length > 0
                      ? s.temp_c_by_repeat.map((t) => Math.round(t)).join(" -> ")
                      : "—";
                  const driftStr =
                    typeof s.drift_pct === "number"
                      ? `${s.drift_pct > 0 ? "+" : ""}${s.drift_pct.toFixed(1)}%`
                      : "—";
                  const spreadStr = typeof s.spread_pct === "number" ? `${s.spread_pct.toFixed(1)}%` : "—";
                  const overTight = typeof s.spread_pct === "number" && s.spread_pct > 5;
                  return (
                    <tr key={`${s.workload}-${s.concurrency}`}>
                      <th scope="row" className="td text-left font-sans font-medium text-ink">{lbl}</th>
                      {run.thermal?.has_gpu_telemetry ? <td className="td text-right">{tempProg}</td> : null}
                      {run.thermal?.has_gpu_telemetry ? (
                        <td className="td text-right">{typeof s.power_w_mean_max === "number" ? `${s.power_w_mean_max.toFixed(1)} W` : "—"}</td>
                      ) : null}
                      <td className="td text-right">{driftStr}</td>
                      <td className={"td text-right" + (overTight ? " font-semibold text-gold" : "")}>{spreadStr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Sampled GPU only · SparkLab measurements · Informational</span>
            {(typeof hw.ambient_c === "number" || typeof hw.wall_watts === "number" || hw.start_state) ? (
              <span>
                Self-reported:{" "}
                {[
                  hw.start_state ? `start ${hw.start_state}` : null,
                  typeof hw.ambient_c === "number" ? `ambient ${hw.ambient_c}°C` : null,
                  typeof hw.wall_watts === "number" ? `wall ${hw.wall_watts} W` : null,
                  typeof hw.wall_watts_idle === "number" ? `idle ${hw.wall_watts_idle} W` : null,
                ].filter(Boolean).join(" · ")}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      <Suspense fallback={null}><RunProofTabs
        receiptJson={receiptJson}
        messages={{
          "0.8": {markdown: markdownReceipt(run, "0.8"), post: postText(run, "0.8")},
          "0.7": {markdown: markdownReceipt(run, "0.7"), post: postText(run, "0.7")},
          "0.6": {markdown: markdownReceipt(run, "0.6"), post: postText(run, "0.6")},
          "0.5": {markdown: markdownReceipt(run, "0.5"), post: postText(run, "0.5")},
          "0.4": {markdown: markdownReceipt(run, "0.4"), post: postText(run, "0.4")},
        }}
        verifyCmd={verifyCmd}
        bundleUrl={bundleUrl}
      /></Suspense>

    </div>
  );
  return (
    <article className="rb-detail space-y-4">
      <Suspense fallback={<Link href="/">← Leaderboard</Link>}>
        <ReceiptNav r={run} options={Object.fromEntries(pool.map(r=>[r.run_id,
          runTitle(r)+" · "+r.quant+" · "+hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)+" · "+shortSha(r.model_revision,8)+" · "+ref(r)]))}/>
      </Suspense>

      <header className="grid gap-4 lg:grid-cols-12 lg:items-end">
        <div className="min-w-0 space-y-2 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-balance break-words text-[28px] font-bold tracking-tight lg:text-[34px]">{runTitle(run)}</h1>
            {base ? (
              <span
                className="rounded border border-line bg-panel2 px-2 py-0.5 font-mono text-xs text-muted"
                title={"Base model: " + base.baseModel}
              >
                {base.label}
              </span>
            ) : null}
            {run.example ? <ExampleTag /> : null}
          </div>
          <p className="text-sm text-muted">
            Submitted by{" "}
            <Link href={"/?submitter=" + encodeURIComponent(run.submitter)} className="prose-link font-mono font-medium text-ink">
              @{run.submitter}
            </Link>
            {independentPasses > 0 ? (
              <>
                {" "}
                <span className="inline-flex items-center rounded bg-panel2 px-1.5 py-0.5 font-mono text-xs font-medium text-gold">
                  +{independentPasses} verified
                </span>
              </>
            ) : null}{" "}
            · {hardwareLabel(hw.hardware_class, hw.gpus)} · {run.quant} · {day(run.submitted_at)}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-base">
            <FidelityBadge tier={fid.tier} inferred={fid.inferred} deltaNll={deltaNll} />
            <DivisionBadge info={division} />
            <Badge level={run.cert_level} />
            <Tip label={LEVELS[run.cert_level].label} text={LEVELS[run.cert_level].meaning} />
            {run.recipe_url ? (
              <a href={run.recipe_url} target="_blank" rel="noopener noreferrer" className="rb-link"
                aria-label={`Setup guide for ${recipeLabel(run.recipe_url)} (opens in a new tab)`}>
                Setup guide ↗
              </a>
            ) : !run.example && <span className="partial-setup">Partial setup</span>}
          </p>
        </div>
        <div className="rb-run-actions sm:justify-self-start lg:col-span-5 lg:justify-self-end">
          <a className="btn-primary" href="#setup">
            <Icon name="terminal" size={16} /> Run locally
          </a>
          <CopyButton text={setupText(run)} label="Copy setup" />
          {bundleUrl ? (
            <a href={bundleUrl} className="btn-secondary text-sm">
              <Icon name="download" size={16} />
              Download .rbz
            </a>
          ) : (
            <a className="btn-secondary" href={ranked ? "#evidence" : "#proof-h"}>Evidence</a>
          )}
          {ranked && <Suspense fallback={null}><ReceiptCompare r={run} available={pool.map(r => r.run_id)} /></Suspense>}
        </div>
      </header>

      {ranked ? (
        <Suspense fallback={<p>Loading measurements…</p>}>
          <ReceiptView
            r={run} bundleUrl={bundleUrl}
            peers={cohort.map(peer)}
            setup={setup} evidence={evidence}
            validation={<div className="card flex flex-wrap items-center justify-between gap-3 text-sm">
              <span>{engineFullLabel(sw.engine,sw.engine_version)} · {hw.parallelism || "Parallelism unknown"} · {run.quant}</span>
              <span>{independent.length ? independentPasses+" of "+independent.length+" independent checks matched" : "No independent reruns"} · <a href="#evidence" className="prose-link">See evidence</a></span>
            </div>}
            legacy={<Suspense fallback={null}><LegacyIndex run={run} hardware={hardwareLabel(hw.hardware_class, hw.gpus)} onFrontier={onFrontier}
              scores={{ balanced: scoreForPreset("balanced"), speed: scoreForPreset("speed"), quality: scoreForPreset("quality") }} /></Suspense>}
          />
        </Suspense>
      ) : <><p>Unranked receipt · No ReceiptIndex score.</p>{evidence}<div id="setup" tabIndex={-1}>{setup}</div></>}
    </article>
  );
}
