"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { HARDWARE, engineLabel, hardwareLabel } from "@/lib/hardware";
import { LEVELS, isRanked } from "@/lib/levels";
import { modelName, num, shortSha } from "@/lib/format";
import type { HardwareClass, Level, Run } from "@/lib/types";
import { Badge, ExampleTag } from "./Badge";

type Option = { value: string; label: string };
type Filters = { hw: string; engine: string; cert: string; quant: string };

const HW_OPTIONS: Option[] = [
  { value: "spark-1x", label: "Spark x1" },
  { value: "spark-2x", label: "Spark x2" },
  { value: "spark-3x", label: "Spark x3" },
  { value: "spark-4x", label: "Spark x4" },
  { value: "rtx-3090", label: "3090" },
  { value: "rtx-4090", label: "4090" },
  { value: "rtx-5090", label: "5090" },
  { value: "rtx-pro-blackwell", label: "Blackwell" },
  { value: "mac", label: "Mac" },
];

const CERT_OPTIONS: Option[] = [
  { value: "valid", label: "Harness-valid+" },
  { value: "verified", label: "Verified+" },
  { value: "reference", label: "Reference" },
];

const NONE: Filters = { hw: "", engine: "", cert: "valid", quant: "" };

function hwLabel(v: string) {
  return HW_OPTIONS.find((o) => o.value === v)?.label ?? v;
}

function Segmented({ label, options, value, onChange }: { label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const all = [{ value: "", label: "All" }, ...options.filter((o) => o.value !== "valid" || label !== "Certification")];
  const list = label === "Certification" ? CERT_OPTIONS : all;
  const index = Math.max(0, list.findIndex((o) => o.value === value));

  function onKey(e: React.KeyboardEvent, i: number) {
    const keys: Record<string, number> = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = (keys[e.key] + list.length) % list.length;
    refs.current[next]?.focus();
    onChange(list[next].value);
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span id={id} className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
      <div role="radiogroup" aria-labelledby={id} className="seg">
        {list.map((o, i) => {
          const on = i === index;
          return (
            <button
              key={o.value || "all"}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => onKey(e, i)}
              className="seg-item"
            >
              {on ? <span aria-hidden="true" className="seg-check">✓</span> : null}
              {o.label}
            </button>
          );
        })}
      </div>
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

  const applied: Filters = useMemo(() => {
    const hw = params.get("hw") ?? params.get("rig") ?? (params.get("family") === "mac" ? "mac" : params.get("family") === "rtx-pro" ? "rtx-pro-blackwell" : "");
    return { hw, engine: params.get("engine") ?? "", cert: params.get("cert") ?? "valid", quant: params.get("quant") ?? "" };
  }, [params]);

  const [draft, setDraft] = useState<Filters>(applied);
  const [sheet, setSheet] = useState(false);
  const [moreMetrics, setMoreMetrics] = useState(false);
  const tableId = useId();
  const sheetTitleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const touchY = useRef<number | null>(null);

  function write(f: Filters) {
    const next = new URLSearchParams();
    if (f.hw) next.set("hw", f.hw);
    if (f.engine) next.set("engine", f.engine);
    if (f.quant) next.set("quant", f.quant);
    if (f.cert && f.cert !== "valid") next.set("cert", f.cert);
    const qs = next.toString();
    router.replace(qs ? pathname + "?" + qs : pathname, { scroll: false });
  }

  const ranked = useMemo(() => runs.filter((r) => isRanked(r.cert_level)), [runs]);
  const engines = useMemo(() => [...new Set(ranked.map((r) => r.software.engine))].sort().map((e) => ({ value: e, label: engineLabel(e) })), [ranked]);

  function matches(r: Run, f: Filters) {
    const cls = r.hardware.hardware_class as HardwareClass;
    if (f.hw === "mac" ? HARDWARE[cls]?.family !== "mac" : f.hw && cls !== f.hw) return false;
    if (f.engine && r.software.engine !== f.engine) return false;
    if (f.quant && r.quant !== f.quant) return false;
    return LEVELS[r.cert_level].tier >= (LEVELS[f.cert as Level]?.tier ?? 1);
  }

  const rows = ranked.filter((r) => matches(r, applied)).sort((a, b) => (b.metrics.c4_agg_toks ?? -1) - (a.metrics.c4_agg_toks ?? -1));
  const draftCount = ranked.filter((r) => matches(r, draft)).length;

  const active: { key: keyof Filters; label: string }[] = [];
  if (applied.hw) active.push({ key: "hw", label: hwLabel(applied.hw) });
  if (applied.engine) active.push({ key: "engine", label: engineLabel(applied.engine) });
  if (applied.quant) active.push({ key: "quant", label: applied.quant });
  if (applied.cert !== "valid") active.push({ key: "cert", label: CERT_OPTIONS.find((o) => o.value === applied.cert)?.label ?? applied.cert });

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const update = () => document.documentElement.style.setProperty("--filterbar-h", el.offsetHeight + "px");
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active.length]);

  useEffect(() => {
    if (!sheet) return;
    const dialog = dialogRef.current;
    const focusables = () => [...(dialog?.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])') ?? [])].filter((e) => e.tabIndex >= 0 || e.getAttribute("role") !== "radio" || e.getAttribute("aria-checked") === "true");
    focusables()[0]?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [sheet]);

  function open() {
    setDraft(applied);
    setSheet(true);
  }

  function close() {
    setSheet(false);
    openerRef.current?.focus();
  }

  const countText = rows.length === 1 ? "1 ranked run" : rows.length + " ranked runs";

  const groups = (f: Filters, set: (f: Filters) => void) => (
    <>
      <Segmented label="Hardware" options={HW_OPTIONS} value={f.hw} onChange={(hw) => set({ ...f, hw })} />
      <Segmented label="Engine" options={engines} value={f.engine} onChange={(engine) => set({ ...f, engine })} />
      <Segmented label="Certification" options={CERT_OPTIONS} value={f.cert} onChange={(cert) => set({ ...f, cert })} />
    </>
  );

  return (
    <div>
      <div ref={barRef} className="filterbar">
        <div className="hidden min-w-0 flex-wrap items-center gap-x-6 gap-y-3 lg:flex">{groups(applied, write)}</div>
        <div className="flex items-center justify-between gap-3 lg:hidden">
          <button ref={openerRef} type="button" className="btn-secondary" onClick={open} aria-haspopup="dialog">
            <span aria-hidden="true">≡</span>
            Filters
            {active.length ? <span className="filter-count">{active.length}</span> : null}
          </button>
          <p className="text-sm text-muted" aria-live="polite">{countText}</p>
        </div>
        {active.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3" aria-label="Active filters">
            {active.map((a) => (
              <button key={a.key} type="button" className="active-chip" onClick={() => write({ ...applied, [a.key]: a.key === "cert" ? "valid" : "" })}>
                {a.label}
                <span aria-hidden="true">×</span>
                <span className="sr-only">, remove filter</span>
              </button>
            ))}
            <button type="button" className="clear-all" onClick={() => write(NONE)}>Clear all</button>
            <p className="ml-auto hidden text-sm text-muted lg:block" aria-live="polite">{countText}</p>
          </div>
        ) : (
          <p className="sr-only" aria-live="polite">{countText}</p>
        )}
      </div>

      {sheet ? (
        <div className="sheet-backdrop lg:hidden" onClick={close}>
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={sheetTitleId}
            className="sheet"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              touchY.current = e.touches[0].clientY;
            }}
            onTouchEnd={(e) => {
              if (touchY.current !== null && e.changedTouches[0].clientY - touchY.current > 80) close();
              touchY.current = null;
            }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h2 id={sheetTitleId} className="text-lg font-semibold">Filters</h2>
              <button type="button" className="clear-all" onClick={close} aria-label="Close filters">✕</button>
            </div>
            <div className="mt-4 space-y-5">{groups(draft, setDraft)}</div>
            <div className="mt-6 flex items-center gap-3 border-t border-line pt-4">
              <button type="button" className="btn-secondary flex-1" onClick={() => setDraft(NONE)}>Clear</button>
              <button
                type="button"
                className="btn-primary flex-1"
                onClick={() => {
                  write(draft);
                  close();
                }}
              >
                Apply ({draftCount})
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="mt-4">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-8 text-center">
            <p className="text-lg font-semibold text-ink">No ranked runs match these filters.</p>
            <button type="button" className="btn-secondary mt-4" onClick={() => write(NONE)}>Clear all</button>
          </div>
        ) : (
          <>
            <ol className="space-y-3 lg:hidden" aria-label="Ranked runs">
              {rows.map((r, i) => (
                <li key={r.run_id} className="rounded-xl border border-line bg-panel p-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-mono text-2xl font-bold text-muted" aria-label={"Rank " + (i + 1)}>{i + 1}</span>
                    <Badge level={r.cert_level} />
                  </div>
                  <Link href={"/run/" + encodeURIComponent(r.run_id)} className="mt-2 block text-lg font-semibold text-ink underline-offset-4 hover:underline">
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

            <div className="hidden lg:block">
              <div className="rounded-xl border border-line bg-panel" role="region" aria-labelledby={tableId}>
                <table className="w-full border-collapse text-[15px]">
                  <caption id={tableId} className="sr-only">Ranked runs, sorted by C4 aggregate tokens per second</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="th sticky-th">Rank</th>
                      <th scope="col" className="th sticky-th">Model</th>
                      <th scope="col" className="th sticky-th">Hardware</th>
                      <th scope="col" className="th sticky-th text-right">C4 tok/s</th>
                      <th scope="col" className="th sticky-th text-right">C1 tok/s</th>
                      <th scope="col" className="th sticky-th text-right">Quality</th>
                      {moreMetrics ? <th scope="col" className="th sticky-th text-right">C1 adversarial</th> : null}
                      {moreMetrics ? <th scope="col" className="th sticky-th text-right">C8 tok/s</th> : null}
                      {moreMetrics ? <th scope="col" className="th sticky-th text-right">TTFT ms</th> : null}
                      <th scope="col" className="th sticky-th">Engine</th>
                      <th scope="col" className="th sticky-th">Cert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.run_id} className="hover:bg-panel2">
                        <td className="td font-mono font-bold text-muted">{i + 1}</td>
                        <th scope="row" className="td min-w-56 whitespace-normal text-left font-normal">
                          <Link href={"/run/" + encodeURIComponent(r.run_id)} className="font-semibold text-ink underline-offset-4 hover:underline">{modelName(r)}</Link>{" "}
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
    </div>
  );
}
