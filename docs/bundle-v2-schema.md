# `receiptbench-bundle/2` Schema and Ingest Contract

**Status:** Introduced in CLI `0.4.0`. The website pins [CLI `0.4.1`](https://pypi.org/project/receiptbench/0.4.1/).
**Updated:** 2026-12-26
**Companion spec:** [`docs/receiptindex-v08-spec.md`](receiptindex-v08-spec.md)
**Reference code:** [`cli/receiptbench/bundle.py`](../cli/receiptbench/bundle.py), [`cli/receiptbench/validate.py`](../cli/receiptbench/validate.py), [`cli/receiptbench/disclosure.py`](../cli/receiptbench/disclosure.py), [`cli/receiptbench/smoothness.py`](../cli/receiptbench/smoothness.py), [`cli/receiptbench/probes_v2.py`](../cli/receiptbench/probes_v2.py), [`cli/receiptbench/rows.py`](../cli/receiptbench/rows.py), [`lib/rowcheck.ts`](../lib/rowcheck.ts), [`lib/data.ts`](../lib/data.ts)

## Plain-English summary

`receiptbench-bundle/2` extends the signed `.rbz` archive format (`tar.gz`) with the telemetry, parity probes, structured disclosure, and per-rank hardware snapshots required to score the full `100 / 100` ReceiptIndex `v0.8` formula and classify runs into `Exact (Unpruned)`, `Approximate / Pruned`, or `Undisclosed / Legacy`.

- **Zero fake data.** Missing server fields are recorded as `null` (with `status` or `skipped_reason`) and excluded from scoring denominators. Nothing is fabricated or imputed.
- **Zero upstream harness edits.** `sparklab@b0b2f3c55250` and `tool-eval-bench@6ba05b80705d` remain pinned and unmodified.
- **Full `bundle/1` compatibility.** Every existing `receiptbench-bundle/1` receipt remains valid and bit-exact on `v0.4` through `v0.8`.
- **Shared board stays `83 / 100` until cutover.** Early `bundle/2` runs are displayed with their full `100 / 100` preview on `/run/[id]` and `/scoring-preview`, while the shared leaderboard stays on the `83 / 100` baseline until the cutover gate passes.

---

## 1. Archive layout and size caps

A `.rbz` archive is a gzip-compressed tar archive containing only regular files (no symlinks, hardlinks, directories, devices, absolute paths, `..`, backslashes, or duplicate names).

- **Global caps:** `MAX_MEMBERS = 64` entries, `MAX_BYTES = 100 MiB` uncompressed total.
- **Signing:** `manifest.json` lists `"format": "receiptbench-bundle/2"`, `created_at`, `signer_key_id`, `public_key`, and the SHA-256 hex digest of every other archive member. `manifest.sig` holds the base64-encoded Ed25519 signature over the exact canonical JSON bytes of `manifest.json`. (ReceiptBench stores the signature in `manifest.sig`, not `signature.json`.)

| Path pattern | Cap | `bundle/1` | `bundle/2` | Purpose |
| --- | ---: | --- | --- | --- |
| `manifest.json` | 64 KiB | Required | Required | Format tag, signer key, SHA-256 map of all members |
| `manifest.sig` | 4 KiB | Required | Required | Ed25519 signature over `manifest.json` |
| `result.json` | 64 KiB | Required | Required | Run metadata, hardware, software, summary metrics |
| `disclosure.json` | 32 KiB | Forbidden | Required | Structured routing, pruning, weights, and setup disclosure |
| `probes/smoothness.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | SSE smoothness percentiles and keep-alive separation |
| `probes/staggered_c4.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | Staggered `4x16K` mixed prefill+decode probe |
| `probes/prefix_replay.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | Cold/warm `32K` replay cache reuse and greedy parity |
| `probes/batch_parity.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | C8-vs-C1 greedy batch-parity probe |
| `probes/vision.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | 3-image deterministic CC0 vision sanity probe |
| `probes/context.json` | 256 KiB | Forbidden | Optional (written by CLI 0.4.0) | Live context boundary and `+1` over-limit check |
| `provenance/*.json` | 256 KiB | Optional | Optional | Clocks, idle proof, link state, kernel log, weights, thermal, fidelity, prefix_replay |
| `provenance/ranks/rank-N.json` | 32 KiB | Forbidden | Optional (written by CLI 0.4.0) | Per-rank GPU/host provenance (`N = 0..15`, contiguous) |
| `raw/*.csv` | 5 MiB | Required | Required | Unmodified signed SparkLab CSV outputs |
| `raw/tool-eval-{think,no_think}.json` | 20 MiB | Required | Required | Unmodified signed Tool-Eval Hard Mode reports |

To keep `result.json` safely under its 64 KiB cap, CLI `0.4.0` writes `disclosure.json`, `provenance/ranks/rank-*.json`, and all new `bundle/2` probes (`smoothness`, `staggered_c4`, `batch_parity`, `vision`, `context`) strictly as standalone signed files without embedding them inside `result.json`'s `provenance` object. For backward compatibility with `evidence.py`, the compact `prefix_replay` summary (~1 KiB) remains in `result.json`'s `provenance` object alongside `provenance/prefix_replay.json` and `probes/prefix_replay.json`, and `validate.py` verifies exact JSON equality between `probes/prefix_replay.json` and `provenance/prefix_replay.json` when both exist.

---

### Unscored agent diagnostics in CLI 0.4.1

Full runs write `provenance/agent_diagnostics.json` and include the same summary in `result.json` under `provenance.agent_diagnostics`. The diagnostics use `schema_version: 2` and do not affect scores or eligibility. Older receipts remain valid.

- `tool_latency` records five transitions after a priming call. Each turn measures milliseconds from request start to the first output delta, the first function name or argument, and stream completion. The median and worst times use the function event.
- `lane_fairness` reports median first-output waits by launch order and peak overlapping output windows per repeat. With valid usage, it also reports the median p10 throughput and median p90/p10 ratio across repeats. Rates include queueing and prefill. Serialized streams still count. See `probes/staggered_c4.json` for per-lane measurements.

## 2. Field-by-field JSON schemas

### 2.1 `disclosure.json`

| Field | Type | Nullable | Bounds / allowed values |
| --- | --- | --- | --- |
| `schema_version` | integer | No | Must equal `1` |
| `routing_exact` | boolean | Yes | Default `null` (never auto-`true`) |
| `pruning_flags` | array of strings | No | 0 to 32 items matching `^[A-Za-z0-9][A-Za-z0-9._:=/-]{0,63}$` |
| `env_vars` | object | No | Keys strictly in `ALLOWED_ENV_VARS` (see Section 4); never copied to `runs.jsonl` |
| `served_weights_sha256` | string | Yes | 64-char lowercase hex SHA-256 of canonical `{"files":{rel_posix:sha256}}` |
| `weights_file_count` | integer | No | `1..2048` when `served_weights_sha256` is non-null, else `0` |
| `spec_decoding_mode` | string | No | `none`, `ngram`, `draft`, `eagle`, or `mtp` |
| `draft_model_repo` | string | Yes | `org/model` format |
| `kv_cache_dtype` | string | Yes | Matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$` |
| `model_total_params_b` | number | Yes | `(0, 100000]` |
| `model_active_params_b` | number | Yes | `(0, 100000]` and `<= model_total_params_b` |
| `recipe_url` | string | Yes | `https://` URL, `<= 300` chars, no `user:pass@` credentials, no leading/trailing whitespace or control chars; must match `result.recipe_url` |
| `setup_completeness` | string | No | `full`, `partial` (default), or `private` |
| `single_mode_model` | boolean | Yes | `true` when model lacks a native thinking toggle, else `false` or `null` |

### 2.2 `probes/smoothness.json`

Captured via a transparent stdlib loopback HTTP/HTTPS observer proxy (`127.0.0.1:0`, opt-out `--no-smoothness-proxy`) while running unmodified `sparklab@b0b2f3c55250`. The proxy forwards every request and response byte untouched, tracks warmup vs measure windows from `sparklab`'s `=== c=N repeat=R (workload) ===` markers, and commits only the winning attempt when `run_sparklab` executes a warm noise retry.

If the observer is disabled or unavailable, `smoothness.py` falls back to `status: "csv_only"` (or `"skipped"` / `"unavailable"`), extracting only `ttft_p95_ms` if present in the SparkLab CSV and leaving `itl_chunk_*`, `tbt_ms_*`, and `burst_ratio` as `null`.

- **Percentiles:** deterministic R-7 linear interpolation, rounded to 3 decimal places.
- **Token-bearing SSE chunks:** consecutive `data:` JSON objects with non-empty `delta.content`, `delta.reasoning_content`, `delta.reasoning`, or `delta.tool_calls`.
- **Keep-alive vs malformed separation:** blank lines, `:` keep-alive comments (`keepalive_sse_lines`), SSE control fields (`event:`, `id:`, `retry:`), and `data: [DONE]` are never counted in `malformed_sse_lines`.
- **Time between tokens:** `tbt_ms_mean = (tok_times[-1] - tok_times[0]) * 1000 / (completion_tokens - 1)` when a stream emits at least 2 chunks and reports `usage.completion_tokens > 1`; otherwise `null`.
- **Burst ratio:** `burst_ratio = round(itl_chunk_p50_ms / tbt_ms_mean, 4)` when `tbt_ms_mean > 0`. `buffered_sse` is `true` when `burst_ratio >= 8.0`.
- **Aggregate `summary` fields (recomputed from `groups` and `repeats` by `validate.py`):**
  - `ttft_p95_c4_c8_ms`: mean of `(draftable, C4)`, `(adversarial, C4)`, `(draftable, C8)`, and `(adversarial, C8)` group medians (requires all 4 groups, else `null`).
  - `itl_chunk_p99_c1_ms`: mean of `(draftable, C1)` and `(adversarial, C1)` group medians.
  - `itl_chunk_p95_c8_ms`: mean of `(draftable, C8)` and `(adversarial, C8)` group medians.
  - `ttft_p95_ms`, `ttft_p99_ms`, `itl_chunk_p50_ms`, `itl_chunk_p95_ms`, `itl_chunk_p99_ms`, `tbt_ms_mean`, `tbt_ms_p95`: median across groups.
  - `itl_chunk_max_ms`: maximum across groups.
  - `burst_ratio`, `buffered_sse`, `malformed_sse_lines`, `keepalive_sse_lines`, `truncated_streams`, `requests_err`.

### 2.3 `probes/staggered_c4.json`

4 streams of salted deterministic `~16K`-token prompts (`44,000` chars) launched `1.0 s` apart (`max_tokens = 256`, `3` repeats). Skipped cleanly on `--quick`, `--skip-staggered`, or `context_window < 17000`.

- `status`: `measured`, `skipped`, or `error`.
- `max_gap_aggregation`: `"median_of_per_repeat_worst"`.
- `max_gap_ms`: median across the completed repeats of each repeat's worst inter-chunk gap across all 4 streams (validated to match `repeats[*].max_gap_ms` within `0.002`).
- `max_gap_ms_worst`: single worst repeat gap across the repeats (informational).
- `wall_s_median`, `p99_itl_ms`: medians across `repeats[*].wall_s` and `repeats[*].p99_itl_ms`.
- `repeats[]`: `repeat`, `streams_ok`, `streams_err`, `wall_s`, `max_gap_ms`, `p99_itl_ms`, `p95_itl_ms`, `p50_itl_ms`, `ttft_p95_ms`, `malformed_sse_lines`, `keepalive_sse_lines`, `truncated_streams`.

### 2.4 `probes/prefix_replay.json`

Three streaming passes over `/v1/chat/completions` (`temperature = 0`, `seed = 42`, `max_tokens = 12`):

1. **Cold (Pass 1):** salted `~32K` shared system prefix + Question 1. Measures `cold_ttft_ms` and `cold_tok_s` (`prefill_32k_toks`).
2. **Warm (Pass 2):** byte-identical prefix + Question 2 (different suffix so whole-prompt response caches cannot fake a hit). Measures `replay_ttft_ms` (`warm_ttft_s`), `cached_tokens_reused`, and `reuse_ratio`.
3. **Parity (Pass 3):** byte-identical prefix + Question 1 (warm KV replay). Compares the first 8 generated tokens against Pass 1 without altering Pass 1 or Pass 2 timings.

- `version`: `"v2"`. Retains all `v1` keys (`available`, `prefix_sha256`, `prompt_tokens`, `prompt_tokens_source`, `cold_ttft_ms`, `replay_ttft_ms`, `prefill_32k_toks`, `replay_speedup_x`).
- `warm_prompt_tokens`: integer `prompt_tokens` from Pass 2 usage, or `null`.
- `prompt_tokens_min_ok`: `true` when `prompt_tokens_source == "usage"` and `prompt_tokens >= 28000`. When `false` or `prompt_tokens < 28000`, `rows.py` omits `replay_reuse_ratio`/`replay_parity_match`, propagates `replay_prompt_tokens` and `prefix_replay_min_ok: false`, and `scoreV8` excludes `cold32k` and `warmReplay` from scoring.
- `cold_tok_s`: equals `prefill_32k_toks`.
- `warm_ttft_s`: `round(replay_ttft_ms / 1000.0, 4)`.
- `cached_tokens_reused`: non-negative int from Pass 2 `usage.prompt_tokens_details.cached_tokens`, or `null` if omitted by the server.
- `reuse_ratio`: `round(cached_tokens_reused / denom, 6)` in `[0.0, 1.0001]` where `denom = warm_prompt_tokens or prompt_tokens`; must be `null` when `cached_tokens_reused` is `null` or exceeds `1.0001 * denom`, and is required to match within `1e-4` whenever `cached_tokens_reused` is present and in range.
- `greedy_parity_match`: boolean or `null` (when parity pass fails). Whenever non-null, `parity_method` must be non-null and `compared_tokens` must be an integer `>= 1`.
- `parity_method`: `"token_ids"` (when integer token IDs are returned), `"logprobs_tokens"` (when `logprobs.content[].token` strings are returned), `"text_prefix"` (normalized whitespace tokens), or `null`.
- `compared_tokens`, `cold_sample`, `warm_sample` (scrubbed, capped at 160 chars).

### 2.5 `probes/batch_parity.json`

8 salted deterministic prompts (`max_tokens = 64`, `temperature = 0`, `top_p = 1.0`, `seed = 42`) executed sequentially (`C1`) and concurrently (`C8` via `threading.Barrier`). Requests `logprobs: true, top_logprobs: 5` and retries once without `logprobs` on HTTP 400/422.

- `status`: `passed`, `failed`, `skipped`, or `error`.
- `prompt_count`: integer (`8` default; `Exact` requires `>= 8`).
- `tokens_compared`, `tokens_matched`: integers summing `per_prompt[*]`. Per-prompt comparison uses `max(len(solo), len(batch))` so truncated batch output cannot score 100%.
- `top1_match_rate`: `round(tokens_matched / tokens_compared, 6)` in `[0.0, 1.0]`.
- `mean_kl`: non-negative float (weighted mean of normalized `KL(P || Q)` over overlapping top-logprob unions) or `null` when logprobs are unavailable.
- `passed`: `top1_match_rate >= 0.98` or (`mean_kl is not None`, `mean_kl <= 0.005`, and total `kl_positions >= 0.95 * tokens_compared` so sparse single-token KL cannot bypass `top1_match_rate`). Must be `null` when `status` is `skipped` or `error`.
- `per_prompt[]`: numeric-only records (`index`, `tokens_compared`, `tokens_matched`, `match_rate`, `mean_kl`, `kl_positions`, `comparison_mode`). Validator enforces `0 <= kl_positions <= tokens_compared`, `(mean_kl is None) == (kl_positions == 0)`, and `match_rate == tokens_matched / tokens_compared` within `1e-4`.

### 2.6 `probes/vision.json`

3 small deterministic pure-Python CC0 PNG images generated at runtime with `struct` and `zlib`:

1. `ocr_42`: `96x64` white image with crisp black `"42"` rendered from a 5x7 bitmap font scaled 6x.
2. `color_red`: `64x64` solid red `(255, 0, 0)` swatch.
3. `count_3`: `120x64` white image with 3 separated solid blue `(0, 64, 255)` circles.

- `status`: `verified` (3/3 pass), `failed` (accepted images, `< 3` pass), `unsupported` (HTTP 400/422 or explicit unsupported-image error), `not_applicable` (`--text-only` / `--skip-vision-probe`), or `error` (timeout/5xx).
- `total_count`: `3`; `passed_count`: `0..3`.
- `checks[]`: exact allowlisted keys `check`, `image_sha256`, `passed`, `http_status`, `answer_len` (no raw model text or extra keys allowed). For `verified` and `failed`, all 3 distinct canonical names and canonical `image_sha256` digests are required. Sends `chat_template_kwargs: {"enable_thinking": false}` (retrying once without it on HTTP 400/422) and retries once with `max_tokens = 256` if a thinking-by-default model returns empty `content` with non-empty `reasoning_content`.

### 2.7 `probes/context.json`

Live request at `target_ctx` (`131072` default when declared `context_window >= 131072`, else declared `context_window`; `--probe-native-ctx` probes `native_context_window` up to `4,000,000` tokens subject to a `16 MiB` payload cap). Skipped on `--quick`, `--skip-context-probe`, or missing/`< 1024` `context_window`. Runs a small 2-point calibration (`n1=16, n2=80` units) first when `usage.prompt_tokens` is available to separate fixed template/system overhead from per-unit tokenizer density before sizing the boundary payload and scaling the `+1` over-limit check.

- `status`: `measured`, `failed`, `skipped`, or `error`.
- `boundary_accepted`: boolean or `null`.
- `target_ctx`, `declared_ctx`, `native_ctx`, `probed_ctx`, `prompt_tokens`: positive integers or `null`.
- `probed_ctx_source`: `"usage"` or `"estimated"` (required when `status == "measured"`).
  - When `"usage"`, `validate.py` requires `probed_ctx == prompt_tokens` (positive integer). **Only `"usage"`-confirmed probes earn the 2 `verifiedContext` points in `scoreV8`, populate top-level `probed_context_window`, and display the `Probed ...` badge.**
  - When `"estimated"`, `validate.py` requires `prompt_tokens is null` and `0 < probed_ctx <= target_ctx`. The estimate stays recorded inside `bundle2_telemetry` for transparency, is excluded from `measuredMax` (not scored), and displays `Declared only`.
- `over_limit_checked`, `over_limit_rejected`, `over_limit_status`: checked when `boundary_accepted` and `probe_native_ctx` or `target_ctx == native_ctx` (uncapped).

### 2.8 `provenance/ranks/rank-N.json`

One file per GPU/rank (`rank-0.json` through `rank-15.json`, max 16, strict regex `^provenance/ranks/rank-(?:[0-9]|1[0-5])\.json$`, no leading zeros), captured via `nvidia-smi`, falling back to `rocm-smi`, or (when no `--rank-provenance` peer files are supplied) Apple Silicon `sysctl` or CPU info, plus optional local peer JSON files passed via `--rank-provenance` (never SSH or `sudo`).

- `gpu_uuid_sha256_16`: first 16 lowercase hex chars of SHA-256 of the GPU UUID (or `null`). Raw UUID fields (`uuid`, `gpu_uuid`) are forbidden by `validate.py`.
- `vendor`: `nvidia`, `amd`, `apple`, `cpu`, or `other`.
- `sm_clock_mhz`, `mem_clock_mhz`, `max_sm_clock_mhz`, `temp_c`, `power_draw_w`, `power_limit_w`, `memory_used_mib`, `memory_total_mib`: finite numbers or `null`.
- `throttle_events`: list of decoded NVML event names; `thermal_slowdown`: boolean.

### 2.9 `result.json` `metrics` additions

- `error_count = requests_err + truncated_streams + malformed_sse_lines + ungraded_tool_eval_think + ungraded_tool_eval_no_think`. All 5 component integers are stored explicitly in `result.json` and verified against raw CSVs, `probes/smoothness.json`, and Tool-Eval reports.
  - When SparkLab CSVs include `truncated_streams`, that column is the canonical source for `truncated_streams`.
  - `malformed_sse_lines` is taken from `probes/smoothness.json` only when `source == "sse_observer"` (never from SparkLab's `skipped_sse_lines`, which mixes in benign `:` keep-alives).
- `ttfat_ms`: median time-to-first-answer-token (ms) extracted from `raw/tool-eval-think.json` when emitted by the harness (`null` / omitted otherwise; the raw signed report is never modified).

---

## 3. Validation, ingest, and anti-spoofing rules

1. **`validate.py`:** Accepts `receiptbench-bundle/1` (unchanged checks, plus rejects any smuggled `disclosure.json`, `probes/*`, `provenance/ranks/*` member, or `bundle/2`-only metric keys in `result.json`) and `receiptbench-bundle/2` (requires valid `disclosure.json`, explicit error component fields matching their sum, valid rank entries with strict filenames, known probes only, exact equality between `probes/prefix_replay.json` and `provenance/prefix_replay.json`, strict bounds, and median/summary recomputation against signed per-repeat/per-prompt records). Also rejects `result.json` metrics claiming smoothness, staggered, or replay-parity numbers when the corresponding probe is missing or unavailable.
2. **`rows.py` + `hfbot.py`:** `build_row` ignores any client-supplied `division`, `division_evidence`, `inferred_division`, `division_reason`, `disclosure`, `bundle_format`, `bundle2_telemetry`, or `v08_telemetry` in `result.json`. After `validate_members` succeeds, `hfbot.py` reads `manifest.json["format"]` and calls `rows.attach_bundle2_fields`, which strips `bundle/2`-only metric keys on `bundle/1` and otherwise reconstructs `bundle_format`, sanitized `disclosure` (without `env_vars`), server-computed `division` + `division_evidence`, `bundle2_telemetry`, and orthogonal badge metadata strictly from the signed archive members.
3. **Why `Exact` is never self-asserted:** Both `disclosure.compute_division` (bot) and `lib/divisions.ts` (site) grant `exact` **only** when all 9 conditions hold:
   - `bundle_format == "receiptbench-bundle/2"`
   - No non-negated pruning/coalescing token in `quant`, `engine_version`, `launch_args`, or `notes` (and no archived pruning record match on `receiptbench/results`)
   - `disclosure.routing_exact === true`
   - `disclosure.pruning_flags` is empty
   - `probes/batch_parity.json` passed (`passed === true`, `prompt_count >= 8`)
   - `disclosure.served_weights_sha256` is a valid 64-hex SHA-256 and `weights_file_count >= 1`
   - `recipe_url` is a valid `https://` URL without credentials matching `disclosure.recipe_url`
   - `disclosure.setup_completeness === "full"`
   - `all_ranks_captured === true` (contiguous valid rank files covering at least `max(1, len(gpus), hardware_class_multiplier)`)
4. **`lib/rowcheck.ts` + `lib/data.ts`:** `getDatasetRuns` strips `notes`, `inferred_division`, `division_reason`, raw `division`, `division_evidence`, `disclosure`, `bundle2_telemetry`, `v08_telemetry`, and badge fields from every row first (and strips `bundle/2`-only metric keys when not `bundle/2`). Only when `bundle_format === "receiptbench-bundle/2"` does it rebuild sanitized `disclosure` and `bundle2_telemetry` objects via `sanitizeBundle2Disclosure` (cross-checking batch-parity thresholds and minimum rank count against `hardware`) and `sanitizeBundle2Telemetry`, deriving `probed_context_window` (only when `probed_ctx_source === "usage"`) and `setup_completeness` strictly from those sanitized objects, and combining division via `resolvePublishedDivision` (preserving bot-assigned `approximate` over any non-approximate recomputation, and never promoting bot-assigned `undisclosed` to `exact`).

---

## 4. Secret redaction allowlist

`disclosure.json` never reads `os.environ`. Only variables explicitly passed via `--disclose-env KEY=VAL` or `--env-file FILE` are inspected, and `redact.redact_env_vars` keeps **only** keys listed in `ALLOWED_ENV_VARS` (`cli/receiptbench/redact.py`) covering non-secret CUDA, ROCm, NCCL, PyTorch, vLLM, SGLang, llama.cpp, Ollama, FlashInfer, tokenizers, and ExLlama tuning flags.

- Any key outside `ALLOWED_ENV_VARS` or matching `SECRET_ENV_NAME` (`API_KEY`, `TOKEN` excluding exact `TOKENIZERS_PARALLELISM`, `SECRET`, `PASSWORD`, `PASSWD`, `PWD`, `PASS`, `AUTH`, `CREDENTIAL`, `BEARER`, `COOKIE`, `SESSION`, `PRIVATE_KEY`, `ACCESS_KEY`) is dropped completely.
- Any value containing `/`, `\`, `@`, `~`, control chars, IP addresses, private/Tailscale hostnames, UUIDs, URL userinfo, or secret-like prefixes/entropy is replaced with `<redacted>`.
- Even allowlisted `env_vars` stay inside the signed `.rbz` archive and are **not** copied into `runs.jsonl`.

---

## 5. `bundle/1` vs `bundle/2` compatibility matrix

| Aspect | `receiptbench-bundle/1` (CLI `<= 0.3.2`) | `receiptbench-bundle/2` (CLI `0.4.0+`) |
| --- | --- | --- |
| Validator acceptance | Accepted (unchanged checks; `bundle/2` files rejected) | Accepted (strict `bundle/2` checks) |
| `runs.jsonl` row shape | Unchanged | Adds `bundle_format`, `division`, `division_evidence`, `disclosure`, `bundle2_telemetry`, orthogonal badge fields |
| `v0.4` .. `v0.7` scores | Bit-exact unchanged | Same formula on shared core fields |
| `v0.8` default board | `83 / 100` measured, scaled to `100` | `83 / 100` shared baseline until cutover gate |
| `v0.8` full preview (`includeBundle2: true`) | Not applicable (`83 / 100`) | Up to `100 / 100` (`83 + 11 + 6`) |
| `Exact` division | Never (0/9) | Eligible when all 9 criteria pass |
| Orthogonal UI badges | Omitted (uncluttered) | Shown when verified metadata is present |

---

## 6. Full `100 / 100` `v0.8` activation gate

`provisionalIndex(run, "0.8")` remains strictly on the `83 / 100` shared denominator even when early `bundle/2` receipts are published, preventing `/100` and `/83` rows from silently mixing on one board.

`canActivateFullV08(runs)` in [`lib/receipt-index.ts`](../lib/receipt-index.ts) checks all three gate conditions:

1. At least **3 independent submitters** with ranked, non-hidden, non-example `bundle/2` runs scoring `measuredMax === 100`.
2. At least **5** qualifying `bundle/2` runs spanning both `Exact (Unpruned)` and `Approximate / Pruned`.
3. **0** open math or telemetry objections from the RFC window.

Activating the `100 / 100` default board after `canActivateFullV08` reports `ready: true` is an explicit maintainer change, not a silent automatic switch.
