import { defaults, mix, modelFamily, modelOptions, profile, reasons, waitScope, type View } from "./board.ts";
import type { Run } from "./types";

const filters = [
  "model",
  "engine",
  "quant",
  "spec",
  "fidelity",
  "submitter",
  "q",
  "cert",
  "floor",
  "ctx",
  "wait",
  "clean",
  "complete",
  "ids",
] as const;
type Key = (typeof filters)[number];
export const resetFilters = Object.fromEntries(filters.map((k) => [k, defaults[k]])) as Pick<View, Key>;

// Undo the last meaningful change without overwriting later view or sort choices.
const compatibleOrder = (m: View["m"], sort: View["sort"]) =>
  m === "index" || ["rank", "name", "points", "warnings"].includes(sort);

export function boardChange(view: View, patch: Partial<View>, pending: Partial<View> | null = null) {
  const next = { ...view, ...patch };
  if (!compatibleOrder(next.m, next.sort)) {
    next.sort = "rank";
    next.reverse = false;
  }
  if (next.m !== view.m && patch.wait === undefined) next.wait = 0;
  if (next.m === "index" && next.table) next.set = "all";
  const changed = (Object.keys(next) as (keyof View)[]).filter(k => next[k] !== view[k]);
  const transient = ["sel", "table", "full", "curve", "tradeoffs", "sort", "reverse", "group", "history"];
  if (changed.some(k => !transient.includes(k))) {
    return { next, undo: Object.fromEntries(changed.map(k => [k, view[k]])) as Partial<View> };
  }
  if (!pending || !changed.length) return { next, undo: pending };
  const undo = { ...pending };
  for (const key of changed) {
    if (key === "sort" || key === "reverse") {
      // An Index-only measurement cannot be carried over to a chart workload.
      if (compatibleOrder(undo.m ?? view.m, next.sort)) {
        delete undo.sort;
        delete undo.reverse;
      } else {
        undo.sort ??= view.sort;
        undo.reverse ??= view.reverse;
      }
    } else delete undo[key];
  }
  return { next, undo };
}

// Clearing the selection must not switch hardware, formula, time limit or grouping.
export function filterPatch(view: View, next: View): Partial<View> {
  return {
    ...Object.fromEntries(filters.map(k => [k, next[k]])),
    base: next.base,
    ...(next.model !== view.model || next.q !== view.q || next.ids !== view.ids ? { sel: "" } : {}),
  };
}

// Preview with the same eligibility rules as the board. Only lift the family
// constraint when counting the options to keep alternative models available.
export function filterCounts(runs: Run[], draft: View) {
  const anyModel = { ...draft, model: "" };
  const counts = new Map<string, number>();
  let all = 0;
  for (const r of runs) {
    if (!draft.history && r.latest_run_id) continue;
    if (reasons(r, anyModel).length) continue;
    const key = modelFamily(r).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
    all++;
  }
  const count = (model: string) => model ? counts.get(model.toLowerCase()) ?? 0 : all;
  const families = modelOptions(runs, draft.model);
  return {
    matches: count(draft.model),
    options: ["", ...families].map(model => ({ model, count: count(model) })),
  };
}

export function chips(s: View) {
  const labels: Partial<Record<(typeof filters)[number], string>> = {
    model: "Model · " + s.model,
    q: "Search · " + s.q,
    floor: { points: "Tool points", passes: "Full passes", grade: "Reported grade (thinking off)" }[s.base] + " ≥ " + s.floor + "%",
    ctx: "Context ≥ " + s.ctx,
    wait: waitScope(s) + " · each p50 ≤ " + s.wait + " ms",
    clean: "Zero warnings",
    complete: "109 graded",
    ids: "Shared selection",
    cert: s.cert === "reference" ? "Reference only" : "Verified and up",
    engine: "Engine · " + s.engine,
    quant: "Quant · " + s.quant,
    fidelity: "Fidelity · " + s.fidelity,
    spec: "Decoding · " + s.spec,
    submitter: "@" + s.submitter,
  };
  return filters
    .filter((k) => s[k] !== defaults[k] && (k !== "wait" || mix(s) || profile(s) === "solo"))
    .map((k) => ({ k, label: labels[k] ?? String(s[k]) }));
}
