import { hardwareLabel } from "./hardware";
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
 * Reference for a delta: the median of other ranked runs on the same rig class when there are at least 3,
 * otherwise the median of all other ranked runs. The label always says which.
 */
export function reference(run: Run, pool: Run[], f: Field) {
  const others = pool.filter((r) => r.run_id !== run.run_id);
  const rig = others.filter((r) => r.hardware.hardware_class === run.hardware.hardware_class);
  const rigVals = vals(rig, f);
  if (rigVals.length >= 3) return { value: median(rigVals), label: "vs " + hardwareLabel(run.hardware.hardware_class) + " median" };
  const all = vals(others, f);
  if (all.length) return { value: median(all), label: "vs all runs" };
  return { value: null, label: "no other runs yet" };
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

export function range(run: Run, pool: Run[], f: Field) {
  const all = vals([...pool.filter((r) => r.run_id !== run.run_id), run], f);
  if (all.length < 2) return null;
  return { min: Math.min(...all), max: Math.max(...all) };
}
