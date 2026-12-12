import type { MetricKey, Run } from "./types";

export type RankTilt = "speed" | "balanced" | "quality";

export type IndexWeights = {
  quality: number;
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
  stability: number;
  stabilityMax: number;
  spreadPct: number | null;
  errors: number;
  throttled: boolean;
};

export const QUALITY_EXPONENT = 2.5;
export const QUALITY_TILT_EXPONENT = 5.0;
export const TTFT_HALF_MS = 500;
export const SPEED_REF_TOKS = 100;
export const MIN_QUALITY_OPTIONS = [70, 80, 85] as const;

export const INDEX_ANCHORS = {
  c1Draft: 100,
  c1Adv: 80,
  c4: 200,
  c8: 300,
  ttftFreeMs: 50,
  ttftHalfMs: TTFT_HALF_MS,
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
    weights: { quality: 25, decode: 35, concurrency: 25, latency: 15 },
    splitLabel: "25/35/25/15",
    alpha: 0.6,
    qualityExponent: QUALITY_EXPONENT,
    summary: "Throughput and concurrency lead (60 pts combined); <70 Tool-Eval quality gate still blocks low-accuracy speed hacks.",
  },
  {
    value: "balanced",
    label: "Balanced",
    short: "Balanced",
    weights: { quality: 40, decode: 25, concurrency: 20, latency: 15 },
    splitLabel: "40/25/20/15",
    alpha: 0.45,
    qualityExponent: QUALITY_EXPONENT,
    summary: "Default 100-point ReceiptIndex: Quality (40), Decode (25), Concurrency (20), and Latency & Stability (15).",
  },
  {
    value: "quality",
    label: "Quality",
    short: "Quality",
    weights: { quality: 70, decode: 10, concurrency: 10, latency: 10 },
    splitLabel: "70/10/10/10",
    alpha: 0.2,
    qualityExponent: 4,
    summary: "Tool-Eval accuracy dominates (70 pts with ^4 separation) so higher-accuracy setups outrank faster lower-accuracy models while crawl speeds stay behind.",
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

function worstSpreadPct(run: Run): number | null {
  if (typeof run.thermal?.worst_spread_pct === "number" && Number.isFinite(run.thermal.worst_spread_pct)) {
    return Math.max(0, run.thermal.worst_spread_pct);
  }
  const rv = run.repeat_values;
  if (!rv) return null;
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
  return worst;
}

/**
 * Additive 0-100 ReceiptIndex breakdown with fixed hardware anchors and a <70 Tool-Eval quality gate.
 *
 * Balanced (default): Quality 40 · Decode 25 (15 C1 draft + 10 C1 adv) · Concurrency 20 (10 C4 + 10 C8) · Latency & Stability 15 (10 TTFT + 5 stability).
 * Quality tilt: 70 / 10 / 10 / 10 (with ^4 quality curve).
 * Speed tilt: 25 / 35 / 25 / 15.
 *
 * Fixed anchors (C1=100, C1_adv=80, C4=200, C8=300, TTFT<=50ms, spread<=3%, 0 errors, 0 throttle)
 * keep scores comparable across models and rigs without shifting when new hardware is submitted.
 */
export function indexBreakdown(run: Run, tilt: RankTilt = "balanced"): IndexBreakdown | null {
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

  // 1. Quality (linear on Speed/Balanced; ^4 separation on Quality tilt so Q=91 beats faster Q=84)
  const qNorm = tilt === "quality" ? Math.pow(q / 100, 4) : q / 100;
  const quality = w.quality * qNorm;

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

  // 4. Latency & Stability (2/3 TTFT + 1/3 stability -> 10 TTFT + 5 stability when w.latency = 15)
  const ttftMax = (w.latency * 2) / 3;
  const stabilityMax = w.latency - ttftMax;
  const ttftRaw = typeof m.ttft_ms_p50 === "number" && Number.isFinite(m.ttft_ms_p50) && m.ttft_ms_p50 >= 0 ? m.ttft_ms_p50 : null;
  const ttftFactor =
    ttftRaw === null
      ? 0.5
      : ttftRaw <= INDEX_ANCHORS.ttftFreeMs
        ? 1
        : 1 / (1 + (ttftRaw - INDEX_ANCHORS.ttftFreeMs) / INDEX_ANCHORS.ttftHalfMs);
  const ttft = ttftMax * ttftFactor * gate;

  const spreadPct = worstSpreadPct(run);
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
  const latency = ttft + stability;

  const total = quality + decode + concurrency + latency;
  if (!Number.isFinite(total)) return null;

  return {
    tilt,
    total,
    gate,
    weights: w,
    quality,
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
    stability,
    stabilityMax,
    spreadPct,
    errors,
    throttled,
  };
}

/** Whole-package 0-100 ReceiptIndex score. Returns null if Tool-Eval or throughput is missing/non-positive. */
export function overallScore(run: Run, tilt: RankTilt = "balanced"): number | null {
  return indexBreakdown(run, tilt)?.total ?? null;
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
export function tiedOverall(a: Run, b: Run, tilt: RankTilt = "balanced"): boolean {
  const x = overallScore(a, tilt);
  const y = overallScore(b, tilt);
  if (x === null || y === null) return false;
  const top = Math.max(Math.abs(x), Math.abs(y));
  if (top === 0) return true;
  return Math.abs(x - y) / top <= Math.max(overallNoise(a, tilt), overallNoise(b, tilt));
}

/** Competition ranks over rows already sorted by ReceiptIndex. */
export function rankOverallWithTies(rows: Run[], tilt: RankTilt = "balanced"): { rank: number; tied: boolean }[] {
  const out: { rank: number; tied: boolean }[] = [];
  let lead = 0;
  rows.forEach((r, i) => {
    if (i > 0 && tiedOverall(rows[lead], r, tilt)) {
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
