"use client";

import { useState } from "react";
import { SCHEMA } from "@/lib/schema";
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
    summary: "The numbers meet these limits. Identity and revision checks still apply.",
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
      name: "Largest change across the four throughput rates",
      rule: "Within 5% of claim",
      val: decodePct,
      max: 12,
      limit: 5,
      step: 0.1,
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
      step: 0.1,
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
      step: 0.1,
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
          <span className="font-mono text-xs uppercase text-muted">Numeric check</span>
          {verdictBadge(
            overall,
            overall === "pass" ? "Within numeric limits" : overall === "warn" ? "Within limits with a flag" : "Outside numeric limits",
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

      <p className="text-xs text-muted" role="status">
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
const SCHEMA_FIELDS = Object.entries(SCHEMA).flatMap(([category, rows]) =>
  rows.map(([field, type, source]) => ({ category, field, type, source })),
);

export function SchemaExplorer() {
  const [group, setGroup] = useState("All");
  const [query, setQuery] = useState("");

  const search = query.trim().toLowerCase();
  const filtered = SCHEMA_FIELDS.filter(({ category, field, type, source }) =>
    (group === "All" || category === group) &&
    [category, field, type, source].some((value) => value.toLowerCase().includes(search)),
  );

  return (
    <div className="card space-y-4">
      <div className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Schema groups">
          {["All", ...GROUPS].map((g) => {
            const count = g === "All" ? SCHEMA_FIELDS.length : SCHEMA[g].length;
            return (
              <button
                key={g}
                type="button"
                aria-pressed={group === g}
                data-active={group === g}
                onClick={() => setGroup(g)}
                className="quickpick"
              >
                {g} <span className="font-mono text-xs opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64 lg:shrink-0">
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

      <p className="text-sm text-muted" aria-live="polite">
        Showing {filtered.length} of {SCHEMA_FIELDS.length} fields
      </p>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-line bg-bg p-6 text-center text-sm text-muted">
          No schema fields match &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <>
          {/* Keep long dotted paths readable on narrow screens. */}
          <ul className="space-y-2.5 md:hidden">
            {filtered.map((r) => (
              <li key={r.field} className="rounded-lg border border-line bg-bg p-3.5 space-y-1.5">
                <code className="font-mono text-sm font-semibold text-ink [overflow-wrap:anywhere]">{r.field}</code>
                <p className="text-xs text-ink">{r.type}</p>
                <p className="text-xs text-muted">{r.source}</p>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-line bg-bg md:block">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Public runs.jsonl schema fields</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Field</th>
                  <th scope="col" className="th">Group</th>
                  <th scope="col" className="th">Type</th>
                  <th scope="col" className="th">Source &amp; availability</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.field}>
                    <th scope="row" className="td text-left font-mono text-xs font-semibold text-ink [overflow-wrap:anywhere]">
                      {r.field}
                    </th>
                    <td className="td text-xs text-muted">{r.category}</td>
                    <td className="td whitespace-normal text-xs text-ink">{r.type}</td>
                    <td className="td whitespace-normal text-xs text-muted">{r.source}</td>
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
