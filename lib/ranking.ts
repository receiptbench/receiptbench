import { computeDeltaNll, resolveFidelity } from "./fidelity.ts";
import type { FidelityTier, MetricKey, Run } from "./types";

export type RankTilt = "speed" | "balanced" | "quality";

export type IndexWeights = {
  quality: number;
  toolEval: number;
  fidelity: number;
  decode: number;
  concurrency: number;
  latency: number;
};

export type IndexBreakdown = {
  tilt: RankTilt;
  total: number;
  gate: number;
  weights: IndexWeights;
  quality: number;
  toolEval: number;
  toolEvalMax: number;
  fidelity: number;
  fidelityMax: number;
  fidelityTier: FidelityTier;
  fidelityFactor: number;
  deltaNll: number | null;
  decode: number;
  decodeDraft: number;
  decodeDraftMax: number;
  decodeAdv: number;
  decodeAdvMax: number;
  concurrency: number;
  c4: number;
  c4Max: number;
  c8: number;
  c8Max: number;
  latency: number;
  ttft: number;
  ttftMax: number;
  context32k: number;
  context32kMax: number;
  context32kMeasured: boolean;
  stability: number;
  stabilityMax: number;
  spreadPct: number | null;
  spreadSource: "workload" | "range" | null;
  errors: number;
  throttled: boolean;
};

export const QUALITY_EXPONENT = 2.5;
export const QUALITY_TILT_EXPONENT = 5.0;
export const TTFT_HALF_MS = 500;
export const SPEED_REF_TOKS = 100;
export const MIN_QUALITY_OPTIONS = [70, 80, 85] as const;

export const FIDELITY_TIER_FACTOR: Record<FidelityTier, number> = {
  lossless: 1.0,
  calibrated: 0.8,
  lossy: 0.45,
};

export const INDEX_ANCHORS = {
  c1Draft: 100,
  c1Adv: 80,
  c4: 200,
  c8: 300,
  ttftFreeMs: 50,
  ttftHalfMs: TTFT_HALF_MS,
  prefill32kToks: 3000,
  replay32kFreeMs: 250,
  replay32kHalfMs: 1500,
  context32kMissingFactor: 0.35,
  nllBonusMax: 0.1,
  nllBonusFullDelta: 0.005,
  nllPenaltyStartDelta: 0.03,
  nllPenaltyMax: 0.25,
  nllFactorFloor: 0.15,
  spreadFreePct: 3,
  spreadZeroPct: 10,
  qualityGate: 70,
} as const;

export const RANK_TILTS: {
  value: RankTilt;
  label: string;
  short: string;
  weights: IndexWeights;
  splitLabel: string;
  alpha: number;
  qualityExponent: number;
  summary: string;
}[] = [
  {
    value: "speed",
    label: "Speed",
    short: "Speed",
    weights: { quality: 25, toolEval: 20, fidelity: 5, decode: 35, concurrency: 25, latency: 15 },
    splitLabel: "25/35/25/15",
    alpha: 0.6,
    qualityExponent: QUALITY_EXPONENT,
    summary: "Throughput and concurrency lead (60 pts combined); Tool-Eval + Fidelity (25) and the <70 quality gate still block low-accuracy speed hacks.",
  },
  {
    value: "balanced",
    label: "Balanced",
    short: "Balanced",
    weights: { quality: 40, toolEval: 32, fidelity: 8, decode: 25, concurrency: 20, latency: 15 },
    splitLabel: "40/25/20/15",
    alpha: 0.45,
    qualityExponent: QUALITY_EXPONENT,
    summary: "The v0.3 Balanced preset assigns 40 points to quality and fidelity, 25 to decode, 20 to concurrency and 15 to latency, long prompts and stability.",
  },
  {
    value: "quality",
    label: "Quality",
    short: "Quality",
    weights: { quality: 70, toolEval: 60, fidelity: 10, decode: 10, concurrency: 10, latency: 10 },
    splitLabel: "70/10/10/10",
    alpha: 0.2,
    qualityExponent: 4,
    summary: "Tool-Eval (^4 curve, 60 pts) and Fidelity (10 pts) dominate so higher-accuracy, higher-precision setups outrank faster lossy quants while crawl speeds stay behind.",
  },
];

const TILT_WEIGHTS: Record<RankTilt, IndexWeights> = {
  speed: RANK_TILTS[0].weights,
  balanced: RANK_TILTS[1].weights,
  quality: RANK_TILTS[2].weights,
};

const SPEED_REPEAT_KEYS: MetricKey[] = [
  "c1_draftable_toks",
  "c1_adversarial_toks",
  "c4_agg_toks",
  "c8_agg_toks",
];

function isRankedCert(level: Run["cert_level"]): boolean {
  return level === "valid" || level === "verified" || level === "reference";
}

function pos(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

export function parseTilt(raw: string | null | undefined): RankTilt {
  if (raw === "speed" || raw === "quality" || raw === "balanced") return raw;
  return "balanced";
}

export function parseMinQuality(raw: string | null | undefined): number {
  const n = Number(raw);
  return (MIN_QUALITY_OPTIONS as readonly number[]).includes(n) ? n : 0;
}

/**
 * Effective throughput V (in effective tok/s):
 *   geomean(present positive terms among [C1_draft, C1_adv, C4/2, C8/4]) / (1 + TTFT_ms / 1500)
 *
 * Retained for secondary analysis and backward compatibility.
 */
export function effectiveSpeed(run: Run): number | null {
  const m = run.metrics;
  const terms: number[] = [];
  const c1 = pos(m.c1_draftable_toks);
  const c1a = pos(m.c1_adversarial_toks);
  const c4 = pos(m.c4_agg_toks);
  const c8 = pos(m.c8_agg_toks);
  if (c1 !== null) terms.push(c1);
  if (c1a !== null) terms.push(c1a);
  if (c4 !== null) terms.push(c4 / 2);
  if (c8 !== null) terms.push(c8 / 4);
  if (!terms.length) return null;

  const logSum = terms.reduce((acc, x) => acc + Math.log(x), 0);
  const geo = Math.exp(logSum / terms.length);
  const ttft = pos(m.ttft_ms_p50);
  const ttftFactor = ttft !== null ? 1 / (1 + ttft / 1500) : 1;
  const v = geo * ttftFactor;
  return Number.isFinite(v) && v > 0 ? v : null;
}

// v0.3 uses a range fallback when the signed workload summary is absent.
function legacySpread(run: Run) {
  if (typeof run.thermal?.worst_spread_pct === "number" && Number.isFinite(run.thermal.worst_spread_pct)) {
    return { spreadPct: Math.max(0, run.thermal.worst_spread_pct), spreadSource: "workload" as const };
  }
  const rv = run.repeat_values;
  if (!rv) return { spreadPct: null, spreadSource: null };
  let worst: number | null = null;
  for (const k of SPEED_REPEAT_KEYS) {
    const xs = rv[k];
    if (!xs || xs.length < 2) continue;
    const finite = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
    if (finite.length < 2) continue;
    const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
    if (mean <= 0) continue;
    const pct = ((Math.max(...finite) - Math.min(...finite)) / mean) * 100;
    worst = worst === null ? pct : Math.max(worst, pct);
  }
  return { spreadPct: worst, spreadSource: worst === null ? null : "range" as const };
}

/**
 * Additive 0-100 ReceiptIndex breakdown with fixed anchors and a <70 Tool-Eval quality gate.
 *
 * Balanced (default):
 *   Quality & Fidelity 40 (32 Tool-Eval + 8 Fidelity)
 *   Decode 25 (15 C1 draft + 10 C1 adv)
 *   Concurrency 20 (10 C4 + 10 C8)
 *   Latency, 32K Context & Stability 15 (6 TTFT + 4.5 32K prefill/replay + 4.5 stability)
 *
 * Quality tilt: 70 (60 Tool-Eval ^4 + 10 Fidelity) / 10 / 10 / 10 (4 TTFT + 3 32K + 3 stab).
 * Speed tilt:   25 (20 Tool-Eval + 5 Fidelity) / 35 / 25 / 15 (6 TTFT + 4.5 32K + 4.5 stab).
 *
 * Fidelity uses the run's precision tier (Lossless 1.00, Calibrated 0.80, Lossy 0.45) plus
 * an optional same-family ΔNLL adjustment when prompt logprobs are recorded (raw NLL is never
 * compared across different model families). Legacy pre-v0.3 runs without 32K measurements
 * receive conservative 35% partial credit on the 32K Context sub-score.
 */
export function indexBreakdown(
  run: Run,
  tilt: RankTilt = "balanced",
  pool?: Run[],
): IndexBreakdown | null {
  const m = run.metrics;
  const qRaw = pos(m.quality_score);
  if (qRaw === null) return null;

  const c1 = pos(m.c1_draftable_toks);
  const c1a = pos(m.c1_adversarial_toks);
  const c4 = pos(m.c4_agg_toks);
  const c8 = pos(m.c8_agg_toks);
  if (c1 === null && c1a === null && c4 === null && c8 === null) return null;

  const w = TILT_WEIGHTS[tilt];
  const q = Math.min(qRaw, 100);
  const gate = q >= INDEX_ANCHORS.qualityGate ? 1 : Math.pow(q / INDEX_ANCHORS.qualityGate, 2);

  // 1. Quality & Fidelity (Tool-Eval + Fidelity tier & optional same-family ΔNLL)
  const qNorm = tilt === "quality" ? Math.pow(q / 100, 4) : q / 100;
  const toolEvalMax = w.toolEval;
  const fidelityMax = w.fidelity;
  const toolEval = toolEvalMax * qNorm;

  const fidelityTier = resolveFidelity(run).tier;
  const baseFidelity = FIDELITY_TIER_FACTOR[fidelityTier];
  const hasNll = typeof m.fidelity_nll === "number" && Number.isFinite(m.fidelity_nll);
  let deltaNll: number | null = null;
  let fidelityFactor = baseFidelity;
  if (hasNll) {
    const info = pool && pool.length > 0 ? computeDeltaNll(run, pool) : { isRef: true, delta: 0, nll: m.fidelity_nll as number, refRunId: run.run_id };
    const d = info ? info.delta : 0;
    deltaNll = d;
    let nllAdj = 0;
    if (d <= INDEX_ANCHORS.nllBonusFullDelta) {
      nllAdj = INDEX_ANCHORS.nllBonusMax;
    } else if (d <= INDEX_ANCHORS.nllPenaltyStartDelta) {
      const span = INDEX_ANCHORS.nllPenaltyStartDelta - INDEX_ANCHORS.nllBonusFullDelta;
      nllAdj = INDEX_ANCHORS.nllBonusMax * (1 - (d - INDEX_ANCHORS.nllBonusFullDelta) / span);
    } else {
      nllAdj = -Math.min(INDEX_ANCHORS.nllPenaltyMax, (d - INDEX_ANCHORS.nllPenaltyStartDelta) * 2.5);
    }
    fidelityFactor = Math.min(1, Math.max(INDEX_ANCHORS.nllFactorFloor, baseFidelity + nllAdj));
  }
  const fidelity = fidelityMax * fidelityFactor * gate;
  const quality = toolEval + fidelity;

  // 2. Decode (60% C1 draft / 100, 40% C1 adv / 80; legacy fallback if only one is recorded)
  let decodeDraftMax = w.decode * 0.6;
  let decodeAdvMax = w.decode * 0.4;
  if (c1 !== null && c1a === null) {
    decodeDraftMax = w.decode;
    decodeAdvMax = 0;
  } else if (c1 === null && c1a !== null) {
    decodeDraftMax = 0;
    decodeAdvMax = w.decode;
  }
  const decodeDraft = c1 !== null ? decodeDraftMax * Math.min(1, c1 / INDEX_ANCHORS.c1Draft) * gate : 0;
  const decodeAdv = c1a !== null ? decodeAdvMax * Math.min(1, c1a / INDEX_ANCHORS.c1Adv) * gate : 0;
  const decode = decodeDraft + decodeAdv;

  // 3. Concurrency (50% C4 / 200, 50% C8 / 300; legacy fallback if only one is recorded)
  let c4Max = w.concurrency * 0.5;
  let c8Max = w.concurrency * 0.5;
  if (c4 !== null && c8 === null) {
    c4Max = w.concurrency;
    c8Max = 0;
  } else if (c4 === null && c8 !== null) {
    c4Max = 0;
    c8Max = w.concurrency;
  }
  const c4Pts = c4 !== null ? c4Max * Math.min(1, c4 / INDEX_ANCHORS.c4) * gate : 0;
  const c8Pts = c8 !== null ? c8Max * Math.min(1, c8 / INDEX_ANCHORS.c8) * gate : 0;
  const concurrency = c4Pts + c8Pts;

  // 4. Latency, 32K Context & Stability (40% TTFT + 30% 32K prefill/replay + 30% stability)
  const ttftMax = w.latency * 0.4;
  const context32kMax = w.latency * 0.3;
  const stabilityMax = w.latency - ttftMax - context32kMax;
  const ttftRaw = typeof m.ttft_ms_p50 === "number" && Number.isFinite(m.ttft_ms_p50) && m.ttft_ms_p50 >= 0 ? m.ttft_ms_p50 : null;
  const ttftFactor =
    ttftRaw === null
      ? 0.5
      : ttftRaw <= INDEX_ANCHORS.ttftFreeMs
        ? 1
        : 1 / (1 + (ttftRaw - INDEX_ANCHORS.ttftFreeMs) / INDEX_ANCHORS.ttftHalfMs);
  const ttft = ttftMax * ttftFactor * gate;

  const p32 = pos(m.prefill_32k_toks);
  const r32 =
    typeof m.replay_32k_ttft_ms === "number" && Number.isFinite(m.replay_32k_ttft_ms) && m.replay_32k_ttft_ms >= 0
      ? m.replay_32k_ttft_ms
      : null;
  const p32Factor = p32 !== null ? Math.min(1, p32 / INDEX_ANCHORS.prefill32kToks) : null;
  const r32Factor =
    r32 !== null
      ? r32 <= INDEX_ANCHORS.replay32kFreeMs
        ? 1
        : 1 / (1 + (r32 - INDEX_ANCHORS.replay32kFreeMs) / INDEX_ANCHORS.replay32kHalfMs)
      : null;
  let context32kFactor: number;
  let context32kMeasured = true;
  if (p32Factor !== null && r32Factor !== null) {
    context32kFactor = 0.5 * p32Factor + 0.5 * r32Factor;
  } else if (p32Factor !== null) {
    context32kFactor = p32Factor;
  } else if (r32Factor !== null) {
    context32kFactor = r32Factor;
  } else {
    context32kFactor = INDEX_ANCHORS.context32kMissingFactor;
    context32kMeasured = false;
  }
  const context32k = context32kMax * context32kFactor * gate;

  const { spreadPct, spreadSource } = legacySpread(run);
  const spreadFactor =
    spreadPct === null
      ? 0.7
      : spreadPct <= INDEX_ANCHORS.spreadFreePct
        ? 1
        : Math.max(0, 1 - (spreadPct - INDEX_ANCHORS.spreadFreePct) / (INDEX_ANCHORS.spreadZeroPct - INDEX_ANCHORS.spreadFreePct));
  const errors = typeof m.error_count === "number" && Number.isFinite(m.error_count) ? Math.max(0, m.error_count) : 0;
  const errFactor = errors === 0 ? 1 : 0;
  const throttled = run.thermal?.thermal_slowdown === true;
  const throtFactor = throttled ? 0.5 : 1;
  const stability = stabilityMax * spreadFactor * errFactor * throtFactor;
  const latency = ttft + context32k + stability;

  const total = quality + decode + concurrency + latency;
  if (!Number.isFinite(total)) return null;

  return {
    tilt,
    total,
    gate,
    weights: w,
    quality,
    toolEval,
    toolEvalMax,
    fidelity,
    fidelityMax,
    fidelityTier,
    fidelityFactor,
    deltaNll,
    decode,
    decodeDraft,
    decodeDraftMax,
    decodeAdv,
    decodeAdvMax,
    concurrency,
    c4: c4Pts,
    c4Max,
    c8: c8Pts,
    c8Max,
    latency,
    ttft,
    ttftMax,
    context32k,
    context32kMax,
    context32kMeasured,
    stability,
    stabilityMax,
    spreadPct,
    spreadSource,
    errors,
    throttled,
  };
}

/** Whole-package 0-100 ReceiptIndex score. Returns null if Tool-Eval or throughput is missing/non-positive. */
export function overallScore(run: Run, tilt: RankTilt = "balanced", pool?: Run[]): number | null {
  return indexBreakdown(run, tilt, pool)?.total ?? null;
}

/**
 * Propagated relative repeat noise on ReceiptIndex: max(1.5%, speedShare * mean throughput repeat spread).
 * Matches stats.ts fallback (5%) when repeat_values are absent.
 */
export function overallNoise(run: Run, tilt: RankTilt = "balanced"): number {
  const spreads: number[] = [];
  const rv = run.repeat_values;
  if (rv) {
    for (const k of SPEED_REPEAT_KEYS) {
      const xs = rv[k];
      if (xs && xs.length >= 2) {
        const finite = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
        if (finite.length >= 2) {
          const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
          if (mean > 0) {
            spreads.push(Math.max((Math.max(...finite) - Math.min(...finite)) / mean, 0.01));
          }
        }
      }
    }
  }
  const speedNoise = spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : 0.05;
  const w = TILT_WEIGHTS[tilt];
  const speedShare = (w.decode + w.concurrency) / 100;
  return Math.max(0.015, speedShare * speedNoise);
}

/** True when two runs' ReceiptIndex scores fall within their propagated repeat noise. */
export function tiedOverall(a: Run, b: Run, tilt: RankTilt = "balanced", pool?: Run[]): boolean {
  const x = overallScore(a, tilt, pool);
  const y = overallScore(b, tilt, pool);
  if (x === null || y === null) return false;
  const top = Math.max(Math.abs(x), Math.abs(y));
  if (top === 0) return true;
  return Math.abs(x - y) / top <= Math.max(overallNoise(a, tilt), overallNoise(b, tilt));
}

/** Competition ranks over rows already sorted by ReceiptIndex. */
export function rankOverallWithTies(
  rows: Run[],
  tilt: RankTilt = "balanced",
  pool?: Run[],
): { rank: number; tied: boolean }[] {
  const refPool = pool ?? rows;
  const out: { rank: number; tied: boolean }[] = [];
  let lead = 0;
  rows.forEach((r, i) => {
    if (i > 0 && tiedOverall(rows[lead], r, tilt, refPool)) {
      out.push({ rank: lead + 1, tied: true });
      out[lead] = { rank: lead + 1, tied: true };
    } else {
      lead = i;
      out.push({ rank: i + 1, tied: false });
    }
  });
  return out;
}

/**
 * Speed (C1 draftable) vs. Tool-Eval Pareto frontier over the visible pool.
 * Computed strictly over ranked runs when any ranked runs exist (matches FrontierChart).
 */
export function frontierIds(runs: Run[]): Set<string> {
  const valid = runs
    .filter(
      (r) =>
        typeof r.metrics.c1_draftable_toks === "number" &&
        Number.isFinite(r.metrics.c1_draftable_toks) &&
        typeof r.metrics.quality_score === "number" &&
        Number.isFinite(r.metrics.quality_score),
    )
    .map((r) => ({
      id: r.run_id,
      x: r.metrics.c1_draftable_toks as number,
      y: r.metrics.quality_score as number,
      ranked: isRankedCert(r.cert_level),
    }));

  const pool = valid.some((p) => p.ranked) ? valid.filter((p) => p.ranked) : valid;
  if (pool.length < 2) return new Set();
  const out = new Set<string>();
  for (const p of pool) {
    const dominated = pool.some((o) => o !== p && o.x >= p.x && o.y >= p.y && (o.x > p.x || o.y > p.y));
    if (!dominated) out.add(p.id);
  }
  return out;
}
