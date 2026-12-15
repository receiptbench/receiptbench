"use client";

import { useState, type ReactNode } from "react";
import { defaults, engineId, mix, modeName, profile, waitScope, type View } from "@/lib/board";
import { resolveFidelity } from "@/lib/fidelity";
import { chips, filterCounts, filterPatch, resetFilters } from "@/lib/filters";
import { CERT_FILTERS } from "@/lib/levels";
import type { Run } from "@/lib/types";
import { Mark, type Controls } from "./BoardControls";

const fields = {
  engine: ["Engine", engineId],
  quant: ["Quantization", (r: Run) => r.quant],
  spec: ["Speculative decoding", (r: Run) => r.software.spec_decoding || "none"],
  fidelity: ["Fidelity", (r: Run) => resolveFidelity(r).tier],
  submitter: ["Contributor", (r: Run) => r.submitter],
} as const;

function Section({ title, hint, icon, active, children }: {
  title: string;
  hint: string;
  icon: "tune" | "check" | "bars";
  active: number;
  children: ReactNode;
}) {
  return (
    <details className="filter-section">
      <summary>
        <span className="filter-icon"><Mark k={icon} /></span>
        <span><strong>{title}</strong><small>{hint}</small></span>
        {active > 0 && <span className="filter-count">{active}<span className="sr-only"> active</span></span>}
        <Mark k="right" />
      </summary>
      <div className="filter-body">{children}</div>
    </details>
  );
}

export function FilterForm({ s, change, runs }: Controls & { runs: Run[] }) {
  const [draft, setDraft] = useState(s);
  const perf = mix(s) || profile(s) === "solo";
  const [limits, setLimits] = useState({
    floor: String(s.floor || ""), ctx: String(s.ctx || ""), wait: String(s.wait || ""),
  });
  const update = (patch: Partial<View>) => setDraft(prev => ({ ...prev, ...patch }));
  const { matches, options } = filterCounts(runs, draft);
  const active = chips(draft);
  const count = (...keys: (keyof View)[]) => active.filter(x => keys.includes(x.k)).length;
  const select = (key: keyof typeof fields) => {
    const [title, read] = fields[key];
    const values = [...new Set([...runs.map(read), draft[key]].filter(Boolean))].sort();
    return (
      <label>{title}
        <select name={key} className="rb-input" value={draft[key]} onChange={e => update({ [key]: e.target.value })}>
          <option value="">Any</option>
          {values.map(v => <option key={v}>{v}</option>)}
        </select>
      </label>
    );
  };
  const number = (key: keyof typeof limits, label: string, max: number, step: number) => (
    <label>{label}
      <input name={key} className="rb-input" type="number" min={0} max={max} step={step}
        placeholder="Any" value={limits[key]}
        onChange={e => {
          const value = e.target.value;
          setLimits({ ...limits, [key]: value });
          update({ [key]: Number(value) });
        }} />
    </label>
  );
  return (
    <form className="filter-form" method="dialog"
      onInvalidCapture={e => {
        const section = (e.target as HTMLElement).closest("details");
        if (section) section.open = true;
      }}
      onSubmit={() => change(filterPatch(s, draft))}>
      <div className="filter-scroll">
        {active.some(x => x.k === "q" || x.k === "ids") && (
          <div className="rb-row filter-extra">
            {active.filter(x => x.k === "q" || x.k === "ids").map(x => (
              <button type="button" className="rb-chip" aria-label={"Remove " + x.label} key={x.k}
                onClick={() => update({ [x.k]: "" })}>{x.label}<Mark k="close" size={14} /></button>
            ))}
          </div>
        )}
        <fieldset className="filter-families">
          <legend>Model family</legend>
          {options.length > 6 || options.some(o => o.model.length > 15) ? (
            <select className="rb-input" name="model" aria-label="Model family" value={draft.model}
              onChange={e => update({ model: e.target.value })}>
              {options.map(o => <option key={o.model} value={o.model}>{o.model || "All models"} ({o.count})</option>)}
            </select>
          ) : (
            <div className="family-grid">
              {options.map(({ model, count }) => (
                <label key={model}>
                  <input type="radio" className="sr-only" name="model" value={model}
                    checked={model === draft.model} onChange={() => update({ model })} />
                  {model === draft.model && <Mark k="tick" size={15} />}
                  <span>{model || "All models"}</span>
                  <small>{count}<span className="sr-only"> {count === 1 ? "run" : "runs"}</span></small>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <Section title="Setup" hint="Engine, quantization, decoding and fidelity" icon="tune"
          active={count("engine", "quant", "spec", "fidelity")}>
          {select("engine")}
          {select("quant")}
          {select("spec")}
          {select("fidelity")}
        </Section>
        <Section title="Evidence" hint="Contributor, verification and task warnings" icon="check"
          active={count("submitter", "cert", "clean", "complete")}>
          {select("submitter")}
          <label>Evidence level
            <select className="rb-input" name="cert" value={draft.cert} onChange={e => update({ cert: e.target.value })}>
              {CERT_FILTERS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="filter-check"><input type="checkbox" name="clean" checked={draft.clean}
            onChange={e => update({ clean: e.target.checked })} />No reported Tool-Eval warnings</label>
          <label className="filter-check"><input type="checkbox" name="complete" checked={draft.complete}
            onChange={e => update({ complete: e.target.checked })} />All 109 tasks graded</label>
          <small>Warnings and grades use {modeName(s).toLowerCase()}.</small>
        </Section>
        <Section title="Limits" hint={perf ? "Minimum score, context and maximum wait" : "Minimum score and context length"}
          icon="bars" active={count("floor", "ctx", "wait")}>
          <label>Minimum based on
            <select name="base" className="rb-input" value={draft.base}
              onChange={e => update({ base: e.target.value as View["base"] })}>
              <option value="points">Tool points</option>
              <option value="passes">Full passes</option>
              <option value="grade">Reported grade (thinking off)</option>
            </select>
          </label>
          {number("floor", "Minimum % · all 109 tasks", 100, 0.01)}
          {number("ctx", "Minimum context in tokens", 100000000, 1)}
          {perf && number("wait", "Max. repeat p50 in ms", 1000000000, 0.01)}
          <small>Leave limits blank for any result. The reported grade always uses thinking off.
            Tool points and full passes use {modeName(s).toLowerCase()}.
            {perf && " Every repeat median for " + waitScope(s) + " must meet the wait limit. Changing workloads or stream count clears it."}
          </small>
        </Section>
      </div>
      <div className="filter-footer">
        <button type="button" className="rb-link" onClick={() => {
          update({ ...resetFilters, base: defaults.base });
          setLimits({ ctx: "", wait: "", floor: "" });
        }}>Clear filters</button>
        <button className="rb-btn primary" type="submit">
          <span aria-live="polite" aria-atomic="true">Show {matches} {matches === 1 ? "run" : "runs"}</span>
        </button>
      </div>
    </form>
  );
}
