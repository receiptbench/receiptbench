import { loadKeys, readEvidence } from "./evidence.ts";
import { spreadPct } from "./format.ts";
import { median } from "./stats.ts";
import type { LoadGrid, MetricKey, Run, TaskEvidence } from "./types";

export const INDEX_VERSIONS = ["0.6", "0.5", "0.4"] as const;
export type IndexVersion = (typeof INDEX_VERSIONS)[number];
export const CURRENT_INDEX = INDEX_VERSIONS[0];
export function isIndexVersion(value: unknown): value is IndexVersion {
  return INDEX_VERSIONS.some(version => version === value);
}
export const indexMethod = (version: IndexVersion) =>
  version === CURRENT_INDEX ? "/standard#ranking" : "/standard#ranking-v" + version.replace(".", "");

/** Long-prompt comprehension is still pending for every version. */
export const INDEX_PARTS = [
  { key: "tools", label: "Accuracy", max: 80 },
  { key: "timing", label: "Task speed", max: 10 },
] as const;
const PREVIOUS_PARTS = [
  { key: "tools", label: "Tool use", max: 50 },
  { key: "timing", label: "On time", max: 15 },
  { key: "solo", label: "One user", max: 10 },
  { key: "shared", label: "Shared server", max: 10 },
  { key: "stability", label: "Stability", max: 5 },
] as const;
export const indexParts = (version: IndexVersion) => version === "0.6" ? INDEX_PARTS : PREVIOUS_PARTS;
export const INDEX_MAX = INDEX_PARTS.reduce((sum, part) => sum + part.max, 0);
export const INDEX_PENDING = 10;
const weights = Object.fromEntries(PREVIOUS_PARTS.map(({ key, max }) => [key, max]));

const clamp = (n: number) => Math.max(0, Math.min(1, n));
// Targets, first-token wait and all non-throughput points are fixed across these versions.
export function speedCredit(value: number, target: number, version: "0.4" | "0.5") {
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

export function timingCredit(seconds: number) {
  return 1 / (1 + Math.max(0, seconds - 2) / 15);
}

function passes(tasks: TaskEvidence, start: number, end: number) {
  const times: number[] = [];
  for (let i = start; i < end; i++) {
    if (tasks.points[i] === 2) times.push(tasks.centiseconds[i] / 100);
  }
  // Sum equal distributions in the same order so a permutation cannot break a tie.
  times.sort((a, b) => a - b);
  const credit = times.reduce((sum, t) => sum + timingCredit(t), 0);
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

/** Keep the same eligibility checks across versions, including the signed repeat grid. */
export function provisionalIndex(run: Run, version: IndexVersion = CURRENT_INDEX) {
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

  const worst = maxDeviationPct(grid);
  if (worst === null) return null;

  if (version === "0.6") {
    // Every scheduled task counts equally. Sum all times together so moving
    // an identical full pass between core and hard cannot change a tie.
    const { count, credit } = passes(tasks, 0, 109);
    const hardPasses = tasks.points.slice(69).filter(score => score === 2).length;
    const tools = INDEX_PARTS[0].max * count / 109;
    const timing = INDEX_PARTS[1].max * credit / 109;
    return {
      version, total: tools + timing, tools, timing,
      corePasses: count - hardPasses, hardPasses, spreadPct: worst,
    };
  }

  const speed = (value: number, target: number) => speedCredit(value, target, version);
  const core = passes(tasks, 0, 69), hard = passes(tasks, 69, 109);
  const tools = weights.tools * weighted(core.count, hard.count);
  const timing = weights.timing * weighted(core.credit, hard.credit);
  const solo = weights.solo * (0.5 * clamp((3000 - wait) / 2700)
    + 0.25 * speed(draft, 100) + 0.25 * speed(adv, 80));
  const shared = weights.shared * (speed(c4, 200) + speed(c8, 300)) / 2;
  const stability = weights.stability * clamp((10 - worst) / 7);
  return {
    version, total: tools + timing + solo + shared + stability,
    tools, timing, solo, shared, stability,
    corePasses: core.count, hardPasses: hard.count, spreadPct: worst,
  };
}

/** Present only the terms that earned points in the selected formula. */
export function scoredParts(index: NonNullable<ReturnType<typeof provisionalIndex>>) {
  return index.version === "0.6"
    ? INDEX_PARTS.map(part => ({ ...part, value: index[part.key] }))
    : PREVIOUS_PARTS.map(part => ({ ...part, value: index[part.key] }));
}
