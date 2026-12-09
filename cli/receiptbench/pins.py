SPEC_VERSION = "0.1"
HARNESS_VERSION = "0.1.0"
BUNDLE_FORMAT = "receiptbench-bundle/1"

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
    "rtx-3090", "rtx-4090", "rtx-5090", "rtx-pro-blackwell",
    "mac-m3-max", "mac-m4-max", "mac-m3-ultra", "mac-m4-pro",
]

CONCURRENCY = [1, 4, 8]
REPEATS = 3
WORKLOADS = ["draftable", "adversarial"]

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
