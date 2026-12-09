import type { Metadata } from "next";
import Link from "next/link";
import { getRuns } from "@/lib/data";
import { hardwareLabel, engineLabel } from "@/lib/hardware";
import { modelName, num } from "@/lib/format";
import { LEVELS, isRanked } from "@/lib/levels";
import type { Run } from "@/lib/types";
import { Badge } from "@/components/Badge";

export const metadata: Metadata = { title: "Compare runs" };
export const revalidate = 600;

type Metric = { label: string; get: (r: Run) => number | null | undefined; digits?: number; better: "asc" | "desc"; unit: string };

const METRICS: Metric[] = [
  { label: "C1 tok/s", get: (r) => r.metrics.c1_draftable_toks, better: "desc", unit: "tok/s" },
  { label: "C4 tok/s", get: (r) => r.metrics.c4_agg_toks, better: "desc", unit: "tok/s" },
  { label: "TTFT ms", get: (r) => r.metrics.ttft_ms_p50, better: "asc", unit: "ms" },
  { label: "Quality", get: (r) => r.metrics.quality_score, digits: 1, better: "desc", unit: "" },
];

function fmt(v: number | null | undefined, d = 0) {
  return num(v, d) ?? "not recorded";
}

function RunPicker({ name, runs, value, other }: { name: string; runs: Run[]; value: string; other: string }) {
  return (
    <form method="get" action="/compare" className="flex flex-wrap items-end gap-2">
      {other ? <input type="hidden" name={name === "a" ? "b" : "a"} value={other} /> : null}
      <label className="text-sm text-muted">
        {name === "a" ? "Run A" : "Run B"}
        <select name={name} defaultValue={value} className="theme-select mt-1 block min-h-11">
          <option value="">Choose a run</option>
          {runs.map((r) => (
            <option key={r.run_id} value={r.run_id}>{modelName(r) + " on " + hardwareLabel(r.hardware.hardware_class)}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn-secondary">Show</button>
    </form>
  );
}

export default async function Compare({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await searchParams;
  const runs = (await getRuns()).filter((r) => isRanked(r.cert_level));
  const a = runs.find((r) => r.run_id === sp.a) ?? null;
  const b = runs.find((r) => r.run_id === sp.b) ?? null;

  const diffs: string[] = [];
  if (a && b) {
    if (a.quant !== b.quant) diffs.push("quant (" + a.quant + " vs " + b.quant + ")");
    if (a.software.engine !== b.software.engine) diffs.push("engine (" + engineLabel(a.software.engine) + " vs " + engineLabel(b.software.engine) + ")");
    const ca = a.context_window ?? null;
    const cb = b.context_window ?? null;
    if (ca !== cb) diffs.push("context (" + (ca ?? "not recorded") + " vs " + (cb ?? "not recorded") + ")");
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Compare runs</h1>
      {runs.length === 0 ? (
        <p className="text-muted">No certified runs yet, so there is nothing to compare.</p>
      ) : (
        <div className="flex flex-wrap gap-6">
          <RunPicker name="a" runs={runs} value={a?.run_id ?? ""} other={b?.run_id ?? ""} />
          <RunPicker name="b" runs={runs} value={b?.run_id ?? ""} other={a?.run_id ?? ""} />
        </div>
      )}

      {a && b ? (
        <>
          {diffs.length ? (
            <p role="note" className="rounded-lg border border-line-strong bg-panel p-4">
              <strong>Not like-for-like.</strong> These runs differ in {diffs.join(", ")}. Compare with care.
            </p>
          ) : (
            <p role="note" className="text-sm text-muted">Same quant, engine and context.</p>
          )}
          <div className="overflow-x-auto rounded-xl border border-line bg-panel">
            <table className="w-full border-collapse text-[15px]">
              <caption className="sr-only">Side by side metrics</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Metric</th>
                  <th scope="col" className="th"><Link href={"/run/" + encodeURIComponent(a.run_id)} className="prose-link">{modelName(a)}</Link><div className="mt-1"><Badge level={a.cert_level} /></div></th>
                  <th scope="col" className="th"><Link href={"/run/" + encodeURIComponent(b.run_id)} className="prose-link">{modelName(b)}</Link><div className="mt-1"><Badge level={b.cert_level} /></div></th>
                  <th scope="col" className="th text-right">Delta (B minus A)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Rig</th>
                  <td className="td">{hardwareLabel(a.hardware.hardware_class)}</td>
                  <td className="td">{hardwareLabel(b.hardware.hardware_class)}</td>
                  <td className="td"></td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Quant</th>
                  <td className="td">{a.quant}</td>
                  <td className="td">{b.quant}</td>
                  <td className="td"></td>
                </tr>
                <tr>
                  <th scope="row" className="td text-left font-normal text-muted">Engine</th>
                  <td className="td">{engineLabel(a.software.engine)}</td>
                  <td className="td">{engineLabel(b.software.engine)}</td>
                  <td className="td"></td>
                </tr>
                {METRICS.map((m) => {
                  const va = m.get(a);
                  const vb = m.get(b);
                  let delta = "not recorded";
                  if (typeof va === "number" && typeof vb === "number") {
                    const d = vb - va;
                    delta = (d > 0 ? "+" : "") + d.toFixed(m.digits ?? 0) + (m.unit ? " " + m.unit : "");
                  }
                  return (
                    <tr key={m.label}>
                      <th scope="row" className="td text-left font-normal">{m.label}</th>
                      <td className="td font-mono">{fmt(va, m.digits)}</td>
                      <td className="td font-mono">{fmt(vb, m.digits)}</td>
                      <td className="td text-right font-mono">{delta}</td>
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
        </>
      ) : runs.length ? (
        <p className="text-muted">Pick two runs to see them side by side.</p>
      ) : null}
    </div>
  );
}
