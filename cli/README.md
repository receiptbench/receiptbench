# receiptbench CLI

```
python -m pip install --upgrade "receiptbench[hub]==0.3.2"
receiptbench versions
receiptbench run --submit
```

Certified runs require Python 3.11 or later. Use `receiptbench run --quick` for a short local test. Run without `--quick` or `--submit` to save a Certified bundle locally. Upload requires a passing bundle, a matching Hugging Face username and approval. Inspect the entire archive before approving because the preview may truncate large files.

With no flags, `receiptbench run --submit` auto-probes common local OpenAI-compatible ports (`8000`, `8080`, `11434`, `1234`, `30000`) and looks for the served model ID. Without `--revision`, a Certified run uses a matching local snapshot when detected, otherwise Hugging Face HEAD.

Use `receiptbench --version` for the installed package version. Use `receiptbench versions` or `receiptbench versions --json` offline to check the CLI, spec, harness version, archive format and exact benchmark commits. The website’s ReceiptIndex scoring version is selected separately and can change without a new benchmark run.

If the server uses an alias or serves several models, pass `--served-model` with the exact ID from `/v1/models`. On multi-model servers, pin `--revision` and check `--context-window` against the intended model.

Interactive Certified runs offer numbered selection if the server lists several models and you omit both `--model-repo` and `--served-model`. Keep credentials out of the engine URL. Supply the full flag names shown in `receiptbench run --help`.

To record server flags, put them last after `--launch-args --`. This records redacted launch metadata and leaves the running server unchanged. For example, `receiptbench run --quick --launch-args -- --parallel 8 --ctx-size 32768`.

## Model lineage

The CLI looks for the upstream checkpoint behind a quantized model. It checks the selected local model’s configuration or GGUF header when available and reads the pinned model card during the Certified weight check. A model ID can identify a parent even when the release date is unknown.

| Receipt label | Meaning |
| --- | --- |
| **Verified** | The pinned card identifies one parent and agrees with the selected snapshot or local metadata. The submission bot checks that card independently. An exact revision documented in a pinned recipe also qualifies. |
| **Detected** | A repository name, local metadata, model card or user selection identifies a likely release or parent. |
| **Unknown** | Evidence is missing or conflicts. The run can still rank. |

If sources disagree on the parent, an interactive Certified run offers a numbered choice. Press Enter to leave it unknown. A selection stays **Detected**. An explicit snapshot mismatch stays **Unknown**. Quick checks skip the Hub weight lookup and never prompt for lineage.

The signed bundle can include upstream repository IDs, release codes, evidence sources and your selection. Inspect these before approving publication. Lineage detection does not add local file paths, model files or full configuration contents. These labels describe the declared checkpoint. They do not prove which weights were loaded in memory or change scoring or certification.

## Run and submit

These commands show explicit settings, local validation and a separate upload.

```
receiptbench run --base-url http://localhost:8000 --model-repo ORG/MODEL --engine vllm --quant FP8 --cooling "stock air" --submitter YOUR_HF_USERNAME --out bundle.rbz
receiptbench validate bundle.rbz
receiptbench submit bundle.rbz --check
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
