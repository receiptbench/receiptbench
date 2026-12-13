import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmit } from "@/components/AutoSubmit";
import { Badge, FidelityBadge } from "@/components/Badge";
import { CompareActions } from "@/components/CompareActions";
import { Delta } from "@/components/Delta";
import { Icon } from "@/components/Icon";
import { ModelLabel } from "@/components/ModelLabel";
import { getRuns } from "@/lib/data";
import { modelName, num } from "@/lib/format";
import { FIDELITY_META, resolveFidelity } from "@/lib/fidelity";
import { engineLabel, hardwareLabel } from "@/lib/hardware";
import { LEVELS, isRanked } from "@/lib/levels";
import { overallScore } from "@/lib/ranking";
import { SITE } from "@/lib/site";
import { delta } from "@/lib/stats";
import type { Run } from "@/lib/types";

export const metadata: Metadata = { title: "Compare runs" };
export const revalidate = 60;

type Metric = {
  id: string;
  label: string;
  short: string;
  get: (r: Run, pool?: Run[]) => number | null | undefined;
  digits?: number;
  better: "asc" | "desc";
  unit: string;
  hero?: boolean;
};

const METRICS: Metric[] = [
  { id: "overall", label: "ReceiptIndex (Balanced)", short: "Index", get: (r, pool) => overallScore(r, "balanced", pool), digits: 1, better: "desc", unit: "" },
  { id: "c1", label: "C1 decode", short: "C1 tok/s", get: (r) => r.metrics.c1_draftable_toks, better: "desc", unit: "tok/s", hero: true },
  { id: "c1_adv", label: "C1 adversarial", short: "C1 adv", get: (r) => r.metrics.c1_adversarial_toks, better: "desc", unit: "tok/s" },
  { id: "c4", label: "C4 aggregate estimate", short: "C4 tok/s", get: (r) => r.metrics.c4_agg_toks, better: "desc", unit: "tok/s", hero: true },
  { id: "c8", label: "C8 aggregate estimate", short: "C8 tok/s", get: (r) => r.metrics.c8_agg_toks, better: "desc", unit: "tok/s" },
  { id: "ttft", label: "TTFT p50", short: "TTFT ms", get: (r) => r.metrics.ttft_ms_p50, better: "asc", unit: "ms", hero: true },
  { id: "prefill_32k", label: "32K Prefill (cold)", short: "32K Prefill", get: (r) => r.metrics.prefill_32k_toks, better: "desc", unit: "tok/s" },
  { id: "replay_32k", label: "32K Replay TTFT", short: "32K Replay", get: (r) => r.metrics.replay_32k_ttft_ms, better: "asc", unit: "ms" },
  { id: "tool", label: "Tool-Eval Hard", short: "Tool-Eval", get: (r) => r.metrics.quality_score, digits: 1, better: "desc", unit: "pts", hero: true },
];

function fmt(v: number | null | undefined, d = 0, unit = "") {
  const s = num(v, d);
  if (s === null) return "not recorded";
  return unit ? `${s} ${unit}` : s;
}

function fmtContext(ctx: number | null | undefined) {
  if (!ctx) return "not recorded";
  return ctx >= 1024 ? `${Math.round(ctx / 1024)}k (${ctx.toLocaleString("en-US")})` : ctx.toLocaleString("en-US");
}

function buildMarkdownDiff(a: Run, b: Run, pool: Run[]) {
  const nameA = `${modelName(a)} (${a.quant})`;
  const nameB = `${modelName(b)} (${b.quant})`;
  const rigA = hardwareLabel(a.hardware.hardware_class, a.hardware.gpus);
  const rigB = hardwareLabel(b.hardware.hardware_class, b.hardware.gpus);

  const fidA = resolveFidelity(a);
  const fidB = resolveFidelity(b);
  const lines = [
    `### ReceiptBench Compare: ${nameA} vs ${nameB}`,
    "",
    `| Metric | Run A (${rigA}) | Run B (${rigB}) | B vs A |`,
    `| --- | ---: | ---: | ---: |`,
    `| Engine | ${engineLabel(a.software.engine, a.software.engine_version)} | ${engineLabel(b.software.engine, b.software.engine_version)} | ${engineLabel(a.software.engine, a.software.engine_version) === engineLabel(b.software.engine, b.software.engine_version) ? "same" : "diff"} |`,
    `| Quant | \`${a.quant}\` | \`${b.quant}\` | ${a.quant === b.quant ? "same" : "diff"} |`,
    `| Fidelity | ${FIDELITY_META[fidA.tier].label} | ${FIDELITY_META[fidB.tier].label} | ${fidA.tier === fidB.tier ? "same" : "diff"} |`,
    `| Context | ${fmtContext(a.context_window)} | ${fmtContext(b.context_window)} | ${(a.context_window ?? null) === (b.context_window ?? null) ? "same" : "diff"} |`,
  ];

  for (const m of METRICS) {
    const va = m.get(a, pool);
    const vb = m.get(b, pool);
    const d = typeof va === "number" && typeof vb === "number" ? delta(vb, va, m.better) : null;
    const abs = typeof va === "number" && typeof vb === "number" ? vb - va : null;
    const diffStr =
      abs === null
        ? "n/a"
        : `${abs > 0 ? "+" : ""}${abs.toFixed(m.digits ?? 0)}${m.unit ? " " + m.unit : ""}${d ? ` (${d.text})` : ""}`;
    lines.push(`| ${m.short} | ${fmt(va, m.digits, m.unit)} | ${fmt(vb, m.digits, m.unit)} | ${diffStr} |`);
  }

  lines.push(
    `| Cert | ${LEVELS[a.cert_level].label} | ${LEVELS[b.cert_level].label} | - |`,
    "",
    `Compare link: ${SITE.url}/compare?a=${encodeURIComponent(a.run_id)}&b=${encodeURIComponent(b.run_id)}`,
  );
  return lines.join("\n");
}

function RunSelect({ name, runs, value }: { name: "a" | "b"; runs: Run[]; value: string }) {
  return (
    <label className="block min-w-0 flex-1 text-xs font-semibold uppercase tracking-wider text-muted">
      {name === "a" ? "Run A (Baseline)" : "Run B (Challenger)"}
      <div className="relative mt-1.5">
        <select
          key={value}
          name={name}
          defaultValue={value}
          className="theme-select h-11 w-full appearance-none pr-9 font-normal normal-case tracking-normal"
        >
          <option value="">Choose a ranked run</option>
          {runs.map((r) => (
            <option key={r.run_id} value={r.run_id}>
              {`${r.model_repo} (${r.quant}) on ${hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)} · ${engineLabel(r.software.engine, r.software.engine_version)}`}
            </option>
          ))}
        </select>
        <Icon
          name="chevron-down"
          size={15}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
        />
      </div>
    </label>
  );
}

function Ne({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span className="ml-2 inline-flex text-gold" title="Different">
      <Icon name="not-equal" size={14} />
      <span className="sr-only">(different)</span>
    </span>
  );
}

function ReceiptRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="leader">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

export default async function Compare({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await searchParams;
  const all = await getRuns();
  // Strictly ranked runs only: unranked (Submitted) runs are never exposed on /compare
  const runs = all.filter((r) => isRanked(r.cert_level));
  const unranked = [sp.a, sp.b].filter((id) => id && all.some((r) => r.run_id === id) && !runs.some((r) => r.run_id === id));
  const a = runs.find((r) => r.run_id === sp.a) ?? null;
  const b = runs.find((r) => r.run_id === sp.b) ?? null;

  const diffs: string[] = [];
  const fidA = a ? resolveFidelity(a) : null;
  const fidB = b ? resolveFidelity(b) : null;
  if (a && b) {
    if (a.hardware.hardware_class !== b.hardware.hardware_class) diffs.push("rig");
    if (a.quant !== b.quant) diffs.push("quant");
    if (fidA && fidB && fidA.tier !== fidB.tier) diffs.push("fidelity");
    if (a.software.engine !== b.software.engine) diffs.push("engine");
    if ((a.context_window ?? null) !== (b.context_window ?? null)) diffs.push("context");
    if ((a.software.spec_decoding ?? "none") !== (b.software.spec_decoding ?? "none")) diffs.push("spec decoding");
  }

  const quickPair = runs.length >= 2 ? `/compare?a=${encodeURIComponent(runs[0].run_id)}&b=${encodeURIComponent(runs[1].run_id)}` : null;

  return (
    <article className="space-y-8 pb-6">
      <header className="about-rise flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="columns-3" size={14} />
            Side-by-Side Receipt Diff
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            Compare ranked runs
          </h1>
          <p className="max-w-prose text-base text-muted">
            Inspect throughput, TTFT, and Tool-Eval deltas side by side with automatic apples-to-apples checks across rig, engine, quant, and context.
          </p>
        </div>

        {a && b ? (
          <CompareActions
            markdown={buildMarkdownDiff(a, b, runs)}
            swapHref={`/compare?a=${encodeURIComponent(b.run_id)}&b=${encodeURIComponent(a.run_id)}`}
          />
        ) : null}
      </header>

      {unranked.length ? (
        <p role="note" className="flex items-start gap-2.5 rounded-xl border border-gold/40 bg-panel p-4 text-sm text-ink">
          <Icon name="info" size={16} className="mt-0.5 text-gold" />
          <span>That run is not ranked yet (it is still Submitted), so it cannot be compared. Pick two ranked runs below.</span>
        </p>
      ) : null}

      {runs.length === 0 ? (
        <section className="grid items-start gap-8 lg:grid-cols-12">
          <div className="about-rise card space-y-4 lg:col-span-7">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line-strong bg-panel2 text-gold">
              <Icon name="columns-3" size={20} />
            </div>
            <h2 className="text-xl font-bold text-ink">No ranked runs to compare yet</h2>
            <p className="max-w-prose text-sm leading-relaxed text-muted">
              When at least two receipts rank as <span className="font-mono text-xs text-ink">Harness-valid</span> or higher, pick any pair to compare engines, quants, or rigs and export the result to Markdown.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/submit" className="btn-primary">
                <Icon name="upload" size={16} />
                Submit the first run
              </Link>
              <Link href="/" className="btn-secondary">
                Back to leaderboard
              </Link>
            </div>
          </div>

          <aside aria-label="Compare preview receipt" className="about-rise about-delay-1 lg:col-span-5">
            <div className="paper">
              <p className="paper-head">COMPARE DIFF PREVIEW</p>
              <hr className="paper-rule" />
              <dl className="space-y-1">
                <ReceiptRow k="Throughput" v="C1 · C4 · C8 tok/s" />
                <ReceiptRow k="Latency" v="TTFT p50 ms" />
                <ReceiptRow k="Accuracy" v="Tool-Eval Hard pts" />
                <ReceiptRow k="Parity flags" v="Rig · Quant · Engine" />
                <ReceiptRow k="Export" v="Reddit Markdown" />
              </dl>
              <hr className="paper-rule" />
              <p className="text-center text-xs text-muted">Only Harness-valid &amp; up can be compared</p>
            </div>
          </aside>
        </section>
      ) : (
        <section aria-label="Select runs to compare" className="card space-y-4">
          <form method="get" action="/compare" className="flex flex-col gap-3 md:flex-row md:items-end">
            <RunSelect name="a" runs={runs} value={a?.run_id ?? ""} />
            <RunSelect name="b" runs={runs} value={b?.run_id ?? ""} />
            <button type="submit" className="btn-primary h-11 shrink-0">
              <Icon name="columns-3" size={16} />
              Compare
            </button>
            <AutoSubmit />
          </form>

          {(!a || !b) && quickPair ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-sm">
              <p className="text-muted">Pick two runs above, or jump straight into a sample head-to-head:</p>
              <Link href={quickPair} className="social-pill max-w-full overflow-hidden text-xs">
                <Icon name="trending-up" size={13} className="text-gold" />
                <span className="truncate">
                  Quick compare: {modelName(runs[0])} vs {modelName(runs[1])}
                </span>
              </Link>
            </div>
          ) : null}
        </section>
      )}

      {a && b ? (
        <div className="about-panel-fade space-y-6">
          {/* Apples-to-apples parity banner */}
          {diffs.length ? (
            <div role="note" className="flex flex-wrap items-center gap-2 rounded-xl border border-gold/40 bg-panel p-4 text-sm">
              <Icon name="triangle-alert" size={16} className="text-gold" />
              <strong className="font-semibold text-ink">Different {diffs.join(" + ")}.</strong>
              <span className="text-muted">Not a strict apples-to-apples setup; read deltas with care.</span>
            </div>
          ) : (
            <div role="note" className="flex items-center gap-2 rounded-xl border border-line bg-panel p-3.5 text-sm text-ink">
              <Icon name="check" size={16} className="text-good" />
              <span>Apples-to-apples setup: same rig, quant, engine, context, and spec decoding.</span>
            </div>
          )}

          {/* 4-Card Head-to-Head Hero Metrics */}
          <section aria-label="Headline metric deltas" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {METRICS.filter((m) => m.hero).map((m) => {
              const va = m.get(a, runs);
              const vb = m.get(b, runs);
              const d = typeof va === "number" && typeof vb === "number" ? delta(vb, va, m.better) : null;
              const max = Math.max(va ?? 0, vb ?? 0, 1);
              const pctA = typeof va === "number" ? Math.max(4, (va / max) * 100) : 0;
              const pctB = typeof vb === "number" ? Math.max(4, (vb / max) * 100) : 0;

              return (
                <div key={m.id} className="card space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold uppercase text-muted">{m.short}</span>
                    {d ? <Delta d={d} /> : <span className="font-mono text-xs text-muted">n/a</span>}
                  </div>

                  <div className="space-y-2">
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span className="text-muted">A</span>
                        <span className="font-semibold text-ink">{fmt(va, m.digits, m.unit)}</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-panel2" aria-hidden="true">
                        <div className="h-full rounded-full bg-muted/60" style={{ width: `${pctA}%` }} />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span className="text-gold">B</span>
                        <span className="font-semibold text-ink">{fmt(vb, m.digits, m.unit)}</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-panel2" aria-hidden="true">
                        <div className="h-full rounded-full" style={{ width: `${pctB}%`, background: "var(--gold)" }} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Full Side-by-Side Table (Desktop) */}
          <div className="compare-scroll relative overflow-x-auto rounded-xl border border-line bg-panel">
            <table className="w-full border-collapse text-base">
              <caption className="sr-only">Side by side metrics</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Field</th>
                  <th scope="col" className="th">
                    <span className="block font-mono text-[11px] uppercase text-muted">Run A</span>
                    <Link href={"/run/" + encodeURIComponent(a.run_id)} title={a.model_repo} className="prose-link">
                      <ModelLabel repo={a.model_repo} stacked />
                    </Link>
                    <div className="mt-1">
                      <Badge level={a.cert_level} />
                    </div>
                  </th>
                  <th scope="col" className="th">
                    <span className="block font-mono text-[11px] uppercase text-gold">Run B</span>
                    <Link href={"/run/" + encodeURIComponent(b.run_id)} title={b.model_repo} className="prose-link">
                      <ModelLabel repo={b.model_repo} stacked />
                    </Link>
                    <div className="mt-1">
                      <Badge level={b.cert_level} />
                    </div>
                  </th>
                  <th scope="col" className="th text-right">B vs A</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">
                    Rig<Ne on={a.hardware.hardware_class !== b.hardware.hardware_class} />
                  </th>
                  <td className="td">{hardwareLabel(a.hardware.hardware_class, a.hardware.gpus)}</td>
                  <td className="td">{hardwareLabel(b.hardware.hardware_class, b.hardware.gpus)}</td>
                  <td className="td text-right font-mono text-xs text-muted">
                    {a.hardware.hardware_class === b.hardware.hardware_class ? "match" : "different"}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">
                    Engine<Ne on={a.software.engine !== b.software.engine} />
                  </th>
                  <td className="td">{engineLabel(a.software.engine, a.software.engine_version)}</td>
                  <td className="td">{engineLabel(b.software.engine, b.software.engine_version)}</td>
                  <td className="td text-right font-mono text-xs text-muted">
                    {a.software.engine === b.software.engine ? "match" : "different"}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">
                    Quant<Ne on={a.quant !== b.quant} />
                  </th>
                  <td className="td font-mono text-sm">{a.quant}</td>
                  <td className="td font-mono text-sm">{b.quant}</td>
                  <td className="td text-right font-mono text-xs text-muted">{a.quant === b.quant ? "match" : "different"}</td>
                </tr>
                {fidA && fidB ? (
                  <tr>
                    <th scope="row" className="td text-left font-normal text-muted">
                      Fidelity<Ne on={fidA.tier !== fidB.tier} />
                    </th>
                    <td className="td"><FidelityBadge tier={fidA.tier} inferred={fidA.inferred} /></td>
                    <td className="td"><FidelityBadge tier={fidB.tier} inferred={fidB.inferred} /></td>
                    <td className="td text-right font-mono text-xs text-muted">{fidA.tier === fidB.tier ? "match" : "different"}</td>
                  </tr>
                ) : null}
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">
                    Context<Ne on={(a.context_window ?? null) !== (b.context_window ?? null)} />
                  </th>
                  <td className="td font-mono text-sm">{fmtContext(a.context_window)}</td>
                  <td className="td font-mono text-sm">{fmtContext(b.context_window)}</td>
                  <td className="td text-right font-mono text-xs text-muted">
                    {(a.context_window ?? null) === (b.context_window ?? null) ? "match" : "different"}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">
                    Spec decoding<Ne on={(a.software.spec_decoding ?? "none") !== (b.software.spec_decoding ?? "none")} />
                  </th>
                  <td className="td font-mono text-sm">{a.software.spec_decoding ?? "none"}</td>
                  <td className="td font-mono text-sm">{b.software.spec_decoding ?? "none"}</td>
                  <td className="td text-right font-mono text-xs text-muted">
                    {(a.software.spec_decoding ?? "none") === (b.software.spec_decoding ?? "none") ? "match" : "different"}
                  </td>
                </tr>
                {METRICS.map((m) => {
                  const va = m.get(a, runs);
                  const vb = m.get(b, runs);
                  const abs = typeof va === "number" && typeof vb === "number" ? vb - va : null;
                  return (
                    <tr key={m.id}>
                      <th scope="row" className="td text-left font-semibold text-ink">{m.label}</th>
                      <td className="td num font-mono">{fmt(va, m.digits, m.unit)}</td>
                      <td className="td num font-mono">{fmt(vb, m.digits, m.unit)}</td>
                      <td className="td text-right">
                        {abs === null ? (
                          <span className="text-sm text-muted">not recorded</span>
                        ) : (
                          <span className="inline-flex items-center gap-2">
                            <span className="num font-mono text-sm">
                              {(abs > 0 ? "+" : "") + abs.toFixed(m.digits ?? 0) + (m.unit ? " " + m.unit : "")}
                            </span>
                            <Delta d={delta(vb, va, m.better)} />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Certification</th>
                  <td className="td">{LEVELS[a.cert_level].label}</td>
                  <td className="td">{LEVELS[b.cert_level].label}</td>
                  <td className="td"></td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Diff */}
          <div className="compare-stack" aria-label="Side by side metrics">
            {[
              { label: "Rig", a: hardwareLabel(a.hardware.hardware_class, a.hardware.gpus), b: hardwareLabel(b.hardware.hardware_class, b.hardware.gpus), d: null as null | ReturnType<typeof delta> },
              { label: "Engine", a: engineLabel(a.software.engine, a.software.engine_version), b: engineLabel(b.software.engine, b.software.engine_version), d: null },
              { label: "Quant", a: a.quant, b: b.quant, d: null },
              ...(fidA && fidB ? [{ label: "Fidelity", a: FIDELITY_META[fidA.tier].label, b: FIDELITY_META[fidB.tier].label, d: null }] : []),
              { label: "Context", a: fmtContext(a.context_window), b: fmtContext(b.context_window), d: null },
              { label: "Spec decoding", a: a.software.spec_decoding ?? "none", b: b.software.spec_decoding ?? "none", d: null },
              ...METRICS.map((mm) => {
                const va = mm.get(a, runs);
                const vb = mm.get(b, runs);
                return {
                  label: mm.label,
                  a: fmt(va, mm.digits, mm.unit),
                  b: fmt(vb, mm.digits, mm.unit),
                  d: typeof va === "number" && typeof vb === "number" ? delta(vb, va, mm.better) : null,
                };
              }),
              { label: "Certification", a: LEVELS[a.cert_level].label, b: LEVELS[b.cert_level].label, d: null },
            ].map((row) => (
              <section key={row.label} className="compare-stack-row">
                <h2 className="text-sm font-semibold text-muted">{row.label}</h2>
                <dl className="mt-2 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted">A</dt>
                    <dd className="num break-words font-mono text-sm">{row.a}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-gold">B</dt>
                    <dd className="num break-words font-mono text-sm">{row.b}</dd>
                  </div>
                </dl>
                {row.d ? (
                  <p className="mt-2 text-sm">
                    <span className="text-muted">B vs A </span>
                    <Delta d={row.d} />
                  </p>
                ) : null}
              </section>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}
