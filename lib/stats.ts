import { hardwareKey, hardwareLabel } from "./hardware.ts";
import type { Run } from "./types";

export type Better = "asc" | "desc";
export type Tone = "good" | "bad" | "neutral";

export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type Field = keyof Run["metrics"];

const vals = (runs: Run[], f: Field) => runs.map((r) => r.metrics[f]).filter((v): v is number => typeof v === "number");

/**
 * Reference for a delta: strictly same-hardware median when at least 2 other ranked runs exist on that rig class
 * (3+ total runs on that rig). Never fakes cross-hardware deltas across different GPU/Mac tiers.
 */
export function reference(run: Run, pool: Run[], f: Field) {
  const hw = hardwareLabel(run.hardware.hardware_class, run.hardware.gpus);
  const key = hardwareKey(run);
  const others = pool.filter((r) => r.run_id !== run.run_id && hardwareKey(r) === key);
  const rigVals = vals(others, f);
  if (rigVals.length >= 2) return { value: median(rigVals), label: "vs " + hw + " median" };
  if (rigVals.length === 1) return { value: null, label: "2 runs on " + hw + " (median at 3+)" };
  return { value: null, label: "First ranked run on " + hw };
}

/** Signed percent change, toned by direction. Under 3% is inside repeat noise and stays neutral. */
export function delta(v: number | null | undefined, ref: number | null | undefined, better: Better | null) {
  if (v == null || ref == null || ref === 0) return null;
  const pct = ((v - ref) / Math.abs(ref)) * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "-" : "";
  const text = sign + Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0) + "%";
  let tone: Tone = "neutral";
  if (better && Math.abs(pct) >= 3) tone = (pct > 0) === (better === "desc") ? "good" : "bad";
  const icon = Math.abs(pct) < 3 ? "minus" : pct > 0 ? "trending-up" : "trending-down";
  return { pct, text, tone, icon: icon as "minus" | "trending-up" | "trending-down" };
}

/** Min/max range scoped strictly to the same hardware class so dots compare apples-to-apples. */
export function range(run: Run, pool: Run[], f: Field) {
  const key = hardwareKey(run);
  const sameRig = pool.filter((r) => r.run_id !== run.run_id && hardwareKey(r) === key);
  const all = vals([...sameRig, run], f);
  if (all.length < 2) return null;
  return { min: Math.min(...all), max: Math.max(...all) };
}

/**
 * Run-to-run noise on one metric, as a fraction: the spread of the run's own repeats (max minus min over the mean),
 * never less than 1%. Runs without repeat values use 5%, the repeat tolerance in the standard.
 */
export function noise(run: Run, f: Field): number {
  const xs = (run.repeat_values as Record<string, number[] | undefined> | undefined)?.[f as string];
  if (xs && xs.length >= 2) {
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    if (mean > 0) return Math.max((Math.max(...xs) - Math.min(...xs)) / mean, 0.01);
  }
  return 0.05;
}

/** True when two runs differ by less than their own noise on this metric. */
export function tiedWith(a: Run, b: Run, f: Field): boolean {
  const x = a.metrics[f];
  const y = b.metrics[f];
  if (typeof x !== "number" || typeof y !== "number") return false;
  const top = Math.max(Math.abs(x), Math.abs(y));
  if (top === 0) return true;
  return Math.abs(x - y) / top <= Math.max(noise(a, f), noise(b, f));
}

/** Competition ranks over rows already in display order. A run inside the noise of the first run of its group shares that rank. */
export function rankWithTies(rows: Run[], f: Field): { rank: number; tied: boolean }[] {
  const out: { rank: number; tied: boolean }[] = [];
  let lead = 0;
  rows.forEach((r, i) => {
    if (i > 0 && tiedWith(rows[lead], r, f)) {
      out.push({ rank: lead + 1, tied: true });
      out[lead] = { rank: lead + 1, tied: true };
    } else {
      lead = i;
      out.push({ rank: i + 1, tied: false });
    }
  });
  return out;
}

/** Min and max of a run's own repeats on one metric, or null. */
export function repeatRange(run: Run, f: Field): { min: number; max: number } | null {
  const xs = (run.repeat_values as Record<string, number[] | undefined> | undefined)?.[f as string];
  if (!xs || xs.length < 2) return null;
  return { min: Math.min(...xs), max: Math.max(...xs) };
}
