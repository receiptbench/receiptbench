import type { MetricKey, Run } from "./types";

export type RankTilt = "speed" | "balanced" | "quality";

export const QUALITY_EXPONENT = 2.5;
export const QUALITY_TILT_EXPONENT = 5.0;
export const TTFT_HALF_MS = 1500;
export const SPEED_REF_TOKS = 100;
export const MIN_QUALITY_OPTIONS = [70, 80, 85] as const;

export const RANK_TILTS: {
  value: RankTilt;
  label: string;
  short: string;
  alpha: number;
  qualityExponent: number;
  summary: string;
}[] = [
  {
    value: "speed",
    label: "Speed",
    short: "Speed",
    alpha: 0.75,
    qualityExponent: QUALITY_EXPONENT,
    summary: "Throughput and responsiveness lead; Tool-Eval still gates low-accuracy models.",
  },
  {
    value: "balanced",
    label: "Balanced",
    short: "Balanced",
    alpha: 0.5,
    qualityExponent: QUALITY_EXPONENT,
    summary: "Default whole-package score across C1, adversarial, C4/C8, TTFT, and Tool-Eval.",
  },
  {
    value: "quality",
    label: "Quality",
    short: "Quality",
    alpha: 0.15,
    qualityExponent: QUALITY_TILT_EXPONENT,
    summary: "Tool-Eval accuracy strongly leads (Q^5.0) while still filtering out unusable crawl speeds.",
  },
];

const TILT_ALPHA: Record<RankTilt, number> = {
  speed: 0.75,
  balanced: 0.5,
  quality: 0.15,
};

const TILT_QUALITY_EXP: Record<RankTilt, number> = {
  speed: QUALITY_EXPONENT,
  balanced: QUALITY_EXPONENT,
  quality: QUALITY_TILT_EXPONENT,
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
 * Uses geometric mean so collapsing on adversarial text or multi-user concurrency drags the score down.
 * Scales C4 by 1/2 and C8 by 1/4 to keep batched throughput on a comparable per-user scale.
 */
export function effectiveSpeed(run: Run): number | null {
  const m = run.metrics;
  const terms: number[] = [];
  if (typeof m.c1_draftable_toks === "number" && Number.isFinite(m.c1_draftable_toks) && m.c1_draftable_toks > 0) {
    terms.push(m.c1_draftable_toks);
  }
  if (typeof m.c1_adversarial_toks === "number" && Number.isFinite(m.c1_adversarial_toks) && m.c1_adversarial_toks > 0) {
    terms.push(m.c1_adversarial_toks);
  }
  if (typeof m.c4_agg_toks === "number" && Number.isFinite(m.c4_agg_toks) && m.c4_agg_toks > 0) {
    terms.push(m.c4_agg_toks / 2);
  }
  if (typeof m.c8_agg_toks === "number" && Number.isFinite(m.c8_agg_toks) && m.c8_agg_toks > 0) {
    terms.push(m.c8_agg_toks / 4);
  }
  if (!terms.length) return null;

  const logSum = terms.reduce((acc, x) => acc + Math.log(x), 0);
  const geo = Math.exp(logSum / terms.length);
  const ttft = m.ttft_ms_p50;
  const ttftFactor =
    typeof ttft === "number" && Number.isFinite(ttft) && ttft > 0 ? 1 / (1 + ttft / TTFT_HALF_MS) : 1;
  const v = geo * ttftFactor;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Whole-package Overall score:
 *   100 * (V / 100)^alpha * (ToolEval / 100)^beta
 *
 * Speed (alpha=0.75, beta=2.5), Balanced (alpha=0.50, beta=2.5), Quality (alpha=0.15, beta=5.0).
 * Anchor: V = 100 effective tok/s and Tool-Eval = 100 scores exactly 100.0 on every tilt.
 * Returns null if Tool-Eval or throughput is missing/non-positive so unscored runs cannot game the board.
 */
export function overallScore(run: Run, tilt: RankTilt = "balanced"): number | null {
  const q = run.metrics.quality_score;
  if (typeof q !== "number" || !Number.isFinite(q) || q <= 0) return null;
  const v = effectiveSpeed(run);
  if (v === null) return null;

  const qNorm = Math.min(q, 100) / 100;
  const alpha = TILT_ALPHA[tilt];
  const beta = TILT_QUALITY_EXP[tilt];
  const score = 100 * Math.pow(v / SPEED_REF_TOKS, alpha) * Math.pow(qNorm, beta);
  return Number.isFinite(score) ? score : null;
}

/**
 * Propagated relative repeat noise on Overall score: max(1.5%, alpha * mean throughput repeat spread).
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
  return Math.max(0.015, TILT_ALPHA[tilt] * speedNoise);
}

/** True when two runs' Overall scores fall within their propagated repeat noise. */
export function tiedOverall(a: Run, b: Run, tilt: RankTilt = "balanced"): boolean {
  const x = overallScore(a, tilt);
  const y = overallScore(b, tilt);
  if (x === null || y === null) return false;
  const top = Math.max(Math.abs(x), Math.abs(y));
  if (top === 0) return true;
  return Math.abs(x - y) / top <= Math.max(overallNoise(a, tilt), overallNoise(b, tilt));
}

/** Competition ranks over rows already sorted by Overall score. */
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
