"use client";

import { useMemo, useState } from "react";
import { PLANNED_V02, SCHEMA } from "@/lib/schema";
import { Icon } from "./Icon";

interface Scenario {
  id: string;
  label: string;
  decodePct: number;
  ttftPct: number;
  toolPts: number;
  repeatPct: number;
  summary: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: "clean",
    label: "Clean re-run",
    decodePct: 1.8,
    ttftPct: 4.2,
    toolPts: 0.4,
    repeatPct: 2.1,
    summary: "Independent re-run lands tightly inside every band. Eligible for Verified.",
  },
  {
    id: "flagged",
    label: "Noisy repeats",
    decodePct: 3.1,
    ttftPct: 6.5,
    toolPts: 0.8,
    repeatPct: 7.4,
    summary: "Repeat spread exceeds 5% (flagged for reviewers), still under the 10% hard fail line.",
  },
  {
    id: "toks-fail",
    label: "Throughput drift",
    decodePct: 8.6,
    ttftPct: 5.0,
    toolPts: 0.5,
    repeatPct: 2.9,
    summary: "Decode tok/s differs by more than 5% from the claim. Verification fails.",
  },
  {
    id: "tool-fail",
    label: "Tool-Eval drift",
    decodePct: 2.2,
    ttftPct: 3.8,
    toolPts: 2.4,
    repeatPct: 3.0,
    summary: "Speed matched, but Tool-Eval score shifted by more than 1.5 pts (often a quant or chat-template mismatch).",
  },
];

type Verdict = "pass" | "warn" | "fail";

function verdictBadge(v: Verdict, label: string) {
  if (v === "pass") {
    return (
      <span className="delta delta-good">
        <Icon name="check" size={12} />
        {label}
      </span>
    );
  }
  if (v === "warn") {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-xs font-semibold text-gold" style={{ background: "var(--gold-soft)" }}>
        <Icon name="triangle-alert" size={12} />
        {label}
      </span>
    );
  }
  return (
    <span className="delta delta-bad">
      <Icon name="x" size={12} />
      {label}
    </span>
  );
}

export function ToleranceChecker() {
  const [preset, setPreset] = useState<string>("clean");
  const [decodePct, setDecodePct] = useState(1.8);
  const [ttftPct, setTtftPct] = useState(4.2);
  const [toolPts, setToolPts] = useState(0.4);
  const [repeatPct, setRepeatPct] = useState(2.1);

  function applyScenario(s: Scenario) {
    setPreset(s.id);
    setDecodePct(s.decodePct);
    setTtftPct(s.ttftPct);
    setToolPts(s.toolPts);
    setRepeatPct(s.repeatPct);
  }

  const decodeV: Verdict = decodePct <= 5 ? "pass" : "fail";
  const ttftV: Verdict = ttftPct <= 10 ? "pass" : "fail";
  const toolV: Verdict = toolPts <= 1.5 ? "pass" : "fail";
  const repeatV: Verdict = repeatPct > 10 ? "fail" : repeatPct > 5 ? "warn" : "pass";

  const overall: Verdict =
    decodeV === "fail" || ttftV === "fail" || toolV === "fail" || repeatV === "fail"
      ? "fail"
      : repeatV === "warn"
        ? "warn"
        : "pass";

  const rules = [
    {
      id: "decode",
      name: "Decode tok/s (C1, C4, C8)",
      rule: "Within 5% of claim",
      val: decodePct,
      max: 12,
      limit: 5,
      step: 0.2,
      unit: "%",
      verdict: decodeV,
      verdictText: decodeV === "pass" ? "Pass" : "Fail (>5%)",
      onChange: (n: number) => { setPreset("custom"); setDecodePct(n); },
    },
    {
      id: "ttft",
      name: "Time to first token (TTFT)",
      rule: "Within 10% of claim",
      val: ttftPct,
      max: 18,
      limit: 10,
      step: 0.5,
      unit: "%",
      verdict: ttftV,
      verdictText: ttftV === "pass" ? "Pass" : "Fail (>10%)",
      onChange: (n: number) => { setPreset("custom"); setTtftPct(n); },
    },
    {
      id: "tool",
      name: "Tool-Eval Hard score",
      rule: "Within 1.5 points",
      val: toolPts,
      max: 3.5,
      limit: 1.5,
      step: 0.1,
      unit: " pts",
      verdict: toolV,
      verdictText: toolV === "pass" ? "Pass" : "Fail (>1.5)",
      onChange: (n: number) => { setPreset("custom"); setToolPts(n); },
    },
    {
      id: "repeat",
      name: "Repeat spread (3+ runs)",
      rule: ">5% flagged, >10% fails",
      val: repeatPct,
      max: 14,
      limit: 10,
      warnAt: 5,
      step: 0.2,
      unit: "%",
      verdict: repeatV,
      verdictText: repeatV === "pass" ? "Clean" : repeatV === "warn" ? "Flagged (>5%)" : "Fail (>10%)",
      onChange: (n: number) => { setPreset("custom"); setRepeatPct(n); },
    },
  ];

  const activeScenario = SCENARIOS.find((s) => s.id === preset);

  return (
    <div className="card space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Icon name="sliders" size={18} className="text-gold" />
            Interactive pass-band checker
          </h3>
          <p className="text-sm text-muted">
            Test how an independent re-run is judged against the original claim.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs uppercase text-muted">Verdict:</span>
          {verdictBadge(
            overall,
            overall === "pass" ? "Verified match" : overall === "warn" ? "Pass with noise flag" : "Verification fails",
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Verification presets">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => applyScenario(s)}
            aria-pressed={preset === s.id}
            data-active={preset === s.id}
            className="quant-chip"
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {rules.map((r) => {
          const pct = Math.min(100, (r.val / r.max) * 100);
          const limitPct = (r.limit / r.max) * 100;
          const warnPct = r.warnAt ? (r.warnAt / r.max) * 100 : null;
          const fillColor =
            r.verdict === "fail" ? "var(--bad)" : r.verdict === "warn" ? "var(--gold)" : "var(--good)";

          return (
            <div key={r.id} className="rounded-xl border border-line bg-bg p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <label htmlFor={`tol-${r.id}`} className="block text-sm font-semibold text-ink">
                    {r.name}
                  </label>
                  <p className="text-xs text-muted">{r.rule}</p>
                </div>
                {verdictBadge(r.verdict, r.verdictText)}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-muted">Measured delta</span>
                  <span className="font-semibold text-ink">
                    {r.val.toFixed(1)}
                    {r.unit}
                  </span>
                </div>
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-panel2" aria-hidden="true">
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{ width: `${pct}%`, background: fillColor }}
                  />
                  {warnPct !== null && (
                    <span
                      className="absolute top-0 bottom-0 w-[2px] bg-gold"
                      style={{ left: `${warnPct}%` }}
                    />
                  )}
                  <span
                    className="absolute top-0 bottom-0 w-[2px] bg-ink"
                    style={{ left: `${limitPct}%` }}
                  />
                </div>
                <input
                  id={`tol-${r.id}`}
                  type="range"
                  min={0}
                  max={r.max}
                  step={r.step}
                  value={r.val}
                  onChange={(e) => r.onChange(Number(e.target.value))}
                  className="tol-slider w-full"
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-muted">
        {activeScenario
          ? activeScenario.summary
          : overall === "pass"
            ? "Custom check: all four tolerances sit inside the v0.1 pass band."
            : overall === "warn"
              ? "Custom check: repeat spread is between 5% and 10%, so reviewers see a noise flag."
              : "Custom check: at least one metric crossed its v0.1 hard limit."}
      </p>
    </div>
  );
}

const GROUPS = Object.keys(SCHEMA);

export function SchemaExplorer() {
  const [group, setGroup] = useState<string>("All");
  const [status, setStatus] = useState<"all" | "active" | "planned">("all");
  const [query, setQuery] = useState("");

  const allRows = useMemo(
    () =>
      Object.entries(SCHEMA).flatMap(([cat, rows]) =>
        rows.map(([field, type, owner]) => ({
          cat,
          field,
          type,
          planned: PLANNED_V02.has(field),
          owner: PLANNED_V02.has(field) ? "Planned for v0.2" : owner,
        })),
      ),
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (group !== "All" && r.cat !== group) return false;
      if (status === "active" && r.planned) return false;
      if (status === "planned" && !r.planned) return false;
      if (!q) return true;
      return (
        r.field.toLowerCase().includes(q) ||
        r.type.toLowerCase().includes(q) ||
        r.owner.toLowerCase().includes(q) ||
        r.cat.toLowerCase().includes(q)
      );
    });
  }, [allRows, group, status, query]);

  const activeCount = allRows.filter((r) => !r.planned).length;
  const plannedCount = allRows.length - activeCount;

  return (
    <div className="card space-y-4">
      <div className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Schema groups">
          {["All", ...GROUPS].map((g) => {
            const count = g === "All" ? allRows.length : SCHEMA[g].length;
            return (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={group === g}
                data-active={group === g}
                onClick={() => setGroup(g)}
                className="quickpick"
              >
                {g} <span className="font-mono text-xs opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter fields or types..."
            aria-label="Filter schema fields"
            className="w-full rounded-lg border border-line-strong bg-bg py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-gold focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Release filter">
          <button
            type="button"
            onClick={() => setStatus("all")}
            aria-pressed={status === "all"}
            data-active={status === "all"}
            className="quant-chip"
          >
            All ({allRows.length})
          </button>
          <button
            type="button"
            onClick={() => setStatus("active")}
            aria-pressed={status === "active"}
            data-active={status === "active"}
            className="quant-chip"
          >
            Active v0.1 ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setStatus("planned")}
            aria-pressed={status === "planned"}
            data-active={status === "planned"}
            className="quant-chip"
          >
            Planned v0.2 ({plannedCount})
          </button>
        </div>
        <p className="font-mono text-xs text-muted">
          Showing {filtered.length} of {allRows.length} fields
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-line bg-bg p-6 text-center text-sm text-muted">
          No schema fields match &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <>
          {/* Mobile stacked list: zero horizontal scroll */}
          <ul className="space-y-2.5 md:hidden">
            {filtered.map((r) => (
              <li key={r.field} className="rounded-lg border border-line bg-bg p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-sm font-semibold text-ink">{r.field}</code>
                  <span
                    className={
                      r.planned
                        ? "rounded border border-line-strong bg-panel2 px-1.5 py-0.5 font-mono text-[11px] text-muted"
                        : "rounded border border-gold/40 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-gold"
                    }
                  >
                    {r.planned ? "v0.2" : "v0.1"}
                  </span>
                </div>
                <p className="font-mono text-xs text-muted">{r.type}</p>
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>{r.cat}</span>
                  <span>{r.owner}</span>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-line bg-bg md:block">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">ReceiptBench result.json schema fields</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Field</th>
                  <th scope="col" className="th">Group</th>
                  <th scope="col" className="th">Type</th>
                  <th scope="col" className="th">Source</th>
                  <th scope="col" className="th text-right">Spec</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.field}>
                    <th scope="row" className="td text-left font-mono text-xs font-semibold text-ink">
                      {r.field}
                    </th>
                    <td className="td font-mono text-xs text-muted">{r.cat}</td>
                    <td className="td whitespace-normal font-mono text-xs text-muted">{r.type}</td>
                    <td className="td whitespace-normal text-xs text-muted">{r.owner}</td>
                    <td className="td text-right">
                      <span
                        className={
                          r.planned
                            ? "rounded border border-line-strong bg-panel2 px-1.5 py-0.5 font-mono text-[11px] text-muted"
                            : "rounded border border-gold/40 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-gold"
                        }
                      >
                        {r.planned ? "v0.2" : "v0.1"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
