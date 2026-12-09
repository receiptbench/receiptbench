import type { HardwareClass } from "./types";

export const HARDWARE: Record<HardwareClass, { label: string; family: Family }> = {
  "spark-1x": { label: "1x DGX Spark", family: "spark" },
  "spark-2x": { label: "2x DGX Spark", family: "spark" },
  "spark-3x": { label: "3x DGX Spark", family: "spark" },
  "spark-4x": { label: "4x DGX Spark", family: "spark" },
  "rtx-3090": { label: "RTX 3090", family: "rtx" },
  "rtx-4090": { label: "RTX 4090", family: "rtx" },
  "rtx-5090": { label: "RTX 5090", family: "rtx" },
  "rtx-pro-blackwell": { label: "RTX Pro Blackwell", family: "rtx-pro" },
  "mac-m3-max": { label: "Mac M3 Max", family: "mac" },
  "mac-m4-max": { label: "Mac M4 Max", family: "mac" },
  "mac-m3-ultra": { label: "Mac M3 Ultra", family: "mac" },
  "mac-m4-pro": { label: "Mac M4 Pro", family: "mac" },
};

export type Family = "spark" | "rtx" | "rtx-pro" | "mac";

export const FAMILIES: { value: Family; label: string }[] = [
  { value: "spark", label: "DGX Spark" },
  { value: "rtx", label: "RTX" },
  { value: "rtx-pro", label: "RTX Pro Blackwell" },
  { value: "mac", label: "Mac" },
];

export const ENGINES: Record<string, string> = {
  vllm: "vLLM",
  sglang: "SGLang",
  llamacpp: "llama.cpp",
  mlx: "MLX",
  other: "Other",
};

export function hardwareLabel(c: string) {
  return HARDWARE[c as HardwareClass]?.label ?? c;
}

export function engineLabel(e: string) {
  return ENGINES[e] ?? e;
}
