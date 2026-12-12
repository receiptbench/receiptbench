export type CreditCategory = "harnesses" | "engines" | "community";

export interface CreditItem {
  id: string;
  name: string;
  author?: string;
  category: CreditCategory;
  usedFor: string;
  license: string;
  url?: string;
  note: string;
  requiresPermission?: boolean;
}

export const CREDIT_CATEGORIES: { id: "all" | CreditCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "harnesses", label: "Harnesses & datasets" },
  { id: "engines", label: "Engines & platforms" },
  { id: "community", label: "Community & recipes" },
];

export const CONFIRMED_VERIFIERS: string[] = [];

export const CREDIT_ITEMS: CreditItem[] = [
  // Harnesses & datasets
  {
    id: "sparklab",
    name: "sparklab",
    author: "harshilmathur",
    category: "harnesses",
    usedFor: "Tier 2A throughput harness: agent_bench.py, draftable and adversarial corpora, C1/C4/C8 repeats.",
    license: "MIT",
    url: "https://github.com/harshilmathur/sparklab",
    note: "Runs unmodified from its pinned GitHub commit. Full MIT license shipped below.",
  },
  {
    id: "tool-eval-bench",
    name: "tool-eval-bench",
    author: "SeraphimSerapis",
    category: "harnesses",
    usedFor: "Tier 2B accuracy harness: Hard Mode tool-calling scenarios (seed 42, thinking on/off).",
    license: "MIT",
    url: "https://github.com/SeraphimSerapis/tool-eval-bench",
    note: "Runs unmodified from its pinned release commit. Thanks to top contributors: siertum, jetnet, Whning0513, lhl, and ivanfioravanti.",
  },
  {
    id: "toolcall-15",
    name: "ToolCall-15",
    author: "stevibe",
    category: "harnesses",
    usedFor: "Tool-calling scenario methodology adapted by tool-eval-bench.",
    license: "MIT",
    url: "https://github.com/stevibe",
    note: "Upstream methodology credited by name; scenario text stays in upstream repos.",
  },
  {
    id: "typed-decisions",
    name: "Typed Decisions",
    author: "LocalLLaMA org",
    category: "harnesses",
    usedFor: "Hugging Face dataset test split used only when the optional decision-model plugin runs.",
    license: "Apache-2.0",
    url: "https://huggingface.co/LocalLLaMA",
    note: "Pinned by revision when invoked; license and NOTICE preserved.",
  },

  // Engines & platforms
  {
    id: "vllm",
    name: "vLLM",
    author: "vllm-project",
    category: "engines",
    usedFor: "High-throughput CUDA/ROCm inference server supported for ranked runs.",
    license: "Apache-2.0",
    url: "https://github.com/vllm-project/vllm",
    note: "CLI auto-records exact engine version, container digest, and safe launch flags.",
  },
  {
    id: "sglang",
    name: "SGLang",
    author: "sgl-project",
    category: "engines",
    usedFor: "Fast structured-generation and speculative-decoding server supported for ranked runs.",
    license: "Apache-2.0",
    url: "https://github.com/sgl-project/sglang",
    note: "CLI auto-detects quantization, context window, and stack hash.",
  },
  {
    id: "llamacpp",
    name: "llama.cpp",
    author: "ggml-org",
    category: "engines",
    usedFor: "Cross-platform GGUF inference engine (including llama-server and llama-swap setups).",
    license: "MIT",
    url: "https://github.com/ggml-org/llama.cpp",
    note: "CLI parses GGUF quant headers, KV-cache types, flash attention, and commit hash.",
  },
  {
    id: "exllama",
    name: "ExLlamaV2 / V3",
    author: "turboderp-org",
    category: "engines",
    usedFor: "EXL2 and EXL3 quantized GPU inference (including TabbyAPI OpenAI-compatible servers).",
    license: "MIT",
    url: "https://github.com/turboderp-org/exllamav2",
    note: "Supports custom bpw quant strings and automatic endpoint detection.",
  },
  {
    id: "ollama",
    name: "Ollama",
    author: "ollama",
    category: "engines",
    usedFor: "Local desktop and workstation OpenAI-compatible model runner.",
    license: "MIT",
    url: "https://github.com/ollama/ollama",
    note: "CLI queries local model metadata to pre-fill quant and context length.",
  },
  {
    id: "mlx",
    name: "MLX / mlx-lm",
    author: "ml-explore",
    category: "engines",
    usedFor: "Apple Silicon unified-memory inference across M1 through M4 Mac classes.",
    license: "MIT",
    url: "https://github.com/ml-explore/mlx",
    note: "Supported natively on macOS with automatic chip and memory class detection.",
  },
  {
    id: "tensorfold",
    name: "TensorFold",
    author: "ashhart",
    category: "engines",
    usedFor: "Community inference engine used in multi-node DGX Spark benchmark recipes.",
    license: "Apache-2.0",
    url: "https://github.com/ashhart",
    note: "Supported via OpenAI-compatible endpoint with build commit provenance.",
  },
  {
    id: "huggingface",
    name: "Hugging Face Hub",
    author: "huggingface",
    category: "engines",
    usedFor: "Model revision SHA resolution, weight hash lookups, and PR-backed public results Dataset.",
    license: "Apache-2.0 / Hub Terms",
    url: "https://huggingface.co",
    note: "Weights are referenced by repo and commit SHA only, never rehosted.",
  },

  // Community & recipes (publicly linkable recipes; founding verifiers remain gated by CONFIRMED_VERIFIERS)
  {
    id: "spark-vllm-docker",
    name: "spark-vllm-docker",
    author: "eugr",
    category: "community",
    usedFor: "Open serving recipe for running vLLM cleanly on DGX Spark rigs.",
    license: "MIT",
    url: "https://github.com/eugr/spark-vllm-docker",
    note: "Community serving recipe thanked by sparklab.",
  },
  {
    id: "dspark-vllm-gx10",
    name: "dspark-vllm-gx10",
    author: "Anemll",
    category: "community",
    usedFor: "Community vLLM serving configuration for GB10 / GX10 hardware.",
    license: "Open recipe",
    url: "https://github.com/Anemll/dspark-vllm-gx10",
    note: "Community serving recipe thanked by sparklab.",
  },
  {
    id: "deepseek-v4-flash-gb10",
    name: "deepseek-v4-flash-gb10",
    author: "hazyumps",
    category: "community",
    usedFor: "Community serving notes and tuning recipe for GB10 inference.",
    license: "Open recipe",
    url: "https://github.com/hazyumps/deepseek-v4-flash-gb10",
    note: "Community serving recipe thanked by sparklab.",
  },
  {
    id: "ds4",
    name: "ds4",
    author: "Entrpi",
    category: "community",
    usedFor: "Community serving configuration and benchmark scripts.",
    license: "Open recipe",
    url: "https://github.com/Entrpi/ds4",
    note: "Community serving recipe thanked by sparklab.",
  },
  {
    id: "sparkmodelbench",
    name: "SparkModelBench",
    author: "Enntity Labs",
    category: "community",
    usedFor: "Inspired ReceiptBench v0.3 Fidelity Tiers (Lossless/Calibrated/Lossy), optional teacher-forced ΔNLL, 32K prefix-cache replay TTFT, and per-model grouping.",
    license: "AGPL-3.0 / Open benchmark",
    url: "https://enntity.github.io/sparkmodelbench/",
    note: "Complementary DGX Spark engine benchmark; methodology ideas credited transparently while ReceiptBench uses its own Apache-2.0 probes and cryptographic receipts.",
  },
  {
    id: "rigmark",
    name: "RigMark & RigMark Quality",
    author: "Alex Ellis (OpenFaaS Ltd)",
    category: "community",
    usedFor: "Open local-LLM benchmarking methodology for long-context prefill and prompt-cache replay.",
    license: "MIT",
    url: "https://github.com/alexellis/rigmark",
    note: "Pioneered clean, repeatable local inference prefill/replay reporting.",
  },
  {
    id: "community-thanks",
    name: "Recipe & benchmark contributors",
    author: "0xSero · tpurtell · LibertAI · jasl · trenchnotes.blog",
    category: "community",
    usedFor: "Serving notes, tuning recipes, and reproducibility feedback across local AI hardware.",
    license: "Community",
    url: "https://trenchnotes.blog",
    note: "Thanked by sparklab for pushing open, reproducible local inference benchmarks forward.",
  },
];

// Kept for backwards compatibility if anything reads the legacy map shape
export const CREDITS: Record<string, [string, string, string, string][]> = {
  "Harnesses and data": CREDIT_ITEMS.filter((c) => c.category === "harnesses").map((c) => [
    c.author ? `${c.author} / ${c.name}` : c.name,
    c.usedFor,
    c.license,
    c.note,
  ]),
  "Engines and platforms": CREDIT_ITEMS.filter((c) => c.category === "engines").map((c) => [
    c.name,
    c.usedFor,
    c.license,
    c.note,
  ]),
  Community: CREDIT_ITEMS.filter((c) => c.category === "community").map((c) => [
    c.name,
    c.usedFor,
    c.license,
    c.note,
  ]),
};
