import type { HardwareClass, Run } from "./types";

export const HARDWARE: Record<HardwareClass, { label: string; family: Family }> = {
  "spark-1x": { label: "1x DGX Spark", family: "spark" },
  "spark-2x": { label: "2x DGX Spark", family: "spark" },
  "spark-3x": { label: "3x DGX Spark", family: "spark" },
  "spark-4x": { label: "4x DGX Spark", family: "spark" },
  "rtx-3090": { label: "RTX 3090", family: "rtx" },
  "rtx-3090-2x": { label: "2x RTX 3090", family: "rtx" },
  "rtx-3090-4x": { label: "4x RTX 3090", family: "rtx" },
  "rtx-4070-ti": { label: "RTX 4070 Ti", family: "rtx" },
  "rtx-4080": { label: "RTX 4080", family: "rtx" },
  "rtx-4090": { label: "RTX 4090", family: "rtx" },
  "rtx-4090-2x": { label: "2x RTX 4090", family: "rtx" },
  "rtx-4090-4x": { label: "4x RTX 4090", family: "rtx" },
  "rtx-5070-ti": { label: "RTX 5070 Ti", family: "rtx" },
  "rtx-5080": { label: "RTX 5080", family: "rtx" },
  "rtx-5090": { label: "RTX 5090", family: "rtx" },
  "rtx-5090-2x": { label: "2x RTX 5090", family: "rtx" },
  "rtx-5090-4x": { label: "4x RTX 5090", family: "rtx" },
  "rtx-pro-blackwell": { label: "RTX Pro Blackwell", family: "workstation" },
  "rtx-pro-blackwell-2x": { label: "2x RTX Pro Blackwell", family: "workstation" },
  "rtx-a6000": { label: "RTX A6000", family: "workstation" },
  "rtx-6000-ada": { label: "RTX 6000 Ada", family: "workstation" },
  l40s: { label: "NVIDIA L40S", family: "workstation" },
  h100: { label: "NVIDIA H100", family: "workstation" },
  "mac-m1-ultra": { label: "Mac M1 Ultra", family: "mac" },
  "mac-m2-ultra": { label: "Mac M2 Ultra", family: "mac" },
  "mac-m3-max": { label: "Mac M3 Max", family: "mac" },
  "mac-m3-ultra": { label: "Mac M3 Ultra", family: "mac" },
  "mac-m4-pro": { label: "Mac M4 Pro", family: "mac" },
  "mac-m4-max": { label: "Mac M4 Max", family: "mac" },
  "mac-m4-ultra": { label: "Mac M4 Ultra", family: "mac" },
  "amd-strix-halo": { label: "AMD Strix Halo", family: "amd" },
  "amd-7900-xtx": { label: "RX 7900 XTX", family: "amd" },
  "amd-7900-xtx-2x": { label: "2x RX 7900 XTX", family: "amd" },
  "amd-mi300x": { label: "AMD MI300X", family: "amd" },
  custom: { label: "Custom Rig", family: "custom" },
};

export type Family = "spark" | "rtx" | "workstation" | "mac" | "amd" | "custom";

export const FAMILIES: { value: Family; label: string }[] = [
  { value: "rtx", label: "RTX Consumer" },
  { value: "mac", label: "Apple Silicon" },
  { value: "amd", label: "AMD / ROCm" },
  { value: "spark", label: "DGX Spark" },
  { value: "workstation", label: "Workstation / Pro" },
  { value: "custom", label: "Custom Rig" },
];

export const ENGINES: Record<string, string> = {
  vllm: "vLLM",
  sglang: "SGLang",
  llamacpp: "llama.cpp",
  exllama: "ExLlama",
  tensorfold: "TensorFold",
  ollama: "Ollama",
  mlx: "MLX",
  other: "Other",
};

/** Unknown custom hardware cannot establish a same-rig comparison. */
export function hardwareKey({ hardware, run_id }: Pick<Run, "hardware" | "run_id">) {
  if (hardware.hardware_class !== "custom") return hardware.hardware_class;
  const inventory = hardware.gpus?.map(g => g.trim().replace(/\s+/g, " ").toLowerCase()).sort();
  return inventory?.length && inventory.every(name => !["", "unknown", "n/a", "not available"].includes(name))
    ? "custom:" + JSON.stringify(inventory)
    : "unknown:" + run_id;
}

export function hardwareLabel(c: string, gpus?: string[]) {
  if (c === "custom" && gpus?.length) {
    const counts = new Map<string, number>();
    for (const gpu of gpus) {
      const clean = gpu.trim().replace(/^(?:NVIDIA GeForce |NVIDIA |AMD Radeon |AMD )/i, "").trim();
      if (!clean) return HARDWARE.custom.label;
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
    return [...counts].map(([name, count]) => count > 1 ? count + "x " + name : name).join(" + ");
  }
  return HARDWARE[c as HardwareClass]?.label ?? c;
}

export function engineLabel(e: string, version?: string | null) {
  if (e === "other" && version?.trim()) {
    const clean = version.trim();
    return clean.toLowerCase() === "tensorfold" ? "TensorFold" : clean;
  }
  return ENGINES[e] ?? e;
}

export function engineFullLabel(e: string, version?: string | null) {
  const base = engineLabel(e, version);
  const v = version?.trim();
  if (!v || base.toLowerCase() === v.toLowerCase()) return base;
  return `${base} ${v}`;
}
