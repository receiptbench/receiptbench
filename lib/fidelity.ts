import type { FidelityTier, Run } from "./types";

export const FIDELITY_ORDER: FidelityTier[] = ["lossless", "calibrated", "lossy"];

export const FIDELITY_META: Record<
  FidelityTier,
  { label: string; glyph: string; rank: number; meaning: string }
> = {
  lossless: {
    label: "Lossless",
    glyph: "◆",
    rank: 3,
    meaning: "Unmodified 16/32-bit weights (BF16/FP16) with full-precision KV cache.",
  },
  calibrated: {
    label: "Calibrated",
    glyph: "◈",
    rank: 2,
    meaning: "Calibrated 4–8 bit checkpoint (FP8, NVFP4, EXL3 4bpw, Q4–Q8) with standard KV.",
  },
  lossy: {
    label: "Lossy",
    glyph: "⚠",
    rank: 1,
    meaning: "Aggressive compression (<4 bpw such as 2–3 bpw EXL3/EAQ/IQ2/IQ3) or lossy 4-bit KV.",
  },
};

const BPW_RE = /(\d+(?:\.\d+)?)\s*BPW/i;
const LOSSY_RE =
  /(?:^|[^A-Z0-9])(IQ[123](?:_[A-Z0-9]+)?|Q[123](?:_[A-Z0-9]+|K[A-Z0-9]*)?|INT[123]|[123]-?BIT|TERNARY|BITNET|EXL[23]-?[123](?:\.[0-8]\d*)?|EXLR8-?[123](?:\.[0-8]\d*)?|EAQ)(?:[^A-Z0-9]|$)/i;
const CALIBRATED_RE =
  /(?:^|[^A-Z0-9])(FP8(?:_[A-Z0-9]+)?|MXFP8|NVFP4|MXFP4|FP4|INT8|INT4|W4A4|W4A8|W4A16|W8A8|W8A16|Q[4568](?:_[A-Z0-9]+|K[A-Z0-9]*)?|IQ4(?:_[A-Z0-9]+)?|AWQ|GPTQ|EXL3|EXL2|EXLR8|[4568]-?BIT)(?:[^A-Z0-9]|$)/i;
const LOSSLESS_RE =
  /(?:^|[^A-Z0-9])(BF16|FP16|F16|FP32|F32|BFLOAT16|FLOAT16|FLOAT32|LOSSLESS)(?:[^A-Z0-9]|$)/i;
const KV_FLAGS = new Set(["--kv-cache-dtype", "--cache-type-k", "--cache-type-v", "-ctk", "-ctv"]);

function kvCacheTier(launchArgs?: string[]): FidelityTier {
  const args = launchArgs ?? [];
  const vals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (typeof tok !== "string") continue;
    const eqIdx = tok.indexOf("=");
    const flag = eqIdx >= 0 ? tok.slice(0, eqIdx) : tok;
    if (KV_FLAGS.has(flag)) {
      const v = eqIdx >= 0 ? tok.slice(eqIdx + 1) : (args[i + 1] ?? "");
      if (v) vals.push(v);
    }
  }
  let tier: FidelityTier = "lossless";
  for (const v of vals) {
    const up = v.trim().toUpperCase();
    if (/(Q4|INT4|IQ4|NVFP4|FP4|Q2|Q3|TQ)/.test(up)) return "lossy";
    if (/(FP8|Q8|INT8|E4M3|E5M2)/.test(up)) tier = "calibrated";
  }
  return tier;
}

/** Exact client-side mirror of cli/receiptbench/fidelity.py infer_fidelity_tier(). */
export function inferFidelityTier(quant: string, launchArgs?: string[]): FidelityTier {
  const kv = kvCacheTier(launchArgs);
  if (kv === "lossy") return "lossy";
  const q = (quant ?? "").trim().toUpperCase();
  if (!q) return "calibrated";

  const bpwM = BPW_RE.exec(q);
  if (bpwM) {
    const bpw = Number.parseFloat(bpwM[1]);
    if (Number.isFinite(bpw)) {
      if (bpw < 3.9) return "lossy";
      if (bpw >= 15.0) return kv === "lossless" ? "lossless" : kv;
      return "calibrated";
    }
  }
  if (LOSSY_RE.test(q)) return "lossy";
  if (CALIBRATED_RE.test(q)) return "calibrated";
  if (LOSSLESS_RE.test(q)) return kv === "lossless" ? "lossless" : kv;
  return "calibrated";
}

export function resolveFidelity(run: Pick<Run, "fidelity_tier" | "inferred_fidelity" | "quant" | "software">): {
  tier: FidelityTier;
  inferred: boolean;
} {
  if (run.fidelity_tier && FIDELITY_ORDER.includes(run.fidelity_tier)) {
    return { tier: run.fidelity_tier, inferred: false };
  }
  return {
    tier: run.inferred_fidelity ?? inferFidelityTier(run.quant, run.software?.launch_args),
    inferred: true,
  };
}

/** Normalize model repo name by stripping common quant/serving/date suffixes so same-model runs group and anchor ΔNLL cleanly. */
export function modelFamilyKey(modelRepo: string): string {
  const tail = (modelRepo.split("/").pop() ?? modelRepo).toLowerCase();
  return tail
    .replace(/[-_](?:1[0-2]\d{2}|0[1-9]\d{2})(?=[-_]|$)/g, "")
    .replace(/[-_](exl[23]|exlr8|gguf|awq|gptq|nvfp4|mxfp4|mxfp8|fp8|fp16|bf16|int8|int4|iq[1-4]|q[2-8]|tensorfold|eaq|mlx).*$/i, "")
    .replace(/[-_]+$/, "");
}

/** Clean human-readable model family title (preserves original casing, strips date/quant/serving suffixes). */
export function modelFamilyTitle(modelRepo: string): string {
  const tail = modelRepo.split("/").pop() ?? modelRepo;
  const cleaned = tail
    .replace(/[-_](?:1[0-2]\d{2}|0[1-9]\d{2})(?=[-_]|$)/g, "")
    .replace(/[-_](exl[23]|exlr8|gguf|awq|gptq|nvfp4|mxfp4|mxfp8|fp8|fp16|bf16|int8|int4|iq[1-4]|q[2-8]|tensorfold|eaq|mlx).*$/i, "")
    .replace(/[-_]+$/, "");
  return cleaned || tail;
}

const KNOWN_BASE_MODELS: Record<string, { baseModel: string; label: string }> = {
  "cyber-frost-35b": {
    baseModel: "Qwen/Qwen4-35B-A3B",
    label: "Qwen4-35B-A3B fine-tune",
  },
};

/** Optional upstream base-model attribution for community fine-tunes whose repo name hides the base architecture. */
export function modelBaseFamily(modelRepo: string): { baseModel: string; label: string } | null {
  const key = modelFamilyKey(modelRepo);
  return KNOWN_BASE_MODELS[key] ?? null;
}

/** Keep only the first (top-ranked) run per model family while preserving order. */
export function dedupBestPerModel<T extends Pick<Run, "model_repo">>(orderedRuns: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of orderedRuns) {
    const key = modelFamilyKey(r.model_repo) || r.model_repo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export function computeDeltaNll(
  run: Run,
  pool: Run[],
): { isRef: boolean; delta: number; nll: number; refRunId: string } | null {
  const nll = run.metrics.fidelity_nll;
  if (typeof nll !== "number" || !Number.isFinite(nll)) return null;
  const fam = modelFamilyKey(run.model_repo);
  const peers = pool.filter(
    (r) =>
      modelFamilyKey(r.model_repo) === fam &&
      typeof r.metrics.fidelity_nll === "number" &&
      Number.isFinite(r.metrics.fidelity_nll),
  );
  if (!peers.length) return { isRef: true, delta: 0, nll, refRunId: run.run_id };

  const sorted = [...peers].sort((a, b) => {
    const ta = FIDELITY_META[resolveFidelity(a).tier].rank;
    const tb = FIDELITY_META[resolveFidelity(b).tier].rank;
    if (ta !== tb) return tb - ta;
    return (a.metrics.fidelity_nll as number) - (b.metrics.fidelity_nll as number);
  });
  const ref = sorted[0];
  const refNll = ref.metrics.fidelity_nll as number;
  return {
    isRef: ref.run_id === run.run_id,
    delta: Number((nll - refNll).toFixed(4)),
    nll,
    refRunId: ref.run_id,
  };
}
