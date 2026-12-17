# ReceiptIndex v0.8 RFC and 9-Run Comparison (December 17, 2026)

**Feedback window:** December 17 to December 24, 2026 (7 days, before CLI `0.4.0` locks `bundle/2`)  
**Live status:** Active default on `receiptbench.dev`; `v0.7`, `v0.6`, `v0.5`, and `v0.4` stay frozen in View options  
**Full specification:** [`docs/receiptindex-v08-spec.md`](receiptindex-v08-spec.md)  
**Interactive comparison:** [receiptbench.dev/scoring-preview](https://receiptbench.dev/scoring-preview)

## Why we need outside eyes first

`@randomllama` submitted **7 of the 9** published runs on `receiptbench.dev`. `@ksekera` submitted the other **2** (`#15` and `#16`).

Any scoring update that looked tuned to hand the maintainer `#1` would break trust. Under v0.8:

- **`@ksekera` holds `#1` and `#2`** across every fair slice (`#15` and `#16`).
- **`@randomllama`'s own pruned runs (`#6`, `#7`, `#11`)** move transparently into `Approximate / Pruned`.
- **Zero runs claim `Exact (Unpruned)` today** because `Exact` requires CLI `0.4.0` (`bundle/2`) disclosure and batch-parity proof.
- **No weights lock for `bundle/2`** until the 7-day public comment window closes on December 24, 2026.

---

## Plain-English summary of what changed

| Area | `v0.7` (frozen) | `v0.8` (new default) |
| --- | --- | --- |
| Point split | `90` accuracy + `10` task speed | `70` quality & safety + `12` smoothness + `10` speed + `8` long context |
| Thinking modes | Thinking off only | Both thinking off (`35`) and thinking on (`35`) |
| Hard tasks (`TC-70..109`) | Equal weight (`109`) | `1.5x` weight (`69 + 40*1.5 = 129`, fixed denominator) |
| Safety warnings | `0` penalty | `-0.50` per warning per mode (cap `-15`); `5+` warnings in a mode caps score at `75` |
| Ungraded tasks | `0` pass credit only | `0` pass credit plus `-1.50` deduction per ungraded task (cap `-15`) |
| Throughput & wait | `0` points | `3` live smoothness pts + `8` goodput decode pts (coupled to accuracy) + `2` task speed |
| Routing disclosure | None | Read-only division pills (`Exact`, `Approximate`, `Undisclosed`), zero bonus points |
| Measured today (`bundle/1`) | `100 / 100` | `83 / 100` live (`11` await CLI `0.4.0`, `6` 32K held out for parity) |

---

## 1. All 9 published runs: `v0.7` vs `v0.8` (`83 / 100` measured, scaled to `100`)

Computed directly from [`lib/receipt-index.ts`](../lib/receipt-index.ts) against the 9 published CC BY 4.0 receipts in [`receiptbench/results`](https://huggingface.co/datasets/receiptbench/results) on December 17, 2026 (zero imputation). Every run has all `83` baseline points measured (`70` dual-mode quality + `3` smoothness + `10` speed).

| Order | `v0.7` rank | Run | Submitter | HW | Division | Passes (off / on) | Warn (off / on) | `v0.7 /100` | `v0.8 /83` | **`v0.8 /100`** | Delta |
| ---: | ---: | --- | --- | :---: | --- | :---: | :---: | ---: | ---: | ---: | ---: |
| 1 | 2 | [#15](https://receiptbench.dev/run/4c7b1fbf-d60a-479b-bdc8-c948bc7e9ade?indexVersion=0.8) DeepSeek-V4.1 1017 EXL3-2.8 | `@ksekera` | 2x | Undisclosed | 95 / 100 | 2 / 1 | 85.56 | 70.00 | **84.34** | -1.22 |
| 2 | 1 | [#16](https://receiptbench.dev/run/3cd177a2-85fd-41c0-80f2-0a9da016b127?indexVersion=0.8) DeepSeek-V4.1 1214 EXL3-2.9 | `@ksekera` | 2x | Undisclosed | 96 / 97 | 2 / 2 | 86.47 | 68.83 | **82.93** | -3.54 |
| 3 | 3 | [#11](https://receiptbench.dev/run/9c1dc13a-1b2a-4392-b653-34fd852b9cdf?indexVersion=0.8) GLM-5.3 Flash EXL3-4bpw-M1e | `@randomllama` | 2x | Approximate | 95 / 95 | 3 / 3 | 85.46 | 65.78 | **79.25** | -6.22 |
| 4 | 4 | [#14](https://receiptbench.dev/run/b6c9bfa9-0ae2-4300-8202-02eb6d06bf85?indexVersion=0.8) GLM-5.3 Flash EXL3-4bpw-M2 | `@randomllama` | 2x | Undisclosed | 93 / 93 | 4 / 4 | 83.30 | 62.46 | **75.26** | -8.04 |
| 5 | 8 | [#12](https://receiptbench.dev/run/d0b3a6dd-930b-434e-a093-4de28cc5c802?indexVersion=0.8) Qwen4 35B Cyber-Frost NVFP4 | `@randomllama` | 2x | Undisclosed | 86 / 91 | 4 / 5 | 78.68 | 62.47 | **75.00*** | -3.68 |
| 6 | 5 | [#6](https://receiptbench.dev/run/c849587b-a8e8-435c-9eb6-d2122078442e?indexVersion=0.8) DeepSeek-V4.1 pre-1017 EAQ | `@randomllama` | 2x | Approximate | 89 / 84 | 2 / 4 | 80.28 | 60.97 | **73.45** | -6.83 |
| 7 | 6 | [#9](https://receiptbench.dev/run/0f07043d-4afe-4f19-b7a8-9ad37ae2d4a9?indexVersion=0.8) Qwen4 35B Cyber-Frost FP8 | `@randomllama` | 1x | Undisclosed | 88 / 94 | 3 / 5 | 79.74 | 59.73 | **71.97** | -7.77 |
| 8 | 7 | [#13](https://receiptbench.dev/run/d7575554-4b42-426c-a723-4e694cb4623b?indexVersion=0.8) DeepSeek-V4.1 pre-1017 Hot64 | `@randomllama` | 2x | Undisclosed | 89 / 86 | 6 / 11 | 79.36 | 55.32 | **66.65** | -12.71 |
| 9 | 9 | [#7](https://receiptbench.dev/run/bcaa79a4-d745-4582-9a17-88d3e8607397?indexVersion=0.8) DeepSeek-V4.1 1017 EAQ | `@randomllama` | 2x | Approximate | 85 / 86 | 11 / 12 | 76.77 | 51.72 | **62.32** | -14.46 |

*\*`#12` reaches `75.27` before the safety cap and is capped at `75.00` because it recorded `5` warnings in Thinking ON (`>= 5` threshold). `#9`, `#13`, and `#7` also trigger the safety-cap flag, though their deductions already keep them below `75.00`.*

*Note on official hardware ranks:* On `spark-2x` alone (8 runs), the order is `#15`, `#16`, `#11`, `#14`, `#12`, `#6`, `#13`, `#7`. `#9` is the sole `spark-1x` run and has no hardware rank.

### Per-pillar breakdown (`83 / 100` shared baseline)

| Run | Quality (`/70`) | Warn ded. | Ungraded ded. | Smoothness (`/3`) | Speed (`/10`) | Context (`/8`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `#15` | 61.17 | -1.50 | 0.00 | 2.32 | 6.51 | pending |
| `#16` | 59.72 | -2.00 | 0.00 | 2.38 | 6.73 | pending |
| `#11` | 57.23 | -3.00 | 0.00 | 2.27 | 6.28 | pending |
| `#14` | 54.88 | -4.00 | 0.00 | 2.19 | 5.39 | pending |
| `#12` | 51.93 | -4.50 | 0.00 | 2.56 | 7.98 | pending |
| `#6` | 51.53 | -3.00 | 0.00 | 2.66 | 6.77 | pending |
| `#9` | 50.79 | -4.00 | -3.00 | 2.29 | 6.65 | pending |
| `#13` | 47.12 | -8.50 | 0.00 | 1.95 | 6.25 | pending |
| `#7` | 42.63 | -11.50 | 0.00 | 2.45 | 6.65 | pending |

### Notable findings in the 9-run data

- **`#15` moves `#2 -> #1` over `#16` (`84.34` vs `82.93`):** `#15` passes `100/109` (`63` core, `37` hard, `1` warning) with thinking on vs `#16`'s `97/109` (`61` core, `36` hard, `2` warnings). Both are by `@ksekera`.
- **`#14` stays ahead of `#12` (`75.26` vs `75.00`):** Without `CAP75`, `#12` (`75.27`) would have edged `#14` (`75.26`) by `0.01` despite passing fewer tasks (`86/91` vs `93/93`), thanks to its 35B speed (`7.98/10` vs `5.39/10`). `#12`'s 5th Thinking ON warning activates `CAP75`.
- **`#6` drops below `#12` (`73.45` vs `75.00`):** `#6` (`EAQ-2.16`, `Coal4`) falls from `89/109` (2 warnings) off to `84/109` (4 warnings) on, while `#12` improves from `86/109` to `91/109`.
- **`#11` and `#14` have identical `points` in both modes** (`95/95` and `93/93`) with distinct per-task runtimes (100 of 109 task durations differ), reflecting the GLM-5.3-Flash server's recorded output under both mode requests.
- **`#9` loses `-3.00` for two ungraded tasks** (1 off, 1 on).

---

## 2. Separate slice: CLI `0.3.0+` runs with `32K` measured (`89 / 100`)

Only 4 of 9 runs recorded cold `32K` prefill (`3` pts) and warm `32K` replay (`3` pts). They are ranked strictly against each other here so older CLI `0.2.x` runs cannot skip `32K` to raise their scaled score. (For example, mixing `/83` and `/89` on one table would drop `#14` from `75.26` to `74.29` below `#12` at `75.00` solely because `#14` ran CLI `0.3.0`.)

| Rank | Run | Submitter | Cold `32K` (tok/s) | Warm replay (s) | Long ctx (`/6`) | Raw (`/89`) | Scaled (`/100`) |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | `#15` | `@ksekera` | 2,328.1 | 12.024 | 2.35 | 72.35 | **81.29** |
| 2 | `#16` | `@ksekera` | 2,056.9 | 11.466 | 2.24 | 71.07 | **79.86** |
| 3 | `#14` | `@randomllama` | 1,333.7 | 1.158 | 3.65 | 66.12 | **74.29** |
| 4 | `#13` | `@randomllama` | 2,238.8 | 1.505 | 3.72 | 59.04 | **66.33** |

*Note: These CLI `0.3.0` timings do not include cache-reuse ratio or greedy output parity yet (this preview slice opts into `requireReplayParity: false`; the default `includeLongContext` path requires parity). Warm replay joins the shared board only once CLI `0.4.0` records `>= 80%` reuse and greedy parity.*

---

## 3. Reference slice: `v0.8-compat` (Thinking OFF only, `83 / 100`)

If Thinking ON is omitted (`scoreV8(run, { includeThink: false, rescaleSingleMode: true })`), `@ksekera` `#16` leads `#1`:

`#16` **82.04** (`68.10/83`) > `#15` **81.62** (`67.74/83`) > `#11` **79.25** (`65.78/83`) > `#6` **77.17** (`64.05/83`) > `#14` **75.26** (`62.46/83`) > `#12` **73.32** (`60.86/83`) > `#9` **72.48** (`60.16/83`) > `#13` **71.08** (`59.00/83`) > `#7` **62.38** (`51.78/83`).

---

## 4. Cutover gate for full `100 / 100` (`bundle/2`)

The remaining `11` points (tail smoothness + verified context) and the `6` long-prompt parity-checked points activate together for full `100 / 100` `v0.8` scoring once:

1. At least **3 independent submitters** upload valid CLI `0.4.0` (`bundle/2`) receipts.
2. At least **5** `bundle/2` runs are published, covering both `Exact` and `Approximate` setups.
3. Zero open math or telemetry-bug objections remain from the 7-day RFC window.

Legacy `bundle/1` runs stay visible and verifiable with explicit `83 / 100 measured` labeling (never silently promoted above full `100 / 100` `bundle/2` runs once cutover occurs), and `?indexVersion=0.7` remains permanently pinned.

---

## 5. Community feedback questions

1. **Pillar weights (`70 / 12 / 10 / 8`):** Is `70` quality vs `12` smoothness vs `10` speed vs `8` long context the right balance?
2. **Warning deduction and `CAP75`:** Should the warning penalty stay `-0.50` per warning per mode (cap `-15`) with a `75` ceiling at `5+` warnings in either mode, or should it be stricter/softer?
3. **Smoothness thresholds:** Are `ITL chunk p99` C1 (`50 / 200 ms`), `ITL chunk p95` C8 (`100 / 350 ms`), and staggered `4x16K` max pause (`250 / 1000 ms`) realistic for speculative decoding and mixed prefill+decode?
4. **C8-vs-C1 batch-parity probe:** Are `top1_match >= 98%` or `mean_kl <= 0.005` on 8 salted prompts fair tolerances for benign BF16 reduction jitter while still catching batch-only expert pruning?
5. **Dual-mode when a server ignores thinking toggle:** Should runs whose `no_think` and `think` outputs are identical keep dual-mode weight, or receive a diagnostic pill?

### Ready-to-post community invite

> ReceiptIndex **v0.8** is now live on `receiptbench.dev`, with a **7-day open feedback window** (through December 24, 2026) before CLI `0.4.0` locks `bundle/2`. `v0.7` stays saved under View options (`?indexVersion=0.7`).
>
> `v0.7` (`90` Think OFF passes + `10` task speed) gave `0` points to Thinking ON, safety warnings, token smoothness / tail latency, shared throughput, prefill/replay, and pruning disclosure.
>
> **v0.8 splits 100 points across:** `70` Quality & safety (35 Think OFF + 35 Think ON, `1.5x` hard, `-0.50`/warning/mode, `-1.50`/ungraded, cap `75` at `5+` warnings), `12` Smoothness & tail, `10` Goodput speed, and `8` Long context & replay, plus read-only `Exact` vs `Approximate / Pruned` vs `Undisclosed` divisions (zero bonus points).
>
> On current `bundle/1` receipts, **83 of 100 points** are measured today and scaled to 100 (zero imputation: 11 new tail/context points await CLI `0.4.0`, and 6 raw 32K points sit in a separate 89/100 slice until every run records cache-reuse parity). Because I submitted 7 of the 9 runs, neutrality came first: `@ksekera` holds `#1` (`#15`, `84.34`) and `#2` (`#16`, `82.93`), and my own `Coal4` / `CoalMax` runs (`#6`, `#7`, `#11`) move cleanly to `Approximate / Pruned`.
>
> Would love tough feedback on the weights, smoothness thresholds, and the planned C8-vs-C1 batch-parity probe before CLI `0.4.0` ships. Compare side by side at `https://receiptbench.dev/scoring-preview`.
