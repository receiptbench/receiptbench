# receiptbench CLI

```
python -m pip install --upgrade "receiptbench[hub]==0.4.1"
receiptbench versions
receiptbench run --submit
```

Certified runs require Python 3.11 or later. Use `receiptbench run --quick` for a short local test. Run without `--quick` or `--submit` to save a Certified bundle locally. Upload requires a passing bundle, a matching Hugging Face username and approval. Inspect the entire archive before approving because the preview may truncate large files.

With no flags, `receiptbench run --submit` auto-probes common local OpenAI-compatible ports (`8000`, `8080`, `11434`, `1234`, `30000`) and looks for the served model ID. Without `--revision`, a Certified run uses a matching local snapshot when detected, otherwise Hugging Face HEAD.

Use `receiptbench --version` for the installed package version. Use `receiptbench versions` or `receiptbench versions --json` offline to check the CLI, spec, harness version, archive format and exact benchmark commits. Choose the scoring version separately on the website.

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

## CLI 0.4.1 (`receiptbench-bundle/2`)

Certified runs write a signed `receiptbench-bundle/2` archive. The CLI and submission bot also accept existing `bundle/1` archives. Quick and dry runs skip the following probes. Unsupported checks are marked unavailable.

- **Smoothness observer (`probes/smoothness.json`):** passive `127.0.0.1` loopback SSE observer wrapping `sparklab` without modifying requests or signed CSVs. Records `itl_chunk_*`, `tbt_ms_*`, `burst_ratio`, `ttft_p95_ms`/`ttft_p99_ms`, and separates `malformed_sse_lines` from benign `:` keep-alive comments. Opt out with `--no-smoothness-proxy`.
- **Staggered `4x16K` (`probes/staggered_c4.json`):** 4 salted `~16K`-token streams launched 1 s apart (256 output tokens, 3 repeats). Opt out with `--skip-staggered`; skipped automatically below 17K context.
- **Unscored agent diagnostics** appear in the terminal and signed `provenance/agent_diagnostics.json` on full runs. They have no effect on ranking or eligibility.
  - Tool latency measures request start to first streamed function name or arguments after each of five synthetic page results (~2,400 characters each). The first forced call primes the conversation. The receipt stores all five times, median and worst in ms. No tools execute. Unsupported or incomplete calls give an unavailable result. Opt out with `--skip-tool-latency`.
  - Each tool turn also records time to first output (including reasoning) and stream completion. Function latency can include server buffering and reasoning.
  - C4 fairness uses each staggered lane’s reported completion tokens divided by full request time, including waiting and prefill. The summary reports the median of repeat p10 rates and the median of repeat p90/p10 ratios (1 means equal rates). It includes serialized runs. Compare median first-output times by launch order and peak overlapping output windows per repeat. These windows span first to last delta, including pauses. They cannot establish GPU concurrency. A single-delta stream makes overlap unknown (`?`). Missing usage preserves timing but omits rates. Raw per-lane data is in `probes/staggered_c4.json`. Opt out with `--skip-staggered`.
- **32K replay parity (`probes/prefix_replay.json`):** extends 32K replay with `cached_tokens_reused`, `reuse_ratio` (from `usage.prompt_tokens_details.cached_tokens`, `null` if omitted), and a Pass 3 cold-vs-warm greedy 8-token parity check.
- **C8-vs-C1 batch parity (`probes/batch_parity.json`):** 8 salted prompts (`64` tokens, `temperature=0`, `seed=42`) run solo and concurrently, logging `top1_match_rate` and optional `mean_kl`. Opt out with `--skip-batch-parity`.
- **Vision sanity (`probes/vision.json`):** 3 small deterministic pure-Python CC0 PNG images (OCR `"42"`, solid red swatch, 3 blue circles). Marks text-only servers `unsupported` or use `--text-only` / `--skip-vision-probe`.
- **Context boundary (`probes/context.json`):** live check at `128K` default (or `--probe-native-ctx` / `--native-context-window`) plus `+1` token rejection check. Opt out with `--skip-context-probe`.
- **Structured disclosure (`disclosure.json`) & all-rank provenance (`provenance/ranks/rank-*.json`):** routing/pruning declarations, strict allowlisted non-secret env vars (never copied to `runs.jsonl`), optional streaming SHA-256 of `--weights-dir`, and per-GPU snapshots with hashed UUIDs (`gpu_uuid_sha256_16`) plus optional `--rank-provenance <file.json>` for peer nodes.

Optional `bundle/2` disclosure flags (all optional so existing commands work unchanged):

- `--routing-exact` / `--no-routing-exact`: declare whether runtime routing is unpruned (`Exact` is never self-asserted; it requires passing 8-prompt batch parity, `--weights-dir`, `--recipe-url`, `--setup-completeness full`, and all-rank provenance).
- `--pruning-flag <FLAG>`: repeatable runtime pruning or coalescing flag name.
- `--disclose-env KEY=VAL` / `--env-file <FILE>`: serving environment variables filtered through the strict non-secret allowlist.
- `--weights-dir <DIR>`: local weights directory to compute streaming SHA-256 manifest digest (no local path is written).
- `--spec-decoding-mode {none,ngram,draft,eagle,mtp}`, `--kv-cache-dtype <DTYPE>`, `--total-params-b <B>`, `--active-params-b <B>`, `--setup-completeness {full,partial,private}`, `--single-mode-model`.
- `--rank-provenance <FILE>`: repeatable JSON file with peer-node GPU metrics for multi-node rigs (no SSH or `sudo`).

Every Certified run also automatically builds `provenance/thermal.json` from the signed SparkLab GPU telemetry CSVs and before/after clock snapshots (at zero extra benchmark time).

`run --dry-run` clones the pinned harnesses and captures provenance without calling a model. Dry-run bundles pass integrity checks but never rank.

## Read your result

Track the Hugging Face pull request at [Submission status](https://receiptbench.dev/submit#status). After validation, open the bot’s receipt link. Check the model, build and hardware before comparing.

Each submission keeps its own receipt. [Latest](https://receiptbench.dev/) ranks one qualifying run per build, even if the new score is lower. Expand the build to compare revisions or search [All runs](https://receiptbench.dev/?history=1) by receipt number. The site [matches published evidence](https://receiptbench.dev/standard#build-history) automatically. No extra CLI flags are needed.

[Clean passes](https://receiptbench.dev/standard#clean-passes) uses existing Tool-Eval results. Each task needs full credit and no warnings with thinking off and on, within the limit in each mode. You can change the deadline without a rerun. The count, tool latency and lane fairness are unscored.

On DGX Spark, [run both benchmarks](https://receiptbench.dev/standard#run-both) separately on the same setup. A ReceiptBench archive is only for ReceiptBench.
