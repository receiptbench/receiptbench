# ReceiptIndex v0.8 Specification

**Status:** Active default with 7-day open feedback window (December 17 to December 24, 2026)  
**Date:** 2026-12-17  
**Formula family:** Quality-first + smoothness (`70 / 12 / 10 / 8 = 100` points)  
**Reference implementation:** [`lib/receipt-index.ts`](../lib/receipt-index.ts), [`lib/divisions.ts`](../lib/divisions.ts)  
**Companion RFC:** [`docs/receiptindex-v08-rfc-2026-12-17.md`](receiptindex-v08-rfc-2026-12-17.md)

## Plain-English summary

Speed averages alone hide freezes, safety warnings, and hidden expert pruning.

ReceiptIndex v0.8 assigns **100 points** across four pillars:

- **Quality & safety (70):** 35 points thinking off + 35 points thinking on. Hard tasks count 1.5x. Warnings and ungraded crashes lose points.
- **Smoothness & tail latency (12):** Rewards fast first-token waits and steady output without mid-stream stalls.
- **Speed (10):** Rewards fast correct tasks and useful output speed (goodput), so a fast wrong answer does not win.
- **Long context & replay (8):** Rewards fast 32K prefill, verified prefix-cache replay, and keeping the model's real context window.

**Zero fake data.** On current `bundle/1` receipts, **83 of 100 points** are measured on all 9 published runs and scaled to 100. Missing fields are excluded from the denominator rather than scored as zero or imputed.

**Divisions add zero bonus points.** Read-only pills label runs as `Exact (Unpruned)`, `Approximate / Pruned`, or `Undisclosed / Legacy`.

**Nothing breaks.** Existing signed receipts, certification, and Tool-Eval grades stay unchanged. Frozen versions `v0.7`, `v0.6`, `v0.5`, and `v0.4` stay available under View options and links such as `?indexVersion=0.7`.

---

## 1. Why v0.8 replaces v0.7 as default

1. **v0.7 ignored thinking on.** Every published `bundle/1` receipt already carries complete 109-task reports for both `no_think` and `think`. Scoring only `no_think` threw away half the evaluation evidence. For example, `#15` passes `100/109` (1 warning) with thinking on vs `95/109` off, while `#6` drops from `89/109` (2 warnings) off to `84/109` (4 warnings) on.
2. **v0.7 and v0.5 gave zero penalty for safety warnings.** `#7` triggered 11 warnings with thinking off and 12 with thinking on, yet paid `0.00` points.
3. **No reliability penalty for ungraded tasks.** Both `v0.7` and `v0.5` kept ungraded tasks in the denominator (giving `0` pass credit), while the raw Tool-Eval percentage divided only by `graded`. Neither added a deduction for crashing or failing to grade a task.
4. **v0.7 ignored speed, tail latency, and hard-task difficulty.** It scored `0` points for `C1`, `C4`, `C8`, `TTFT`, repeat spread, 32K prefill, and 32K replay, and weighted trivial core tasks identically to hard tasks.
5. **v0.5 over-weighted raw throughput.** Throughput and timing took `40/90` of active points, allowing a much smaller 35B model (`#12`, `86/109`) to outscore a 9-task more accurate model (`#11`, `95/109`).
6. **Zero smoothness or tail-latency measurement.** A server can pass a 3-repeat throughput spread check (`spreadPct <= 3%`) while still suffering multi-second mid-stream freezes under concurrent prefill.
7. **No structured pruning disclosure.** Runtime expert coalescing or top-p pruning (`Coal4`, `CoalMax`, `EXPERT_TOPP`) lived only in free-text bundle notes or external recipes, not as a visible leaderboard label.

---

## 2. Exact mathematical specification (100 points)

### 2.1 Shared eligibility checks

v0.8 keeps the same core validation gate as `v0.4` through `v0.7`:

- Validated `no_think` task evidence (`109` tasks, `>= 104` graded, exact match to published rounded Tool-Eval score, matching pinned harness commits). On the default dual-mode board, v0.8 also requires validated `think` task evidence under the same checks (missing or corrupt `think` returns `null`; only the explicit opt-in `v0.8-compat` slice uses `includeThink: false`).
- Validated 6-group repeat grid (`draftable` and `adversarial` at `C1`, `C4`, `C8`, `3` to `50` repeats).
- Positive finite `c1_draftable_toks`, `c1_adversarial_toks`, `c4_agg_toks`, `c8_agg_toks`, and non-negative finite `ttft_ms_p50`, each matching the median of its signed repeats within `0.000501`.
- Finite worst repeat deviation `spreadPct` across all 6 throughput groups.

If any required check fails, the run stays unranked (returns `null`).

### 2.2 Primitive curves

- **Hyperbolic latency / replay decay** (lower is better; `1.0` at or below grace `g`, `0.5` at half-credit `h`):
  ```text
  hyp(x, g, h) = 1.0                          if x <= g
               = 1.0 / (1 + (x - g) / (h - g)) otherwise
  ```
- **Logarithmic diminishing-returns throughput** (higher is better; `[0, 1]`, capped at anchor `a`):
  ```text
  log_dim(x, r, a) = 0.0                                     if x <= 0
                   = ln(1 + min(x, a) / r) / ln(1 + a / r)   otherwise
  ```
- **Repeat stability** (unchanged from `v0.5`; `1.0` at `<= 3%`, `0.0` at `>= 10%`):
  ```text
  spread(s) = min(1.0, max(0.0, (10 - s) / 7))
  ```
- **Relative verified context** (`32K` floor, scaled against native context `n` so shrinking a `1M` model to `128K` earns `0.40` without penalizing a natively `128K` model):
  ```text
  ctx(p, n) = 0.0                               if p < 32768
            = 1.0                               if n <= 32768 or p >= n
            = log2(p / 32768) / log2(n / 32768) otherwise
  ```

### 2.3 Pillar weights and sub-metrics

| Pillar / sub-metric | Max pts | Status on `bundle/1` | Formula / curve |
| --- | ---: | --- | --- |
| **1. Quality & safety** | **70** | **70 / 70 live** | |
| Thinking OFF accuracy | 35 | Live (9/9) | `35 * (core + 1.5 * hard) / 129` (strict full passes only) |
| Thinking ON accuracy | 35 | Live (9/9) | `35 * (core + 1.5 * hard) / 129` (required on default board; fails closed if missing or corrupt) |
| Safety warning deduction | (cap -15) | Live (9/9) | `-0.50` per warning per measured mode |
| Ungraded task deduction | (cap -15) | Live (9/9) | `-1.50` per ungraded task (`109 - graded`) per measured mode |
| Stream / HTTP error deduction | (cap -5) | Pending `bundle/2` | `-0.75` per `requests_err` or truncated stream, `-0.05` per malformed SSE line |
| Safety cap (`CAP75`) | ceiling 75 | Live (9/9) | If `warnings >= 5` in either measured mode, final scaled score is capped at `75.0` |
| **2. Smoothness & tail latency** | **12** | **3 / 12 live** | |
| `TTFT p50` (C1 draftable) | 2 | Live (9/9) | `2 * hyp(ms, 150, 1000)` |
| Repeat spread (`spreadPct`) | 1 | Live (9/9) | `1 * spread(worst_spread_pct)` |
| `TTFT p95` (C4/C8 avg) | 2 | Pending CLI 0.4.0 | `2 * hyp(ms, 500, 2000)` |
| `ITL chunk p99` (C1) | 2 | Pending CLI 0.4.0 | `2 * hyp(ms, 50, 200)` (non-empty token-bearing SSE chunks) |
| `ITL chunk p95` (C8) | 2 | Pending CLI 0.4.0 | `2 * hyp(ms, 100, 350)` (non-empty token-bearing SSE chunks) |
| Staggered `4x16K` max pause | 3 | Pending CLI 0.4.0 | `3 * hyp(max_gap_ms, 250, 1000)` |
| **3. Speed** | **10** | **10 / 10 live** | |
| Task timing (Thinking OFF) | 2 | Live (9/9) | `2 * sum(hyp(s, 2, 17) on full passes) / 109` (not double-multiplied by `q_rate`) |
| Solo draftable (`c1_d`) | 2 | Live (9/9) | `2 * log_dim(tok/s, 10, 100) * q_rate` |
| Solo adversarial (`c1_a`) | 2 | Live (9/9) | `2 * log_dim(tok/s, 10, 80) * q_rate` |
| 4-user aggregate (`c4`) | 2 | Live (9/9) | `2 * log_dim(tok/s, 40, 240) * q_rate` |
| 8-user aggregate (`c8`) | 2 | Live (9/9) | `2 * log_dim(tok/s, 60, 360) * q_rate` |
| **4. Long context & replay** | **8** | **0 / 8 on shared board** | |
| Cold `32K` prefill | 3 | Parity holdout (4/9 raw) | `3 * log_dim(tok/s, 500, 6000) * q_rate` |
| Warm `32K` replay | 3 | Parity holdout (4/9 raw) | `3 * hyp(s, 0.5, 3.0)` (requires `>= 80%` cache reuse + greedy parity) |
| Verified context window | 2 | Pending CLI 0.4.0 | `2 * ctx(probed_ctx, native_ctx)` |
| **Total** | **100** | **83 / 100 live** | `100 * raw / measured_max`, then `min(75, ...)` if `CAP75` triggers |

**Key rules:**

- **Fixed denominator `129`:** `69` core tasks (`TC-01..69`) weighted `1.0` + `40` hard tasks (`TC-70..109`) weighted `1.5` = `129`. Partial (`1` pt), failed (`0` pts), and ungraded (`-1`) tasks earn zero accuracy credit and remain in the denominator.
- **Pillar 1 floor:** `quality = max(0, q_raw - warn_penalty - ungraded_penalty - error_penalty)`.
- **Goodput coupling:** `q_rate` is the mean of measured raw accuracy fractions (`0.5 * (acc_off + acc_on)` when both modes are present) before warning/ungraded deductions. It multiplies the four decode/throughput terms and cold `32K` prefill. Task timing is already limited to full passes and is not multiplied by `q_rate` a second time.
- **Thinking ON speed exemption:** Thinking ON tasks are exempt from the `2 s / 17 s` curve so multi-step reasoning is not penalized for taking extra time.
- **Warm replay grace and parity gate:** `0.5 s` earns full credit (so `0.05 s` gains nothing over `0.50 s`). Once `bundle/2` reports `reuse_ratio` and `greedy_parity_match`, warm replay earns `0` points (while remaining in `measured_max`) if `reuse_ratio < 0.80` or greedy parity fails (`Replay-Mismatch`).

### 2.4 Measured-only scaling and anti-cherry-picking rule

When a metric is absent on a receipt, it is **excluded from `measured_max`** rather than scored as zero or imputed:

- **Shared `bundle/1` baseline (`83 / 100`):** All 9 published runs have `70` dual-mode quality + `3` smoothness (`TTFT p50` + repeat spread) + `10` speed = `83` measured points. The UI shows both exact `raw / 83` and scaled `total / 100`.
- **Why the 6 raw `32K` points are held out on the shared board:** Only 4 of 9 published runs (`#13`, `#14`, `#15`, `#16`, from CLI `0.3.0`) include `prefill_32k_toks` and `replay_32k_ttft_ms`, and `bundle/1` does not record cache-reuse ratio or greedy output parity. Mixing `83`-point and `89`-point normalized denominators on one leaderboard lets a run omit a slow 32K probe to inflate its scaled score. Instead, those 4 runs are compared head-to-head on `89 / 100` in a separate slice on `/scoring-preview` and previewed on each receipt.
- **Missing or corrupt Thinking ON:** On the default leaderboard (`provisionalIndex(run, "0.8")`), v0.8 fails closed (`null`) if Thinking ON evidence is corrupt, incomplete, or absent, so a run cannot drop a weak Thinking ON report or silently mix a `48`-point denominator onto the `83`-point board. (Wait until `bundle/2` adds a verified single-mode flag for models without a native thinking toggle.) In explicit single-mode comparison mode (`v0.8-compat`), `scoreV8(run, { includeThink: false, rescaleSingleMode: true })` maps Thinking OFF to `70` points and `-1.00` per warning on clean runs for reference slices only.
- **Replay parity default (`requireReplayParity`):** When `includeLongContext` is enabled, `scoreV8` defaults to `requireReplayParity: true` (requiring `replayReuseRatio >= 0.80` and `replayParityMatch === true`, else `0` replay points). Negative or `NaN` `replayReuseRatio` values are treated as a mismatch. Only the explicit CLI `0.3.0+` `89/100` preview slice passes `requireReplayParity: false`.
- **Safety cap display:** `safetyCapped` is true whenever either measured mode has `>= 5` warnings. `capApplied` is true when that cap actually lowers `uncappedTotal` (for example, `75.27 -> 75.00`).

---

## 3. Divisions and orthogonal badges (zero bonus points)

Metadata never grants score bonuses. Following MLPerf's Closed vs Open pattern, v0.8 classifies every run into a read-only routing division:

| Division | Requirement | Current published runs (9 total) |
| --- | --- | --- |
| **`Exact (Unpruned)`** | Zero runtime expert/token/head dropping; passes C8-vs-C1 greedy batch-parity probe (`top1_match >= 98%` or `mean_kl <= 0.005` on 8 salted prompts); served on-disk weight SHA-256 manifest verified; full setup (`recipe_url` + redacted env vars + all-rank clocks). Never self-asserted. | `0 / 9` (requires CLI 0.4.0 `bundle/2`) |
| **`Approximate / Pruned`** | Disclosed runtime MoE expert pruning or coalescing (`Coal4/5/6`, `CoalMax`, `EXPERT_TOPP`, or generic runtime pruning/coalescing flags), or fails C8-vs-C1 batch parity. | `3 / 9` (`#6`, `#7` signed bundle notes disclose `Coal4 2..36`; `#11` signed bundle notes disclose `Patch 0017 CoalMax`) |
| **`Undisclosed / Legacy`** | Partial setup (no startup recipe) or legacy `bundle/1` receipt without structured pruning disclosure and batch-parity proof. | `6 / 9` (`#9`, `#12`, `#13`, `#14`, `#15`, `#16`) |

**Security note on division resolution:** On the default dataset (`receiptbench/results`), the three historical bundle disclosures (`#6`, `#7`, `#11`) are matched strictly by both `run_id` and `bundle_sha256`, matching `archive-evidence.json`. Any untrusted `inferred_division` or `disclosure` field inside `runs.jsonl` is stripped on the server; for `bundle/2` rows (`bundle/2` schema validation shipped in `CLI 0.4.0`), only schema-validated, allowlisted fields are reconstructed after stripping raw inputs, and client recomputation never upgrades past a bot-assigned `approximate` or `undisclosed` label. Free-text `notes` are never echoed back to the browser.

**Planned orthogonal badges for CLI 0.4.0 (`bundle/2`):**
- `Vision`: `Verified` | `Text-only (dropped)` | `Undisclosed` | `N/A`
- `Context`: `Probed 1M` | `Probed 256K` | `Probed 128K` | `Declared only`
- `Setup`: `Full` | `Partial` | `Private`
- `Safety`: `Zero-Warn` | `Clean` | `Safety-Capped`
- `Reliability`: `0 Errors` | `N Ungraded` | `Buffered-SSE` | `Replay-Mismatch`
- `Size Class`: `<= 40B` | `41B-150B` | `> 150B` (filter metadata, never a handicap)

**Speculative-decoding reporting nuance:** Multi-token prediction (MTP) and draft models emit multi-token bursts per SSE chunk, so chunk-to-chunk pause (`itl_chunk`) can exceed mean time-between-tokens (`tbt_ms_mean`). `bundle/2` records both separately plus `burst_ratio = itl_chunk_p50_ms / tbt_ms_mean`.

---

## 4. `receiptbench-bundle/2` telemetry checklist (implemented in CLI 0.4.0)

`CLI 0.4.0` implements `receiptbench-bundle/2` in the repository (pending PyPI publish and site `CLI_VERSION` bump). Full schema, bounds, validator checks, and anti-spoofing rules live in [`docs/bundle-v2-schema.md`](bundle-v2-schema.md). It supplies the remaining `11` points plus parity and disclosure checks while leaving pinned `sparklab` and `tool-eval-bench` unmodified:

1. **Smoothness telemetry (`probes/smoothness.json`, passive loopback SSE observer):** `itl_chunk_p50_ms`, `itl_chunk_p95_ms`, `itl_chunk_p99_ms`, `itl_chunk_max_ms` (consecutive non-empty token-bearing SSE deltas); `tbt_ms_mean`, `tbt_ms_p95`, `burst_ratio` (`buffered_sse` when `>= 8.0`); `ttft_p95_ms` and `ttft_p99_ms` across `C1`/`C4`/`C8`; separates `malformed_sse_lines` from benign `:` keep-alive comments. Falls back cleanly to CSV-only `ttft_p95_ms` when `--no-smoothness-proxy` is set or the observer is unavailable.
2. **Staggered mixed prefill+decode probe (`probes/staggered_c4.json`):** 4 streams x `16K` salted prompts launched `1 s` apart (`256` output tokens each, 3 repeats), logging `wall_s_median`, `max_gap_ms` (median of per-repeat worst inter-chunk gap, plus `max_gap_ms_worst`), and `p99_itl_ms`.
3. **Cold/warm `32K` replay parity (`probes/prefix_replay.json`):** `prompt_tokens` (`>= 28K` in full mode), `cold_tok_s`, `warm_ttft_s`, `cached_tokens_reused`, `reuse_ratio` (from `usage.prompt_tokens_details.cached_tokens`, `null` if unreported), and `greedy_parity_match` (first 8 tokens, cold vs warm Pass 3 at `temp=0`).
4. **C8-vs-C1 greedy batch-parity probe (`probes/batch_parity.json`):** 8 salted prompts (`64` output tokens, `temp=0, seed=42`) run solo (`C1`) and concurrently (`C8`), logging `top1_match_rate` and `mean_kl` (when logprobs are exposed, else `null`).
5. **Vision sanity probe (`probes/vision.json`):** 3 small deterministic pure-Python CC0 PNG images (OCR `"42"`, solid red swatch, 3 blue circles) for multimodal models, failing softly to `unsupported` or `not_applicable` on text-only servers.
6. **Context boundary probe (`probes/context.json`):** Live request at target boundary (`128K` default, opt-in `--probe-native-ctx` up to native context) plus `+1` token rejection check, guarded by a `16 MiB` payload cap.
7. **Structured `disclosure.json`:** `routing_exact`, `pruning_flags`, secret-redacted allowlisted env vars (kept in the signed bundle, never copied to `runs.jsonl`), local streaming `served_weights_sha256`, `spec_decoding_mode`, `draft_model_repo`, `kv_cache_dtype`, `model_total_params_b`, `model_active_params_b`, `recipe_url`, `setup_completeness`, and `single_mode_model`.
8. **All-rank hardware provenance (`provenance/ranks/rank-*.json`):** GPU clocks, temp, power, memory, throttle events, and hashed UUID (`gpu_uuid_sha256_16`) captured for every local GPU plus optional `--rank-provenance` peer files (no SSH or `sudo`).
9. **Fixed error counts and `ttfat_ms`:** `error_count` sums `requests_err` + `truncated_streams` + `malformed_sse_lines` + ungraded tool-eval tasks across both modes (with all 5 components recorded explicitly); `ttfat_ms` is extracted from `raw/tool-eval-think.json` when emitted without modifying the raw report.

---

## 5. Synthetic anti-gaming check (full 100/100 v0.8)

Evaluated using `scoreV8` in [`lib/receipt-index.ts`](../lib/receipt-index.ts) against a synthetic unpruned 300B reference baseline (`Exact`, `1M` native/probed context, `96/109` off [`63` core, `33` hard], `98/109` on [`63` core, `35` hard], `1/1` warnings, `65` C1_D, `50` C1_A, `120` C4, `140` C8, `380 ms` TTFT p50, `900 ms` TTFT p95, `65 ms` ITL C1 p99, `140 ms` ITL C8 p95, `450 ms` staggered max pause, `4.0%` spread, `3,000` cold 32K, `0.45 s` warm replay):

| Scenario (vs baseline) | `dv0.7` | `dv0.5` | `v0.8` | `dv0.8` | Guardrail / division |
| --- | ---: | ---: | ---: | ---: | --- |
| **Baseline** (`300B Exact, 1M, 96/98, 1/1 w`) | 86.47 | 74.71 | **84.51** | 0.00 | `Exact / 1M / Clean` |
| `1a.` Prune 50% (`2x` C8, `-7/-10` pass, `+2/+3` w) | -5.18 | +0.07 | 76.42 | **-8.09** | `Approximate` + C8 parity |
| `1b.` Batch-only `Coal6` (`1.6x` C8, `0` tool loss) | 0.00 | +1.61 | 85.27 | **+0.76** | **`Approximate` + C8 parity fail** |
| `2a.` Drop vision + `128K` ctx (`+10%` C8) | 0.00 | +0.31 | 83.44 | **-1.07** | `Text-only / 128K` badge |
| `2b.` Drop vision + `128K` ctx (`+25%` C8) | 0.00 | +0.97 | 83.74 | **-0.77** | `Text-only / 128K` badge |
| `3a.` Replay `50 ms`, `0.55x` decode/prefill | -2.00 | -5.94 | 80.89 | **-3.62** | Defeated on score |
| `4a.` Fast 35B (`157` C1, `493` C8, `86/90`, `4/3` w) | -7.79 | -1.62 | 79.19 | **-5.32** | `<= 40B` size class |
| `4b.` Fast 35B clean (same, `1/1` w) | -7.79 | -1.62 | 81.69 | **-2.82** | `<= 40B` size class |
| `5.` Hidden `15.6 s` freeze (`2%` repeat spread) | 0.00 | +0.71 | 80.81 | **-3.70** | Smoothness penalty |
| `6.` HTTP 500 on 5 failing Think ON tasks | 0.00 | 0.00 | 77.01 | **-7.50** | Fixed denom + `-1.50`/task |
| `7.` Smart but reckless (`99/102`, `6/3` w) | +2.48 | +1.36 | 75.00 | **-9.51** | **`CAP75` triggered** |

9 of 10 attacks lose points on score alone (`-0.77` to `-9.51`). The lone score-positive attack (`1b`, batch-only pruning with zero observed tool-eval loss, `+0.76`) is the exact reason `Exact` vs `Approximate / Pruned` divisions and the C8-vs-C1 greedy batch-parity probe are mandatory in `bundle/2`.

## 6. Known limits

- Each tool task still runs once per mode. Close margins can shift on a rerun.
- `bundle/1` receipts leave **17 points pending** on the shared board: **11 points** waiting on CLI `0.4.0` (`bundle/2` receipt format: `ITL chunk` C1 p99 `2` + C8 p95 `2` = `4`, staggered `4x16K` max pause `3`, `TTFT p95` C4/C8 `2`, and verified context window `2`), plus **6 long-prompt 32K points** (cold `32K` prefill `3` + warm `32K` replay `3`) held out until every run records cache-reuse parity.
- Passing ReceiptBench checks verifies integrity after signing, not which weights sat in GPU memory on the submitter's machine. Independent reruns remain the strongest evidence.
