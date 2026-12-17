SPEC_VERSION = "0.1"
HARNESS_VERSION = "0.1.0"
BUNDLE_FORMAT_V1 = "receiptbench-bundle/1"
BUNDLE_FORMAT = "receiptbench-bundle/2"
SUPPORTED_BUNDLE_FORMATS = (BUNDLE_FORMAT_V1, BUNDLE_FORMAT)

HARNESSES = {
    "sparklab": {
        "repo": "https://github.com/harshilmathur/sparklab",
        "commit": "b0b2f3c55250ba95ef04c295df326e92774b35cc",
        "license": "MIT (c) 2026 SparkLab",
    },
    "tool-eval-bench": {
        "repo": "https://github.com/SeraphimSerapis/tool-eval-bench",
        "commit": "6ba05b80705d47d201fb7bb72827d3e674502f86",
        "tag": "v3.2.0",
        "license": "MIT (c) 2026 SeraphimSerapis",
    },
}

HARDWARE_CLASSES = [
    "spark-1x", "spark-2x", "spark-3x", "spark-4x",
    "rtx-3090", "rtx-3090-2x", "rtx-3090-4x",
    "rtx-4070-ti", "rtx-4080", "rtx-4090", "rtx-4090-2x", "rtx-4090-4x",
    "rtx-5070-ti", "rtx-5080", "rtx-5090", "rtx-5090-2x", "rtx-5090-4x",
    "rtx-pro-blackwell", "rtx-pro-blackwell-2x",
    "rtx-a6000", "rtx-6000-ada", "l40s", "h100",
    "mac-m1-ultra", "mac-m2-ultra",
    "mac-m3-max", "mac-m3-ultra",
    "mac-m4-pro", "mac-m4-max", "mac-m4-ultra",
    "amd-strix-halo", "amd-7900-xtx", "amd-7900-xtx-2x", "amd-mi300x",
    "custom",
]

UNKNOWN_GPU_NAMES = ("", "n/a", "unknown", "not available")
ENGINES = ("vllm", "sglang", "llamacpp", "exllama", "tensorfold", "ollama", "mlx", "other")
FIDELITY_TIERS = ("lossless", "calibrated", "lossy")
START_STATES = ("cold", "warm")

CONCURRENCY = [1, 4, 8]
REPEATS = 3
WARMUP_SECONDS = 10
MEASURE_SECONDS = 45
WORKLOADS = ["draftable", "adversarial"]
SPARKLAB_SAMPLING = {"max_tokens": 512, "temperature": 1.0, "top_p": 0.95}

# Scenario coverage for the Tool-Eval Hard Mode suite at the pin above.
TOOL_EVAL_SCENARIOS = frozenset(f"TC-{n:02}" for n in range(1, 110))
TOOL_EVAL_MIN_COMPLETION = 0.95

QUICK_CONCURRENCY = [1, 4]
QUICK_REPEATS = 1
QUICK_WARMUP_SECONDS = 5
QUICK_MEASURE_SECONDS = 15

TOLERANCE = {
    "c1_draftable_toks": 0.05,
    "c1_adversarial_toks": 0.05,
    "c4_agg_toks": 0.05,
    "c8_agg_toks": 0.05,
    "ttft_ms_p50": 0.10,
}
QUALITY_TOLERANCE_POINTS = 1.5
NOISE_FLAG = 0.05
NOISE_FAIL = 0.10
