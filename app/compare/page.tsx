import type { Metadata } from "next";
import Link from "next/link";
import { getRuns } from "@/lib/data";
import { hardwareLabel, engineLabel } from "@/lib/hardware";
import { modelName, num } from "@/lib/format";
import { LEVELS, isRanked } from "@/lib/levels";
import { delta } from "@/lib/stats";
import type { Run } from "@/lib/types";
import { AutoSubmit } from "@/components/AutoSubmit";
import { Badge } from "@/components/Badge";
import { Delta } from "@/components/Delta";
import { Icon } from "@/components/Icon";

export const metadata: Metadata = { title: "Compare runs" };
export const revalidate = 600;

type Metric = { label: string; get: (r: Run) => number | null | undefined; digits?: number; better: "asc" | "desc"; unit: string };

const METRICS: Metric[] = [
  { label: "C1 tok/s", get: (r) => r.metrics.c1_draftable_toks, better: "desc", unit: "tok/s" },
  { label: "C4 tok/s", get: (r) => r.metrics.c4_agg_toks, better: "desc", unit: "tok/s" },
  { label: "TTFT ms", get: (r) => r.metrics.ttft_ms_p50, better: "asc", unit: "ms" },
  { label: "Tool-Eval (self-reported)", get: (r) => r.metrics.quality_score, digits: 1, better: "desc", unit: "" },
];

function fmt(v: number | null | undefined, d = 0) {
  return num(v, d) ?? "not recorded";
}

function RunSelect({ name, runs, value }: { name: "a" | "b"; runs: Run[]; value: string }) {
  return (
    <label className="block min-w-0 flex-1 text-sm font-semibold text-muted">
      {name === "a" ? "Run A" : "Run B"}
      <select name={name} defaultValue={value} className="theme-select mt-1 block h-11 w-full">
        <option value="">Choose a run</option>
        {runs.map((r) => (
          <option key={r.run_id} value={r.run_id}>{modelName(r) + " on " + hardwareLabel(r.hardware.hardware_class)}</option>
        ))}
      </select>
    </label>
  );
}

function Ne({ on }: { on: boolean }) {
  if (!on) return null;
  return <span className="ml-2 inline-flex text-gold" title="Different"><Icon name="not-equal" size={14} /><span className="sr-only">(different)</span></span>;
}

export default async function Compare({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await searchParams;
  const all = await getRuns();
  const runs = all.filter((r) => isRanked(r.cert_level));
  const unranked = [sp.a, sp.b].filter((id) => id && all.some((r) => r.run_id === id) && !runs.some((r) => r.run_id === id));
  const a = runs.find((r) => r.run_id === sp.a) ?? null;
  const b = runs.find((r) => r.run_id === sp.b) ?? null;

  const diffs: string[] = [];
  if (a && b) {
    if (a.quant !== b.quant) diffs.push("quant");
    if (a.software.engine !== b.software.engine) diffs.push("engine");
    if ((a.context_window ?? null) !== (b.context_window ?? null)) diffs.push("context");
  }

  return (
    <div className="space-y-6">
      <h1 className="text-[28px] font-bold tracking-tight lg:text-[40px]">Compare runs</h1>
      {unranked.length ? (
        <p role="note" className="rounded-lg border border-line-strong bg-panel p-4 text-sm">That run is not ranked yet (it is still Submitted), so it cannot be compared. Pick two ranked runs below.</p>
      ) : null}
      {runs.length === 0 ? (
        <p className="text-muted">No ranked runs yet, so there is nothing to compare.</p>
      ) : (
        <form method="get" action="/compare" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <RunSelect name="a" runs={runs} value={a?.run_id ?? ""} />
          <RunSelect name="b" runs={runs} value={b?.run_id ?? ""} />
          <button type="submit" className="btn-secondary h-11 shrink-0"><Icon name="columns-3" />Compare</button>
          <AutoSubmit />
        </form>
      )}

      {a && b ? (
        <>
          {diffs.length ? (
            <p role="note" className="flex items-center gap-2 rounded-lg border border-line-strong bg-panel p-4">
              <Icon name="triangle-alert" className="text-gold" />
              <strong>Different {diffs.join(" + ")}.</strong>
              <span className="text-muted">Not like-for-like, compare with care.</span>
            </p>
          ) : (
            <p role="note" className="flex items-center gap-2 text-sm text-muted"><Icon name="check" />Same quant, engine and context.</p>
          )}
          <div className="compare-scroll relative overflow-x-auto rounded-xl border border-line bg-panel">
            <table className="w-full border-collapse text-base">
              <caption className="sr-only">Side by side metrics</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Metric</th>
                  <th scope="col" className="th"><Link href={"/run/" + encodeURIComponent(a.run_id)} className="prose-link">{modelName(a)}</Link><div className="mt-1"><Badge level={a.cert_level} /></div></th>
                  <th scope="col" className="th"><Link href={"/run/" + encodeURIComponent(b.run_id)} className="prose-link">{modelName(b)}</Link><div className="mt-1"><Badge level={b.cert_level} /></div></th>
                  <th scope="col" className="th text-right">B vs A</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Rig<Ne on={a.hardware.hardware_class !== b.hardware.hardware_class} /></th>
                  <td className="td">{hardwareLabel(a.hardware.hardware_class)}</td>
                  <td className="td">{hardwareLabel(b.hardware.hardware_class)}</td>
                  <td className="td"></td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Quant<Ne on={a.quant !== b.quant} /></th>
                  <td className="td">{a.quant}</td>
                  <td className="td">{b.quant}</td>
                  <td className="td"></td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Engine<Ne on={a.software.engine !== b.software.engine} /></th>
                  <td className="td">{engineLabel(a.software.engine)}</td>
                  <td className="td">{engineLabel(b.software.engine)}</td>
                  <td className="td"></td>
                </tr>
                {METRICS.map((m) => {
                  const va = m.get(a);
                  const vb = m.get(b);
                  const abs = typeof va === "number" && typeof vb === "number" ? vb - va : null;
                  return (
                    <tr key={m.label}>
                      <th scope="row" className="td text-left font-normal">{m.label}</th>
                      <td className="td num font-mono">{fmt(va, m.digits)}</td>
                      <td className="td num font-mono">{fmt(vb, m.digits)}</td>
                      <td className="td text-right">
                        {abs === null ? <span className="text-muted">not recorded</span> : (
                          <span className="inline-flex items-center gap-2">
                            <span className="num font-mono text-sm">{(abs > 0 ? "+" : "") + abs.toFixed(m.digits ?? 0) + (m.unit ? " " + m.unit : "")}</span>
                            <Delta d={delta(vb, va, m.better)} />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Cert</th>
                  <td className="td">{LEVELS[a.cert_level].label}</td>
                  <td className="td">{LEVELS[b.cert_level].label}</td>
                  <td className="td"></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="compare-stack" aria-label="Side by side metrics">
            {[
              { label: "Rig", a: hardwareLabel(a.hardware.hardware_class), b: hardwareLabel(b.hardware.hardware_class), d: null as null | ReturnType<typeof delta> },
              { label: "Quant", a: a.quant, b: b.quant, d: null },
              { label: "Engine", a: engineLabel(a.software.engine), b: engineLabel(b.software.engine), d: null },
              ...METRICS.map((mm) => {
                const va = mm.get(a);
                const vb = mm.get(b);
                return { label: mm.label, a: fmt(va, mm.digits), b: fmt(vb, mm.digits), d: typeof va === "number" && typeof vb === "number" ? delta(vb, va, mm.better) : null };
              }),
              { label: "Cert", a: LEVELS[a.cert_level].label, b: LEVELS[b.cert_level].label, d: null },
            ].map((row) => (
              <section key={row.label} className="compare-stack-row">
                <h2 className="text-sm font-semibold text-muted">{row.label}</h2>
                <dl className="mt-2 grid grid-cols-2 gap-3">
                  <div className="min-w-0"><dt className="text-xs text-muted">A</dt><dd className="num break-words font-mono">{row.a}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-muted">B</dt><dd className="num break-words font-mono">{row.b}</dd></div>
                </dl>
                {row.d ? <p className="mt-2 text-sm"><span className="text-muted">B vs A </span><Delta d={row.d} /></p> : null}
              </section>
            ))}
          </div>
        </>
      ) : runs.length ? (
        <p className="text-muted">Pick two runs to see them side by side.</p>
      ) : null}
    </div>
  );
}
