import { loadKeys, readEvidence } from "./evidence.ts";
import { spreadPct } from "./format.ts";
import { median } from "./stats.ts";
import type { LoadGrid, MetricKey, Run, TaskEvidence } from "./types";

export type IndexVersion = "0.4" | "0.5";
export const CURRENT_INDEX: IndexVersion = "0.5";
export const indexMethod = (version: IndexVersion) =>
  version === "0.4" ? "/standard#ranking-v04" : "/standard#ranking";

/** ReceiptIndex v0.4 and v0.5. The pending long-prompt test contributes to neither side of the fraction. */
export const INDEX_PARTS = [
  { key: "tools", label: "Tool use", max: 50 },
  { key: "timing", label: "On time", max: 15 },
  { key: "solo", label: "One user", max: 10 },
  { key: "shared", label: "Shared server", max: 10 },
  { key: "stability", label: "Stability", max: 5 },
] as const;
export const INDEX_MAX = INDEX_PARTS.reduce((sum, part) => sum + part.max, 0);
export const INDEX_PENDING = 10;
const weights = Object.fromEntries(INDEX_PARTS.map(({ key, max }) => [key, max]));

const clamp = (n: number) => Math.max(0, Math.min(1, n));
// Targets, first-token wait and all non-throughput points are fixed across these versions.
export function speedCredit(value: number, target: number, version: IndexVersion) {
  return version === "0.4"
    ? clamp(Math.log1p(value) / Math.log1p(target))
    : Math.sqrt(clamp(value / target));
}
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

// The CLI reports the median of the signed repeats rounded to three decimal places.
function matchesMedian(run: Run, key: MetricKey) {
  const observed = run.metrics[key];
  const expected = median(run.repeat_values?.[key] ?? []);
  return observed != null && expected != null && Math.abs(observed - expected) <= 0.000501;
}

function passes(tasks: TaskEvidence, start: number, end: number) {
  const times: number[] = [];
  for (let i = start; i < end; i++) {
    if (tasks.points[i] === 2) times.push(tasks.centiseconds[i] / 100);
  }
  // Sum equal distributions in the same order so a permutation cannot break a tie.
  times.sort((a, b) => a - b);
  const credit = times.reduce((sum, t) => sum + 1 / (1 + Math.max(0, t - 2) / 15), 0);
  return { count: times.length, credit };
}

// Fixed, scheduled denominators. Each hard task is worth about 1.51 core tasks.
const weighted = (core: number, hard: number) => (40 * core / 69 + 35 * hard / 40) / 75;

/** Largest deviation from a workload mean across all six validated repeat groups. */
export function maxDeviationPct(grid?: LoadGrid) {
  if (!grid) return null;
  let worst = 0;
  for (const key of loadKeys) {
    const spread = spreadPct(grid[key].speed);
    if (spread == null || !Number.isFinite(spread)) return null;
    worst = Math.max(worst, 100 * spread);
  }
  return worst;
}

/** A score is comparable only with all five inputs. No fallback to presets or reported grades. */
export function provisionalIndex(run: Run, version: IndexVersion = CURRENT_INDEX) {
  const speed = (value: number, target: number) => speedCredit(value, target, version);
  const evidence = readEvidence(run, run.evidence);
  const tasks = evidence?.no_think, grid = evidence?.grid;
  const {
    c1_draftable_toks: draft, c1_adversarial_toks: adv, c4_agg_toks: c4,
    c8_agg_toks: c8, ttft_ms_p50: wait,
  } = run.metrics;
  if (!tasks || !grid || !positive(draft) || !positive(adv) || !positive(c4) || !positive(c8)
    || wait == null || !Number.isFinite(wait) || wait < 0) return null;
  for (const key of ["c1_draftable_toks", "c1_adversarial_toks", "c4_agg_toks", "c8_agg_toks", "ttft_ms_p50"] as const) {
    if (!matchesMedian(run, key)) return null;
  }

  const core = passes(tasks, 0, 69), hard = passes(tasks, 69, 109);
  const tools = weights.tools * weighted(core.count, hard.count);
  const timing = weights.timing * weighted(core.credit, hard.credit);
  const solo = weights.solo * (0.5 * clamp((3000 - wait) / 2700)
    + 0.25 * speed(draft, 100) + 0.25 * speed(adv, 80));
  const shared = weights.shared * (speed(c4, 200) + speed(c8, 300)) / 2;
  const worst = maxDeviationPct(grid);
  if (worst === null) return null;
  const stability = weights.stability * clamp((10 - worst) / 7);
  return {
    total: tools + timing + solo + shared + stability,
    tools, timing, solo, shared, stability,
    corePasses: core.count, hardPasses: hard.count, spreadPct: worst,
  };
}
