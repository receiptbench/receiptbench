import type { Run } from "./types";

const rev = (c: string) => c.repeat(40).slice(0, 40);

function example(id: string, model: string, hw: Run["hardware"]["hardware_class"], engine: string, quant: string, level: Run["cert_level"], m: [number, number, number, number, number, number]): Run {
  const [c1d, c1a, c4, c8, ttft, q] = m;
  const jitter = (v: number) => [v * 0.99, v, v * 1.012].map((x) => Math.round(x * 10) / 10);
  return {
    run_id: id,
    example: true,
    submitter: "example-submitter",
    submitted_at: "2026-12-01T12:00:00Z",
    spec_version: "0.1",
    harness_version: "0.1.0",
    cert_level: level,
    model_repo: "example-org/" + model.replace(/\s+/g, "-"),
    model_revision: rev(id.slice(-1)),
    quant,
    hardware: { hardware_class: hw, cooling: "Example cooling", parallelism: hw.startsWith("spark-") && hw !== "spark-1x" ? "TP" + hw[6] : "TP1" },
    software: { engine, engine_version: "example", spec_decoding: "none" },
    metrics: { c1_draftable_toks: c1d, c1_adversarial_toks: c1a, c4_agg_toks: c4, c8_agg_toks: c8, ttft_ms_p50: ttft, quality_score: q, repeats: 3, error_count: 0 },
    repeat_values: { c1_draftable_toks: jitter(c1d), c1_adversarial_toks: jitter(c1a), c4_agg_toks: jitter(c4), c8_agg_toks: jitter(c8), ttft_ms_p50: jitter(ttft) },
    verifications: level === "verified" || level === "reference"
      ? [{ verifier: "example-verifier", at: "2026-12-06T12:00:00Z", result: "pass", note: "Example re-run, within tolerance." }]
      : [],
  };
}

export const EXAMPLE_RUNS: Run[] = [
  example("example-a", "Example Model A 35B", "spark-2x", "vllm", "NVFP4", "verified", [168, 112, 410, 560, 310, 71.2]),
  example("example-b", "Example Model B 35B", "spark-2x", "sglang", "FP8", "valid", [142, 118, 360, 497, 290, 72.0]),
  example("example-c", "Example Model C 70B", "rtx-pro-blackwell", "vllm", "FP8", "reference", [62, 55, 240, 330, 420, 78.9]),
  example("example-d", "Example Model D 8B", "rtx-4090", "llamacpp", "Q4_K_M", "valid", [175, 160, 380, 460, 100, 58.3]),
  example("example-e", "Example Model E 30B", "mac-m4-max", "mlx", "MLX-4bit", "valid", [88, 70, 150, 190, 520, 68.9]),
  example("example-f", "Example Model F 35B", "spark-1x", "vllm", "NVFP4", "submitted", [96, 64, 210, 280, 380, 71.2]),
];
