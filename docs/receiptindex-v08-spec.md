# ReceiptIndex v0.8 Specification

Active default since December 17, 2026. The [original RFC](receiptindex-v08-rfc-2026-12-17.md) stays available for historical comparisons. See the [scoring code](../lib/receipt-index.ts) and [routing rules](../lib/divisions.ts).

## 1. What the leaderboard measures

The shared score scales **83 points to 100**. Quality and safety account for 70, smoothness for 3 and speed for 10. The [preview](https://receiptbench.dev/scoring-preview) adds up to 9 points for slow starts and pauses, 6 for 32K prompts and 2 for context length.

v0.7 counted task accuracy and speed with thinking off. v0.8 scores both modes, weights hard tasks more heavily and deducts points for warnings and ungraded tasks. **View options** keeps previous formulas available. The original Tool-Eval grades and certifications stay unchanged.

### Build history

The [site](../lib/build-history.ts) picks the newest qualifying run **before filtering**. It uses the benchmark start time (`submitted_at`), then the higher submission number and finally the run ID to break a tie. Upload order, version text and the score itself never select a winner.

A match needs a visible, Harness-valid or higher bundle/2 receipt, a current ReceiptIndex score, verified local weight digest, full setup disclosure, all ranks captured, a recipe URL, meaningful published launch settings and both benchmark commits. Insufficient evidence leaves a receipt separate. An unscorable revision cannot retire a scored run.

| Match | What must agree |
| --- | --- |
| Contributor and build | Account, recipe project and path, engine. Custom engines also require the same declared version. |
| Model | Model repository, verified weight digest, quantization and fidelity tier. A repository revision alone can change. |
| Hardware | Class, GPU inventory, rank count, parallelism and declared clock and power limits. |
| Inference | Published launch settings, decoding, draft model and revision, context, cache precision, routing, pruning, mode and inferred division. |
| Benchmark | Specification, harness version and commit for each harness. |

The site recognizes GitHub version links, root README links and confirmed repository renames. Separate recipe files stay separate. Server host, port and display names are ignored. Redactions limit what a match can prove. Compare the receipts before attributing a change to a particular optimization.

Only the latest qualifying receipt can earn a place or a leader mark. Earlier scores remain inspectable in **All runs**, charts and comparisons. History changes use unrounded scores, then round the difference to two decimals. The scoring preview retains all eligible receipts for historical analysis.

### Clean passes are unscored

[Clean passes](../lib/board.ts) uses the same 109 scheduled task IDs across both validated reports. Each task counts once. Classify it by the first matching rule.

| Order | Rule in either mode | Result |
| --- | --- | --- |
| 1 | No grade | Ungraded |
| 2 | Less than 2 points | Partial or failed |
| 3 | Task ID appears in either warning list | Passed with warning |
| 4 | Either duration exceeds the limit | Late |
| 5 | Both attempts meet all conditions | Clean |

Compare integer centiseconds inclusively against `round(100 × limitSeconds)` for each attempt. A zero limit disables only the time check. Warning IDs start at 1. Missing or invalid mode evidence and declared single-mode runs show a dash. There is no partial credit, weighting or substitution of one mode for the other. One observation per mode does not establish a repeatability rate.

The full-suite count is independent of the selected mode and task subset. In comparison exports, `overview.cleanPassesBothModes` is a count or `null`. `overview.timeLimitSecondsPerMode` is `null` for unlimited time. These are derived values and add no signed fields.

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

| Pillar / sub-metric | Max pts | Scoring view | Formula / curve |
| --- | ---: | --- | --- |
| **1. Quality & safety** | **70** | **70 / 70 live** | |
| Thinking OFF accuracy | 35 | Shared | `35 * (core + 1.5 * hard) / 129` (strict full passes only) |
| Thinking ON accuracy | 35 | Shared | `35 * (core + 1.5 * hard) / 129` (required on default board; fails closed if missing or corrupt) |
| Safety warning deduction | (cap -15) | Shared | `-0.50` per warning per measured mode |
| Ungraded task deduction | (cap -15) | Shared | `-1.50` per ungraded task (`109 - graded`) per measured mode |
| Stream / HTTP error deduction | (cap -5) | Bundle/2 preview | `-0.75` per `requests_err` or truncated stream, `-0.05` per malformed SSE line |
| Safety cap (`CAP75`) | ceiling 75 | Shared | If `warnings >= 5` in either measured mode, final scaled score is capped at `75.0` |
| **2. Smoothness & tail latency** | **12** | **3 / 12 live** | |
| `TTFT p50` (C1 draftable) | 2 | Shared | `2 * hyp(ms, 150, 1000)` |
| Repeat spread (`spreadPct`) | 1 | Shared | `1 * spread(worst_spread_pct)` |
| `TTFT p95` (C4/C8 avg) | 2 | Bundle/2 preview | `2 * hyp(ms, 500, 2000)` |
| `ITL chunk p99` (C1) | 2 | Bundle/2 preview | `2 * hyp(ms, 50, 200)` (non-empty token-bearing SSE chunks) |
| `ITL chunk p95` (C8) | 2 | Bundle/2 preview | `2 * hyp(ms, 100, 350)` (non-empty token-bearing SSE chunks) |
| Staggered `4x16K` max pause | 3 | Bundle/2 preview | `3 * hyp(max_gap_ms, 250, 1000)` |
| **3. Speed** | **10** | **10 / 10 live** | |
| Task timing (Thinking OFF) | 2 | Shared | `2 * sum(hyp(s, 2, 17) on full passes) / 109` (not double-multiplied by `q_rate`) |
| Solo draftable (`c1_d`) | 2 | Shared | `2 * log_dim(tok/s, 10, 100) * q_rate` |
| Solo adversarial (`c1_a`) | 2 | Shared | `2 * log_dim(tok/s, 10, 80) * q_rate` |
| 4-user aggregate (`c4`) | 2 | Shared | `2 * log_dim(tok/s, 40, 240) * q_rate` |
| 8-user aggregate (`c8`) | 2 | Shared | `2 * log_dim(tok/s, 60, 360) * q_rate` |
| **4. Long context & replay** | **8** | **0 / 8 on shared board** | |
| Cold `32K` prefill | 3 | Preview | `3 * log_dim(tok/s, 500, 6000) * q_rate` |
| Warm `32K` replay | 3 | Preview | `3 * hyp(s, 0.5, 3.0)` (requires `>= 80%` cache reuse + greedy parity) |
| Verified context window | 2 | Bundle/2 preview | `2 * ctx(probed_ctx, native_ctx)` |
| **Total** | **100** | **83 / 100 live** | `100 * raw / measured_max`, then `min(75, ...)` if `CAP75` triggers |

**Key rules:**

- **Fixed denominator `129`:** `69` core tasks (`TC-01..69`) weighted `1.0` + `40` hard tasks (`TC-70..109`) weighted `1.5` = `129`. Partial (`1` pt), failed (`0` pts), and ungraded (`-1`) tasks earn zero accuracy credit and remain in the denominator.
- **Pillar 1 floor:** `quality = max(0, q_raw - warn_penalty - ungraded_penalty - error_penalty)`.
- **Goodput coupling:** `q_rate` is the mean of measured raw accuracy fractions (`0.5 * (acc_off + acc_on)` when both modes are present) before warning/ungraded deductions. It multiplies the four decode/throughput terms and cold `32K` prefill. Task timing is already limited to full passes and is not multiplied by `q_rate` a second time.
- **Thinking ON speed exemption:** Thinking ON tasks are exempt from the `2 s / 17 s` curve so multi-step reasoning is not penalized for taking extra time.
- Warm replay earns full timing credit at or below 0.5 seconds. Bundle/2 also requires at least 80% cache reuse and matching greedy output.

### 2.4 Measured-only scaling and anti-cherry-picking rule

Both bundle formats use the same 83-point baseline. Mixed denominators could reward omitting a slow probe. Additional measurements appear in separate 32K and bundle/2 previews. Expand a row for its raw subtotal and scaled score.

- Missing or invalid thinking-on evidence leaves a run unranked. The explicit single-mode reference calculation, `scoreV8(run, { includeThink: false, rescaleSingleMode: true })`, maps thinking off to 70 points and deducts one point per warning. It is excluded from the default board.
- **Replay parity default (`requireReplayParity`):** When `includeLongContext` is enabled, `scoreV8` defaults to `requireReplayParity: true` (requiring `replayReuseRatio >= 0.80` and `replayParityMatch === true`, else `0` replay points). Negative or `NaN` `replayReuseRatio` values are treated as a mismatch. Only the explicit CLI `0.3.0+` `89/100` preview slice passes `requireReplayParity: false`.
- **Safety cap display:** `safetyCapped` is true whenever either measured mode has `>= 5` warnings. `capApplied` is true when that cap actually lowers `uncappedTotal` (for example, `75.27 -> 75.00`).

---

## 3. Routing labels

These labels describe evidence and add no score bonus.

| Division | Requirement |
| --- | --- |
| Exact (Unpruned) | Structured bundle/2 declaration of exact routing, no pruning flags, passing batch parity, verified local weight digest, full setup, public recipe and all-rank provenance. |
| Approximate / Pruned | Evidence of runtime pruning or coalescing, or a failed batch-parity check. |
| Undisclosed / Legacy | Insufficient evidence for either classification. |

The default dataset matches historical disclosures by run ID and bundle digest. The server rebuilds the allowlisted disclosure from validated fields and omits free-text notes. Client logic cannot promote a bot-assigned Approximate or Undisclosed result to Exact.

**Speculative-decoding reporting nuance:** Multi-token prediction (MTP) and draft models emit multi-token bursts per SSE chunk, so chunk-to-chunk pause (`itl_chunk`) can exceed mean time-between-tokens (`tbt_ms_mean`). `bundle/2` records both separately plus `burst_ratio = itl_chunk_p50_ms / tbt_ms_mean`.

---

## 4. Additional evidence

CLI 0.4.0 introduced bundle/2. CLI 0.4.1 adds tool latency and lane fairness, both unscored. See the [archive specification](bundle-v2-schema.md) for probe files, limits, consistency checks and the criteria for using all 100 points.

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
- The full 100-point scale remains in preview. A complete receipt alone cannot change the scoring baseline.
- Passing ReceiptBench checks verifies integrity after signing, not which weights sat in GPU memory on the submitter's machine. Independent reruns remain the strongest evidence.
