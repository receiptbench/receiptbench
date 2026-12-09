"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { FAMILIES, HARDWARE, engineLabel, hardwareLabel, type Family } from "@/lib/hardware";
import { CERT_FILTERS, LEVELS, isRanked } from "@/lib/levels";
import { modelName, num, shortSha } from "@/lib/format";
import type { HardwareClass, Level, Run } from "@/lib/types";
import { Badge, ExampleTag } from "./Badge";

type Option = { value: string; label: string };

function Chips({ title, options, value, onChange }: { title: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap items-center gap-2">
      <span id={id} className="w-full text-sm font-semibold text-muted sm:w-28">{title}</span>
      {[{ value: "", label: "All" }, ...options].map((o) => {
        const on = value === o.value;
        return (
          <button key={o.value || "all"} type="button" aria-pressed={on} onClick={() => onChange(o.value)} className="chip">
            {on ? <span aria-hidden="true">✓</span> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Value({ v, digits = 0 }: { v: number | null | undefined; digits?: number }) {
  const s = num(v, digits);
  return s === null ? <span className="text-muted"><span aria-hidden="true">n/a</span><span className="sr-only">not measured</span></span> : <>{s}</>;
}

export function Leaderboard({ runs }: { runs: Run[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const family = (params.get("family") ?? "") as Family | "";
  const rig = params.get("rig") ?? "";
  const engine = params.get("engine") ?? "";
  const quant = params.get("quant") ?? "";
  const cert = (params.get("cert") ?? "valid") as Level;
  const minTier = LEVELS[cert]?.tier ?? 1;
  const [moreFilters, setMoreFilters] = useState(Boolean(engine || quant || params.get("cert")));
  const [moreMetrics, setMoreMetrics] = useState(false);
  const filtersId = useId();
  const tableId = useId();

  function set(updates: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v && !(k === "cert" && v === "valid")) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const ranked = useMemo(() => runs.filter((r) => isRanked(r.cert_level)), [runs]);
  const engines = useMemo(() => [...new Set(ranked.map((r) => r.software.engine))].sort().map((e) => ({ value: e, label: engineLabel(e) })), [ranked]);
  const quants = useMemo(() => [...new Set(ranked.map((r) => r.quant))].sort().map((q) => ({ value: q, label: q })), [ranked]);
  const rigs = family ? (Object.keys(HARDWARE) as HardwareClass[]).filter((c) => HARDWARE[c].family === family).map((c) => ({ value: c, label: HARDWARE[c].label })) : [];

  const rows = ranked
    .filter((r) => {
      const hw = HARDWARE[r.hardware.hardware_class];
      if (family && hw?.family !== family) return false;
      if (rig && r.hardware.hardware_class !== rig) return false;
      if (engine && r.software.engine !== engine) return false;
      if (quant && r.quant !== quant) return false;
      return LEVELS[r.cert_level].tier >= minTier;
    })
    .sort((a, b) => (b.metrics.c4_agg_toks ?? -1) - (a.metrics.c4_agg_toks ?? -1));

  const filtered = Boolean(family || rig || engine || quant || cert !== "valid");

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
        <Chips title="Hardware" options={FAMILIES} value={family} onChange={(v) => set({ family: v, rig: "" })} />
        {family && rigs.length > 1 ? <Chips title="Rig" options={rigs} value={rig} onChange={(v) => set({ rig: v })} /> : null}
        <button type="button" className="link-button" aria-expanded={moreFilters} aria-controls={filtersId} onClick={() => setMoreFilters(!moreFilters)}>
          <span aria-hidden="true">{moreFilters ? "▾" : "▸"}</span>
          {moreFilters ? "Fewer filters" : "More filters: engine, quant, certification"}
        </button>
        <div id={filtersId} hidden={!moreFilters} className="space-y-3 border-t border-line pt-3">
          <Chips title="Engine" options={engines} value={engine} onChange={(v) => set({ engine: v })} />
          <Chips title="Quant" options={quants} value={quant} onChange={(v) => set({ quant: v })} />
          <div role="group" aria-label="Certification" className="flex flex-wrap items-center gap-2">
            <span aria-hidden="true" className="w-full text-sm font-semibold text-muted sm:w-28">Certification</span>
            {CERT_FILTERS.map((o) => (
              <button key={o.value} type="button" aria-pressed={cert === o.value} onClick={() => set({ cert: o.value })} className="chip">
                {cert === o.value ? <span aria-hidden="true">✓</span> : null}
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="text-sm text-muted" role="status">
        {rows.length === 1 ? "1 ranked run" : `${rows.length} ranked runs`}
        {filtered ? " match these filters." : "."}
      </p>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-8 text-center">
          <p className="text-lg font-semibold text-ink">No ranked runs match these filters.</p>
          <button type="button" className="btn-secondary mt-4" onClick={() => router.replace(pathname, { scroll: false })}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <ol className="space-y-3 md:hidden" aria-label="Ranked runs">
            {rows.map((r, i) => (
              <li key={r.run_id} className="rounded-xl border border-line bg-panel p-4">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-mono text-2xl font-bold text-muted" aria-label={`Rank ${i + 1}`}>{i + 1}</span>
                  <Badge level={r.cert_level} />
                </div>
                <Link href={`/run/${encodeURIComponent(r.run_id)}`} className="mt-2 block text-lg font-semibold text-ink underline-offset-4 hover:underline">
                  {modelName(r)}
                </Link>
                <p className="text-sm text-muted">
                  {hardwareLabel(r.hardware.hardware_class)} · {engineLabel(r.software.engine)} {r.quant} {r.example ? <ExampleTag /> : null}
                </p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">C4 tok/s</dt><dd className="font-mono text-lg font-semibold"><Value v={r.metrics.c4_agg_toks} /></dd></div>
                  <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">C1 tok/s</dt><dd className="font-mono text-lg"><Value v={r.metrics.c1_draftable_toks} /></dd></div>
                  <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">Quality</dt><dd className="font-mono text-lg"><Value v={r.metrics.quality_score} digits={1} /></dd></div>
                </dl>
              </li>
            ))}
          </ol>

          <div className="hidden md:block">
            <div className="overflow-x-auto rounded-xl border border-line bg-panel" tabIndex={0} role="region" aria-labelledby={tableId}>
              <table className="w-full border-collapse text-[15px]">
                <caption id={tableId} className="sr-only">Ranked runs, sorted by C4 aggregate tokens per second</caption>
                <thead>
                  <tr>
                    <th scope="col" className="th">Rank</th>
                    <th scope="col" className="th">Model</th>
                    <th scope="col" className="th">Hardware</th>
                    <th scope="col" className="th text-right">C4 tok/s</th>
                    <th scope="col" className="th text-right">C1 tok/s</th>
                    <th scope="col" className="th text-right">Quality</th>
                    {moreMetrics ? <th scope="col" className="th text-right">C1 adversarial</th> : null}
                    {moreMetrics ? <th scope="col" className="th text-right">C8 tok/s</th> : null}
                    {moreMetrics ? <th scope="col" className="th text-right">TTFT ms</th> : null}
                    <th scope="col" className="th">Engine</th>
                    <th scope="col" className="th">Cert</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.run_id} className="hover:bg-panel2">
                      <td className="td font-mono font-bold text-muted">{i + 1}</td>
                      <th scope="row" className="td min-w-56 whitespace-normal text-left font-normal">
                        <Link href={`/run/${encodeURIComponent(r.run_id)}`} className="font-semibold text-ink underline-offset-4 hover:underline">{modelName(r)}</Link>{" "}
                        <span className="font-mono text-sm text-muted">@{shortSha(r.model_revision)}</span>{" "}
                        {r.example ? <ExampleTag /> : null}
                      </th>
                      <td className="td">{hardwareLabel(r.hardware.hardware_class)}</td>
                      <td className="td text-right font-mono font-semibold"><Value v={r.metrics.c4_agg_toks} /></td>
                      <td className="td text-right font-mono"><Value v={r.metrics.c1_draftable_toks} /></td>
                      <td className="td text-right font-mono"><Value v={r.metrics.quality_score} digits={1} /></td>
                      {moreMetrics ? <td className="td text-right font-mono"><Value v={r.metrics.c1_adversarial_toks} /></td> : null}
                      {moreMetrics ? <td className="td text-right font-mono"><Value v={r.metrics.c8_agg_toks} /></td> : null}
                      {moreMetrics ? <td className="td text-right font-mono"><Value v={r.metrics.ttft_ms_p50} /></td> : null}
                      <td className="td">{engineLabel(r.software.engine)} <span className="text-sm text-muted">{r.quant}</span></td>
                      <td className="td"><Badge level={r.cert_level} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="link-button mt-3" aria-expanded={moreMetrics} onClick={() => setMoreMetrics(!moreMetrics)}>
              <span aria-hidden="true">{moreMetrics ? "▾" : "▸"}</span>
              {moreMetrics ? "Hide extra metrics" : "Show extra metrics: C1 adversarial, C8, TTFT"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
