# receiptbench CLI

```
pip install "receiptbench[hub]"
receiptbench run --submit
```

Certified runs require Python 3.11 or later.

With no flags, `receiptbench run --submit` auto-probes common local OpenAI-compatible ports (`8000`, `8080`, `11434`, `1234`, `30000`), detects the served model ID and Hugging Face HEAD commit, and prompts only for missing fields.

Explicit flags for scripts and headless runs:

```
receiptbench run --submit --base-url http://localhost:8000 --model-repo ORG/MODEL --engine vllm --quant FP8 --cooling "stock air"
receiptbench validate bundle.rbz
receiptbench submit bundle.rbz
```

Optional precision & environmental flags:

- `--fidelity-tier {lossless,calibrated,lossy}`: override automatic precision-tier inference from `--quant` and KV cache flags.
- `--ambient-c <C>`: self-reported ambient room temperature in °C (-100 to 100).
- `--wall-watts <W>` / `--wall-watts-idle <W>`: self-reported whole-system wall power under load and at idle (kept separate from measured GPU power).
- `--start-state {cold,warm}`: self-reported machine thermal state before ReceiptBench begins warmup.
- `--skip-prefix-replay` / `--skip-fidelity-probe`: skip the optional ~15s 32K prefix-cache replay or ~2s teacher-forced NLL probe.

Every Certified run also automatically builds `provenance/thermal.json` from the signed SparkLab GPU telemetry CSVs and before/after clock snapshots (at zero extra benchmark time) and runs a non-blocking teacher-forced NLL probe + 32K prefix-cache replay TTFT check (when context >= 34K).

`run --dry-run` clones the pinned harnesses and captures provenance without calling a model. Dry-run bundles pass integrity checks but never rank.

After uploading, use the Hugging Face PR number to check [submission status](https://receiptbench.dev/submit#status). The bot posts the checklist on the PR and automatically publishes a ranked receipt when every check passes.
