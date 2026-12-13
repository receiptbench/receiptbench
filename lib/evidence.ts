import type { Evidence, LoadGrid, LoadKey, Run, TaskEvidence } from "./types";
import { HARNESSES } from "./harnesses.ts";

const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
function numbers(x: unknown, length: number, min: number, max: number, integer = false): x is number[] {
  return (
    Array.isArray(x) &&
    x.length === length &&
    x.every((n) => Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n)))
  );
}

function tasks(value: unknown, grade: number | null | undefined): TaskEvidence | undefined {
  if (!object(value) || grade == null) return;
  const { points, centiseconds, warnings } = value;
  if (
    !numbers(points, 109, -1, 2, true) ||
    !numbers(centiseconds, 109, 0, 8640000, true) ||
    !Array.isArray(warnings) ||
    warnings.length > 109 ||
    !numbers(warnings, warnings.length, 1, 109, true) ||
    points.some((v, i) => (v === -1) !== (centiseconds[i] === 0))
  )
    return;
  const graded = points.filter((n) => n >= 0);
  const pct = (graded.reduce((sum, v) => sum + v, 0) * 50) / graded.length;
  // Python's round() uses nearest even for exact half points.
  const rounded = pct % 1 === 0.5 && Math.floor(pct) % 2 === 0 ? Math.floor(pct) : Math.round(pct);
  if (new Set(warnings).size !== warnings.length) return;
  if (graded.length < 104 || rounded !== grade) return;
  return { points, centiseconds, warnings };
}

export const loadKeys: LoadKey[] = [
  "draftable_1",
  "draftable_4",
  "draftable_8",
  "adversarial_1",
  "adversarial_4",
  "adversarial_8",
];

function readGrid(x: unknown, r: Run): LoadGrid | undefined {
  const count = r.metrics.repeats;
  if (!object(x) || !count || !Number.isInteger(count) || count < 3 || count > 50) return;
  const grid = {} as LoadGrid;
  for (const key of loadKeys) {
    const group = x[key];
    if (
      !object(group) ||
      !numbers(group.speed, count, Number.MIN_VALUE, 1e9) ||
      !numbers(group.wait, count, 0, 1e9)
    )
      return;
    grid[key] = { speed: group.speed, wait: group.wait };
  }
  const raw = r.repeat_values;
  const matches = (values: number[] | undefined, actual: number[]) =>
    values?.length === count && values.every((v, i) => Math.abs(v - actual[i]) <= 0.000501);
  if (
    !matches(raw?.c1_draftable_toks, grid.draftable_1.speed) ||
    !matches(raw?.c1_adversarial_toks, grid.adversarial_1.speed) ||
    !matches(raw?.ttft_ms_p50, grid.draftable_1.wait)
  )
    return;
  for (const n of [4, 8] as const) {
    const paired = grid[`draftable_${n}`].speed.map((v, i) => (v + grid[`adversarial_${n}`].speed[i]) / 2);
    if (!matches(raw?.[`c${n}_agg_toks`], paired)) return;
  }
  return grid;
}

/** Optional evidence must never disqualify an otherwise valid receipt. Rebuild every field. */
export function readEvidence(r: Run, raw: unknown): Evidence | undefined {
  if (
    !object(raw) ||
    raw.version !== 1 ||
    r.hidden ||
    r.example ||
    r.cert_level === "submitted" ||
    !HARNESSES.every((h) => r.harnesses?.[h.name]?.head === h.commit)
  )
    return;
  const e: Evidence = { version: 1 };
  for (const mode of ["no_think", "think"] as const) {
    const t = tasks(raw[mode], r.metrics.tool_eval_hard_score?.[mode]);
    if (t) e[mode] = t;
  }
  e.grid = readGrid(raw.grid, r);
  const n = raw.prompt_tokens;
  if (typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 1e6) e.prompt_tokens = n;
  return e;
}
