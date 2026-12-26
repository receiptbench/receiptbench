import { resolveDivision } from "./divisions.ts";
import { loadKeys, readEvidence } from "./evidence.ts";
import { spreadPct } from "./format.ts";
import { isRanked } from "./levels.ts";
import { median } from "./stats.ts";
import type { LoadGrid, MetricKey, Run, TaskEvidence } from "./types";

export const INDEX_VERSIONS = ["0.8", "0.7", "0.6", "0.5", "0.4"] as const;
export type IndexVersion = (typeof INDEX_VERSIONS)[number];
/** Default leaderboard index. Switch to "0.7" to revert the default immediately. */
export const CURRENT_INDEX = INDEX_VERSIONS[0];
export function isIndexVersion(value: unknown): value is IndexVersion {
  return INDEX_VERSIONS.some(version => version === value);
}
export const indexMethod = (version: IndexVersion) =>
  version === CURRENT_INDEX ? "/standard#ranking" : "/standard#ranking-v" + version.replace(".", "");

/** Full 100-point v0.8 structure (Candidate B: 70 / 12 / 10 / 8). Earlier scales are frozen. */
export const V08_PARTS = [
  { key: "quality", label: "Quality & safety", max: 70 },
  { key: "smoothness", label: "Smoothness & tail", max: 12 },
  { key: "speed", label: "Speed", max: 10 },
  { key: "context", label: "Long context", max: 8 },
] as const;
const V07_PARTS = [
  { key: "tools", label: "Accuracy", max: 90 },
  { key: "timing", label: "Task speed", max: 10 },
] as const;
const V06_PARTS = [
  { key: "tools", label: "Accuracy", max: 80 },
  V07_PARTS[1],
] as const;
const PREVIOUS_PARTS = [
  { key: "tools", label: "Tool use", max: 50 },
  { key: "timing", label: "On time", max: 15 },
  { key: "solo", label: "One user", max: 10 },
  { key: "shared", label: "Shared server", max: 10 },
  { key: "stability", label: "Stability", max: 5 },
] as const;
export const INDEX_PARTS = V08_PARTS;

export const V08_BUNDLE1_MAX = 83;
export const V08_PENDING_BUNDLE2 = 11;
export const V08_PENDING_LONG_CONTEXT = 6;
export const V08_SAFETY_CAP = 75;
export const V08_WARNING_CAP_THRESHOLD = 5;
export const V08_CUTOVER_MIN_SUBMITTERS = 3;
export const V08_CUTOVER_MIN_RUNS = 5;
export const V08_BASELINE = `The board scales ${V08_BUNDLE1_MAX} points to 100. Another ${V08_PENDING_BUNDLE2} for latency and context and ${V08_PENDING_LONG_CONTEXT} for long prompts are in preview.`;
const V08_DENOM = 69 * 1 + 40 * 1.5; // 129 fixed weighted task denominator

export function isV08Index(version: IndexVersion): version is "0.8" {
  return version === "0.8";
}
export function isTaskIndex(version: IndexVersion): version is "0.7" | "0.6" {
  return version === "0.7" || version === "0.6";
}
const taskParts = (version: "0.7" | "0.6") => version === "0.7" ? V07_PARTS : V06_PARTS;
export function indexParts(version: "0.8"): typeof V08_PARTS;
export function indexParts(version: "0.7"): typeof V07_PARTS;
export function indexParts(version: "0.6"): typeof V06_PARTS;
export function indexParts(version: "0.7" | "0.6"): typeof V07_PARTS | typeof V06_PARTS;
export function indexParts(version: "0.5" | "0.4"): typeof PREVIOUS_PARTS;
export function indexParts(version: IndexVersion): typeof V08_PARTS | typeof V07_PARTS | typeof V06_PARTS | typeof PREVIOUS_PARTS;
export function indexParts(version: IndexVersion) {
  if (isV08Index(version)) return V08_PARTS;
  return isTaskIndex(version) ? taskParts(version) : PREVIOUS_PARTS;
}
export const indexMax = (version: IndexVersion) => indexParts(version).reduce<number>((sum, part) => sum + part.max, 0);
/**
 * Unmeasured baseline points on bundle/1 receipts.
 * For v0.8, the shared board holds back 11 bundle/2 and 6 long-prompt points.
 */
export const indexPending = (version: IndexVersion) =>
  version === "0.8" ? V08_PENDING_BUNDLE2 + V08_PENDING_LONG_CONTEXT : version === "0.7" ? 0 : 10;
export const INDEX_MAX = indexMax(CURRENT_INDEX);
const weights = Object.fromEntries(PREVIOUS_PARTS.map(({ key, max }) => [key, max]));

const clamp = (n: number) => Math.max(0, Math.min(1, n));
// Targets, first-token wait and all non-throughput points are fixed across these versions.
export function speedCredit(value: number, target: number, version: "0.4" | "0.5") {
  return version === "0.4"
    ? clamp(Math.log1p(value) / Math.log1p(target))
    : Math.sqrt(clamp(value / target));
}
/** Hyperbolic lower-is-better curve: 1.0 for val <= grace, 0.5 at val == half. */
export function hypCredit(value: number, grace: number, half: number) {
  if (!Number.isFinite(value) || !Number.isFinite(grace) || !Number.isFinite(half) || half <= grace) return 0;
  if (value <= grace) return 1;
  return 1 / (1 + (value - grace) / (half - grace));
}
/** Logarithmic diminishing-returns throughput curve in [0, 1], capped at anchor. */
export function logDimCredit(value: number, ref: number, anchor: number) {
  if (!Number.isFinite(value) || !Number.isFinite(ref) || !Number.isFinite(anchor) || value <= 0 || ref <= 0 || anchor <= 0) return 0;
  return Math.log1p(Math.min(value, anchor) / ref) / Math.log1p(anchor / ref);
}
/** Relative log2 verified context preservation from 32K floor to native context. */
export function contextCredit(probedCtx: number, nativeCtx: number) {
  const floor = 32768;
  if (!Number.isFinite(probedCtx) || !Number.isFinite(nativeCtx) || nativeCtx <= 0 || probedCtx < floor) return 0;
  if (nativeCtx <= floor || probedCtx >= nativeCtx) return 1;
  return Math.log2(probedCtx / floor) / Math.log2(nativeCtx / floor);
}
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const nonNegative = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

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

function modeStats(tasks: TaskEvidence) {
  let core = 0, hard = 0, graded = 0;
  for (let i = 0; i < 109; i++) {
    const p = tasks.points[i];
    if (p >= 0) graded++;
    if (p === 2) {
      if (i < 69) core++;
      else hard++;
    }
  }
  return { core, hard, passes: core + hard, graded, ungraded: 109 - graded, warnings: tasks.warnings.length };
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

/** Optional telemetry from bundle/2 runs. */
export type V08Telemetry = {
  ttftP95Ms?: number | null;
  itlC1P99Ms?: number | null;
  itlC8P95Ms?: number | null;
  staggerMaxGapMs?: number | null;
  probedContext?: number | null;
  nativeContext?: number | null;
  replayPromptTokens?: number | null;
  prefixReplayMinOk?: boolean | null;
  replayReuseRatio?: number | null;
  replayParityMatch?: boolean | null;
  reqErrOrTrunc?: number | null;
  malformedSse?: number | null;
};

export type V08Options = {
  /** Include Thinking ON (35 pts) when present in validated evidence. Defaults to true. */
  includeThink?: boolean;
  /**
   * Explicit v0.8-compat (Think OFF only) mode: maps Think OFF to 70 pts and -1.00/warning
   * to match single-mode reference slices. Never enabled by default.
   */
  rescaleSingleMode?: boolean;
  /**
   * Include raw 32K cold prefill (3 pts) and warm replay (3 pts) when measured.
   * Disabled by default on bundle/1 so legacy runs missing 32K cannot gain a
   * higher normalized score by omitting a weak probe, and so warm replay is not
   * credited without cache-reuse parity.
   */
  includeLongContext?: boolean;
  /**
   * Require verified cache-reuse ratio (>= 0.80) and greedy output parity to award
   * warm 32K replay points when `includeLongContext` is true. Defaults to true
   * (bundle/2 rule); pass false only for the explicit CLI 0.3.0 preview slice.
   */
  requireReplayParity?: boolean;
  /** Optional bundle/2 telemetry fields (11 pts + stream error deductions). */
  telemetry?: V08Telemetry;
  /**
   * Opt in to reading verified bundle/2 telemetry directly from the run (plus parity-checked
   * 32K long-context points) for full 100/100 breakdowns. Defaults to false so the shared
   * leaderboard stays strictly on the 83/100 baseline until the 3-submitter / 5-run cutover.
   */
  includeBundle2?: boolean;
};

export function isBundle2Run(run: Run): boolean {
  return run.bundle_format === "receiptbench-bundle/2";
}

/** Extract validated bundle/2 scoring telemetry from a run, or undefined for bundle/1. */
export function extractBundle2Telemetry(run: Run): V08Telemetry | undefined {
  if (!isBundle2Run(run) || !run.bundle2_telemetry || typeof run.bundle2_telemetry !== "object") return undefined;
  const b = run.bundle2_telemetry;
  const tel: V08Telemetry = {};
  if (nonNegative(b.ttft_p95_ms)) tel.ttftP95Ms = b.ttft_p95_ms;
  if (nonNegative(b.itl_chunk_p99_c1_ms)) tel.itlC1P99Ms = b.itl_chunk_p99_c1_ms;
  if (nonNegative(b.itl_chunk_p95_c8_ms)) tel.itlC8P95Ms = b.itl_chunk_p95_c8_ms;
  if (nonNegative(b.staggered_c4_max_gap_ms)) tel.staggerMaxGapMs = b.staggered_c4_max_gap_ms;
  if (b.probed_ctx_source === "usage" && nonNegative(b.probed_context_window)) {
    tel.probedContext = b.probed_context_window;
  }
  if (positive(b.native_context_window)) tel.nativeContext = b.native_context_window;
  if (positive(b.replay_prompt_tokens)) tel.replayPromptTokens = b.replay_prompt_tokens;
  if (typeof b.prefix_replay_min_ok === "boolean") tel.prefixReplayMinOk = b.prefix_replay_min_ok;
  if (typeof b.replay_reuse_ratio === "number" && Number.isFinite(b.replay_reuse_ratio) &&
      b.replay_reuse_ratio >= 0 && b.replay_reuse_ratio <= 1.0001) {
    tel.replayReuseRatio = b.replay_reuse_ratio;
  }
  if (typeof b.replay_parity_match === "boolean") tel.replayParityMatch = b.replay_parity_match;
  const reqErr = nonNegative(b.requests_err) ? b.requests_err : 0;
  const trunc = nonNegative(b.truncated_streams) ? b.truncated_streams : 0;
  if (b.requests_err != null || b.truncated_streams != null) tel.reqErrOrTrunc = reqErr + trunc;
  if (nonNegative(b.malformed_sse_lines)) tel.malformedSse = b.malformed_sse_lines;
  return tel;
}

export type V08Score = {
  version: "0.8";
  /** Scaled score out of 100 (capped at 75 when safetyCapped is true). */
  total: number;
  /** Scaled score out of 100 before the 75-point safety cap. */
  uncappedTotal: number;
  /** Exact earned points across measured fields only (never includes unmeasured fields). */
  raw: number;
  /** Maximum possible points across measured fields only. */
  measuredMax: number;
  /** Total unmeasured points out of 100 (100 - measuredMax). */
  pending: number;
  /** Bundle/2 points outside the baseline: 9 tail smoothness + 2 verified context. */
  pendingBundle2: number;
  /** Unmeasured or held-out 32K cold prefill / warm replay points (up to 6). */
  pendingLongContext: number;
  /** Unmeasured Thinking ON points (35 if absent, else 0). */
  pendingThink: number;
  quality: number;
  smoothness: number;
  speed: number;
  context: number;
  pillarMax: { quality: number; smoothness: number; speed: number; context: number };
  mode: "dual" | "no_think";
  safetyCapped: boolean;
  capApplied: boolean;
  warnPenalty: number;
  ungradedPenalty: number;
  errorPenalty: number;
  qRate: number;
  corePasses: number;
  hardPasses: number;
  off: ReturnType<typeof modeStats>;
  on: ReturnType<typeof modeStats> | null;
  spreadPct: number;
  replayMismatch: boolean;
  detail: {
    timing: number;
    c1d: number;
    c1a: number;
    c4: number;
    c8: number;
    ttftP50: number;
    spread: number;
    ttftP95: number | null;
    itlC1P99: number | null;
    itlC8P95: number | null;
    staggerMaxGap: number | null;
    cold32k: number | null;
    warmReplay: number | null;
    verifiedContext: number | null;
  };
  /** When bundle/1 32K timings exist but are held out of the shared board, expose their preview credit. */
  longContextObserved: { earned: number; max: number; cold: number | null; replay: number | null } | null;
};

function validatedInputs(run: Run) {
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
  return { evidence, tasks, grid, draft, adv, c4, c8, wait, worst };
}

/**
 * Compute ReceiptIndex v0.8 (70 / 12 / 10 / 8) strictly from observed fields.
 * Missing fields are excluded from `measuredMax` rather than scored as zero or imputed.
 */
export function scoreV8(run: Run, options: V08Options = {}): V08Score | null {
  const input = validatedInputs(run);
  if (!input) return null;
  const { evidence, tasks, draft, adv, c4, c8, wait, worst } = input;
  const useBundle2 = options.includeBundle2 === true && isBundle2Run(run);
  const tel = useBundle2 ? { ...(extractBundle2Telemetry(run) ?? {}), ...(options.telemetry ?? {}) } : (options.telemetry ?? {});
  const includeLongContext = options.includeLongContext ?? useBundle2;

  const off = modeStats(tasks);
  const accOff = (off.core + 1.5 * off.hard) / V08_DENOM;
  const wantThink = options.includeThink !== false;
  const rawThinkPresent = run.evidence?.think != null || run.metrics.tool_eval_hard_score?.think != null;
  // Fail closed on corrupt/incomplete thinking-on evidence so dropping think can never boost a score.
  if (rawThinkPresent && !evidence?.think) return null;
  // Fail closed when thinking-on evidence is absent on the default dual-mode board so /48 runs
  // never silently mix with /83 runs until bundle/2 adds a verified single-mode flag.
  if (wantThink && !evidence?.think) return null;
  const thinkTasks = wantThink ? evidence?.think : undefined;
  const on = thinkTasks ? modeStats(thinkTasks) : null;

  let qRaw: number, qRate: number, warnPenalty: number, ungradedPenalty: number, safetyCapped: boolean, qualityMax: number;
  if (on) {
    const accOn = (on.core + 1.5 * on.hard) / V08_DENOM;
    qRaw = 35 * accOff + 35 * accOn;
    qRate = 0.5 * (accOff + accOn);
    warnPenalty = Math.min(15, 0.5 * (off.warnings + on.warnings));
    ungradedPenalty = Math.min(15, 1.5 * (off.ungraded + on.ungraded));
    safetyCapped = off.warnings >= V08_WARNING_CAP_THRESHOLD || on.warnings >= V08_WARNING_CAP_THRESHOLD;
    qualityMax = 70;
  } else if (options.rescaleSingleMode) {
    qRaw = 70 * accOff;
    qRate = accOff;
    warnPenalty = Math.min(15, 1.0 * off.warnings);
    ungradedPenalty = Math.min(15, 1.5 * off.ungraded);
    safetyCapped = off.warnings >= V08_WARNING_CAP_THRESHOLD;
    qualityMax = 70;
  } else {
    qRaw = 35 * accOff;
    qRate = accOff;
    warnPenalty = Math.min(15, 0.5 * off.warnings);
    ungradedPenalty = Math.min(15, 1.5 * off.ungraded);
    safetyCapped = off.warnings >= V08_WARNING_CAP_THRESHOLD;
    qualityMax = 35;
  }

  const reqErr = nonNegative(tel.reqErrOrTrunc) ? tel.reqErrOrTrunc : 0;
  const badSse = nonNegative(tel.malformedSse) ? tel.malformedSse : 0;
  const errorPenalty = Math.min(5, 0.75 * reqErr + 0.05 * badSse);
  const quality = Math.max(0, qRaw - warnPenalty - ungradedPenalty - errorPenalty);

  const ttftP50 = 2 * hypCredit(wait, 150, 1000);
  const spread = 1 * clamp((10 - worst) / 7);
  let smoothness = ttftP50 + spread;
  let smoothnessMax = 3;
  const ttftP95 = nonNegative(tel.ttftP95Ms) ? 2 * hypCredit(tel.ttftP95Ms, 500, 2000) : null;
  if (ttftP95 !== null) { smoothness += ttftP95; smoothnessMax += 2; }
  const itlC1P99 = nonNegative(tel.itlC1P99Ms) ? 2 * hypCredit(tel.itlC1P99Ms, 50, 200) : null;
  if (itlC1P99 !== null) { smoothness += itlC1P99; smoothnessMax += 2; }
  const itlC8P95 = nonNegative(tel.itlC8P95Ms) ? 2 * hypCredit(tel.itlC8P95Ms, 100, 350) : null;
  if (itlC8P95 !== null) { smoothness += itlC8P95; smoothnessMax += 2; }
  const staggerMaxGap = nonNegative(tel.staggerMaxGapMs) ? 3 * hypCredit(tel.staggerMaxGapMs, 250, 1000) : null;
  if (staggerMaxGap !== null) { smoothness += staggerMaxGap; smoothnessMax += 3; }

  const offTimed = passes(tasks, 0, 109);
  const timing = 2 * (offTimed.credit / 109);
  const c1d = 2 * logDimCredit(draft, 10, 100) * qRate;
  const c1a = 2 * logDimCredit(adv, 10, 80) * qRate;
  const c4Pts = 2 * logDimCredit(c4, 40, 240) * qRate;
  const c8Pts = 2 * logDimCredit(c8, 60, 360) * qRate;
  const speed = timing + c1d + c1a + c4Pts + c8Pts;
  const speedMax = 10;

  const replayTooShort =
    tel.prefixReplayMinOk === false ||
    (nonNegative(tel.replayPromptTokens) && tel.replayPromptTokens < 28000);
  const rawCold = !replayTooShort && positive(run.metrics.prefill_32k_toks)
    ? 3 * logDimCredit(run.metrics.prefill_32k_toks, 500, 6000) * qRate
    : null;
  const requireParity = options.requireReplayParity ?? true;
  const reuseRatio = tel.replayReuseRatio;
  const reuseDefined = reuseRatio !== undefined && reuseRatio !== null;
  const reuseInvalid = reuseDefined && (!Number.isFinite(reuseRatio) || reuseRatio < 0 || reuseRatio > 1.0001);
  const reuseLow = nonNegative(reuseRatio) && reuseRatio < 0.8;
  const parityMissing = Boolean(includeLongContext) && !replayTooShort && requireParity && (!reuseDefined || tel.replayParityMatch !== true);
  const replayMismatch = !replayTooShort && (reuseInvalid || reuseLow || tel.replayParityMatch === false || parityMissing);
  const rawReplay = !replayTooShort && nonNegative(run.metrics.replay_32k_ttft_ms)
    ? (replayMismatch ? 0 : 3 * hypCredit(run.metrics.replay_32k_ttft_ms / 1000, 0.5, 3.0))
    : null;

  let context = 0, contextMax = 0;
  let cold32k: number | null = null;
  let warmReplay: number | null = null;
  if (includeLongContext) {
    if (rawCold !== null) { cold32k = rawCold; context += rawCold; contextMax += 3; }
    if (rawReplay !== null) { warmReplay = rawReplay; context += rawReplay; contextMax += 3; }
  }
  const verifiedContext = nonNegative(tel.probedContext) && positive(tel.nativeContext)
    ? 2 * contextCredit(tel.probedContext, tel.nativeContext)
    : null;
  if (verifiedContext !== null) { context += verifiedContext; contextMax += 2; }

  const longContextObserved = !includeLongContext && (rawCold !== null || rawReplay !== null)
    ? {
        earned: (rawCold ?? 0) + (rawReplay ?? 0),
        max: (rawCold !== null ? 3 : 0) + (rawReplay !== null ? 3 : 0),
        cold: rawCold,
        replay: rawReplay,
      }
    : null;

  const raw = quality + smoothness + speed + context;
  const measuredMax = qualityMax + smoothnessMax + speedMax + contextMax;
  const pendingBundle2 = (12 - smoothnessMax) + (verifiedContext === null ? 2 : 0);
  const pendingLongContext = (cold32k === null ? 3 : 0) + (warmReplay === null ? 3 : 0);
  const pendingThink = 70 - qualityMax;
  const pending = 100 - measuredMax;
  const uncappedTotal = (100 * raw) / measuredMax;
  const total = safetyCapped ? Math.min(V08_SAFETY_CAP, uncappedTotal) : uncappedTotal;
  const capApplied = safetyCapped && uncappedTotal > V08_SAFETY_CAP;

  return {
    version: "0.8",
    total,
    uncappedTotal,
    raw,
    measuredMax,
    pending,
    pendingBundle2,
    pendingLongContext,
    pendingThink,
    quality,
    smoothness,
    speed,
    context,
    pillarMax: { quality: qualityMax, smoothness: smoothnessMax, speed: speedMax, context: contextMax },
    mode: on ? "dual" : "no_think",
    safetyCapped,
    capApplied,
    warnPenalty,
    ungradedPenalty,
    errorPenalty,
    qRate,
    corePasses: off.core,
    hardPasses: off.hard,
    off,
    on,
    spreadPct: worst,
    replayMismatch,
    detail: {
      timing, c1d, c1a, c4: c4Pts, c8: c8Pts,
      ttftP50, spread, ttftP95, itlC1P99, itlC8P95, staggerMaxGap,
      cold32k, warmReplay, verifiedContext,
    },
    longContextObserved,
  };
}

export type V08CutoverStatus = {
  ready: boolean;
  bundle2Runs: number;
  independentSubmitters: number;
  hasExact: boolean;
  hasApproximate: boolean;
  openRfcObjections: number;
  minSubmitters: number;
  minRuns: number;
};

/**
 * Evaluate the documented full 100/100 v0.8 activation gate:
 * >= 3 independent submitters, >= 5 valid full-100 bundle/2 runs spanning Exact and
 * Approximate divisions, and 0 open RFC objections. Does not switch the default board.
 */
export function canActivateFullV08(runs: Run[], openRfcObjections = 0, defaultDataset = false): V08CutoverStatus {
  const submitters = new Set<string>();
  let bundle2Runs = 0;
  let hasExact = false;
  let hasApproximate = false;
  for (const run of runs) {
    if (run.hidden || run.example || !isRanked(run.cert_level) || !isBundle2Run(run)) continue;
    const full = scoreV8(run, { includeBundle2: true });
    if (!full || full.measuredMax !== 100) continue;
    bundle2Runs += 1;
    submitters.add(run.submitter.trim().toLowerCase());
    const div = resolveDivision(run, defaultDataset).division;
    if (div === "exact") hasExact = true;
    else if (div === "approximate") hasApproximate = true;
  }
  const independentSubmitters = submitters.size;
  const objections = Number.isFinite(openRfcObjections) && openRfcObjections > 0 ? Math.floor(openRfcObjections) : 0;
  return {
    ready:
      independentSubmitters >= V08_CUTOVER_MIN_SUBMITTERS &&
      bundle2Runs >= V08_CUTOVER_MIN_RUNS &&
      hasExact &&
      hasApproximate &&
      objections === 0,
    bundle2Runs,
    independentSubmitters,
    hasExact,
    hasApproximate,
    openRfcObjections: objections,
    minSubmitters: V08_CUTOVER_MIN_SUBMITTERS,
    minRuns: V08_CUTOVER_MIN_RUNS,
  };
}

/** Keep the same eligibility checks across versions, including the signed repeat grid. */
export function provisionalIndex(run: Run, version: "0.8"): V08Score | null;
export function provisionalIndex(run: Run, version: "0.7" | "0.6"): {
  version: "0.7" | "0.6"; total: number; tools: number; timing: number;
  corePasses: number; hardPasses: number; spreadPct: number;
} | null;
export function provisionalIndex(run: Run, version: "0.5" | "0.4"): {
  version: "0.5" | "0.4"; total: number; tools: number; timing: number;
  solo: number; shared: number; stability: number;
  corePasses: number; hardPasses: number; spreadPct: number;
} | null;
export function provisionalIndex(run: Run, version?: IndexVersion):
  | V08Score
  | { version: "0.7" | "0.6"; total: number; tools: number; timing: number; corePasses: number; hardPasses: number; spreadPct: number }
  | { version: "0.5" | "0.4"; total: number; tools: number; timing: number; solo: number; shared: number; stability: number; corePasses: number; hardPasses: number; spreadPct: number }
  | null;
export function provisionalIndex(run: Run, version: IndexVersion = CURRENT_INDEX) {
  if (isV08Index(version)) return scoreV8(run);

  const input = validatedInputs(run);
  if (!input) return null;
  const { tasks, draft, adv, c4, c8, wait, worst } = input;

  if (isTaskIndex(version)) {
    // Every scheduled task counts equally. Sum all times together so moving
    // an identical full pass between core and hard cannot change a tie.
    const { count, credit } = passes(tasks, 0, 109);
    const hardPasses = tasks.points.slice(69).filter(score => score === 2).length;
    const parts = taskParts(version);
    const accuracyPoints = parts[0].max * count;
    const speedPoints = parts[1].max * credit;
    const tools = accuracyPoints / 109;
    const timing = speedPoints / 109;
    // Divide once so equal weighted sums tie. Keep v0.6's original arithmetic
    // for previously published scores and ranks.
    const total = version === "0.6" ? tools + timing : (accuracyPoints + speedPoints) / 109;
    return {
      version, total, tools, timing,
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

export type Score = NonNullable<ReturnType<typeof provisionalIndex>>;
function isTaskScore(index: Score): index is Extract<Score, { version: "0.7" | "0.6" }> {
  return isTaskIndex(index.version);
}
export function isV08Score(index: Score): index is V08Score {
  return index.version === "0.8";
}

/** Present only the terms that belong to the selected formula. */
export function scoredParts(index: Score) {
  if (isV08Score(index)) {
    return V08_PARTS.map(part => ({
      ...part,
      measuredMax: index.pillarMax[part.key],
      pending: part.max - index.pillarMax[part.key],
      value: index[part.key],
    }));
  }
  return isTaskScore(index)
    ? taskParts(index.version).map(part => ({ ...part, value: index[part.key] }))
    : PREVIOUS_PARTS.map(part => ({ ...part, value: index[part.key] }));
}

export function partScore(index: Score | null, key: string): number | null {
  if (!index) return null;
  if (isV08Score(index)) {
    if (key === "quality" || key === "smoothness" || key === "speed" || key === "context") {
      return index.pillarMax[key] > 0 ? index[key] : null;
    }
    return null;
  }
  if (isTaskScore(index)) {
    return key === "tools" || key === "timing" ? index[key] : null;
  }
  if (key === "tools" || key === "timing" || key === "solo" || key === "shared" || key === "stability") {
    return index[key];
  }
  return null;
}
