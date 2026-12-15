# ReceiptIndex v0.7 scoring comparison · December 15, 2026

**All nine runs keep their positions.** DeepSeek-V4.1 Flash 1214 (#16) leads with 96 fully correct tasks and 86.47 out of 100. Changing the weights adds 0.02 to 0.25 points compared with simply rescaling v0.6.

Open [Scoring comparison](https://receiptbench.dev/scoring-preview) to expand each run or [compare by hardware](https://receiptbench.dev/scoring-preview?by=hardware) to see official ranks. The interactive page reads the current published receipts. The table below records the nine eligible receipts on this date.

## Scores in the same order under all three formulas

The first column gives the combined order for this comparison. Official ranks compare matching hardware only. Eight runs used two DGX Sparks. Run #9 is the only single-Spark run and has no hardware rank.

| Order | Run | Model and quantization | Sparks | Correct /109 | v0.6 /90 | Normalized /100 | v0.7 /100 | Change vs. normalized |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | [#16](https://receiptbench.dev/run/3cd177a2-85fd-41c0-80f2-0a9da016b127?indexVersion=0.7) | DeepSeek-V4.1 Flash 1214 · EXL3-v3-2.9bpw | 2× | 96 | 77.66 | 86.29 | **86.47** | +0.18 |
| 2 | [#15](https://receiptbench.dev/run/4c7b1fbf-d60a-479b-bdc8-c948bc7e9ade?indexVersion=0.7) | DeepSeek-V4.1 Flash 1017 · EXL3-2.8bpw | 2× | 95 | 76.84 | 85.38 | **85.56** | +0.18 |
| 3 | [#11](https://receiptbench.dev/run/9c1dc13a-1b2a-4392-b653-34fd852b9cdf?indexVersion=0.7) | GLM-5.3 Flash · EXL3-4bpw-M1e | 2× | 95 | 76.75 | 85.28 | **85.46** | +0.19 |
| 4 | [#14](https://receiptbench.dev/run/b6c9bfa9-0ae2-4300-8202-02eb6d06bf85?indexVersion=0.7) | GLM-5.3 Flash · EXL3-4bpw-M2-q8dense-q8head | 2× | 93 | 74.77 | 83.08 | **83.30** | +0.22 |
| 5 | [#6](https://receiptbench.dev/run/c849587b-a8e8-435c-9eb6-d2122078442e?indexVersion=0.7) | DeepSeek-V4.1 Flash pre-1017 · EAQ-2.16bpw | 2× | 89 | 72.12 | 80.13 | **80.28** | +0.15 |
| 6 | [#9](https://receiptbench.dev/run/0f07043d-4afe-4f19-b7a8-9ad37ae2d4a9?indexVersion=0.7) | Qwen4 35B · Cyber-Frost · FP8 | 1× | 88 | 71.66 | 79.63 | **79.74** | +0.11 |
| 7 | [#13](https://receiptbench.dev/run/d7575554-4b42-426c-a723-4e694cb4623b?indexVersion=0.7) | DeepSeek-V4.1 Flash pre-1017 · EXL3-Adaptive-Hot64-Attn5b | 2× | 89 | 71.19 | 79.10 | **79.36** | +0.25 |
| 8 | [#12](https://receiptbench.dev/run/d0b3a6dd-930b-434e-a093-4de28cc5c802?indexVersion=0.7) | Qwen4 35B · Cyber-Frost · NVFP4-FP8Spine-RoCE | 2× | 86 | 70.79 | 78.65 | **78.68** | +0.02 |
| 9 | [#7](https://receiptbench.dev/run/bcaa79a4-d745-4582-9a17-88d3e8607397?indexVersion=0.7) | DeepSeek-V4.1 Flash 1017 · EAQ-2.16bpw | 2× | 85 | 68.98 | 76.64 | **76.77** | +0.13 |

Ranks and changes use full precision. Scores and changes round separately to two decimals. For example, #13 gains 0.254982 points, which rounds to +0.25 even though the two displayed totals differ by 0.26.

## What the weights change

- **Speed breaks a tie on accuracy.** Both #15 and #11 finish 95 tasks correctly. Their speed contributions of 7.117 and 7.024 points put #15 ahead by 0.093 on v0.7.
- **Accuracy carries most of the weight.** On two Sparks, GLM-5.3 Flash #11 finishes nine more tasks correctly than Cyber-Frost #12. GLM leads by 6.79 points after speed credit.
- **A faster run can still win with fewer correct tasks.** Each extra full pass contributes 90/109 ≈ 0.826 accuracy points. A larger advantage in total speed points can outweigh that gap. The example in the combined order is #9 ahead of #13, on different hardware.

## Reproduce the calculation

Use all 109 scheduled tasks with thinking off. Let `C` count full passes. Let `S` sum `15 / (15 + max(0, seconds − 2))` over those passes. Every correct task earns full speed credit through two seconds and half credit at 17 seconds. Other tasks earn zero for both terms.

| Formula | Calculation | Accuracy weight | Speed weight |
| --- | --- | ---: | ---: |
| v0.6 | `(80 × C + 10 × S) / 109` | 80/90 | 10/90 |
| Normalized v0.6 | `unrounded v0.6 × 100 / 90` | 88.89% | 11.11% |
| v0.7 | `(90 × C + 10 × S) / 109` | 90% | 10% |

Normalization preserves every rank and tie. The change from normalized v0.6 to v0.7 is `(10 / 9) × (C − S) / 109`. Each speed credit is at most one, so this change is always nonnegative. The biggest gains go to runs with the largest gap between full passes and speed credit.

[ReceiptIndex v0.7](https://receiptbench.dev/standard#ranking) is the leaderboard default. It uses the existing evidence requirements. Long-prompt measurements and chat throughput remain available separately. No new CLI, benchmark run or submission is required. Choose **View options → Scoring version → v0.6 → Apply view** to see the [original v0.6 scores](https://receiptbench.dev/?m=index&indexVersion=0.6). Versions 0.6, 0.5 and 0.4 retain their 90-point scales. Normalization appears only in the comparison.

## Sources and checks

Derived from [ReceiptBench results](https://huggingface.co/datasets/receiptbench/results) by @ksekera (#15 and #16) and @randomllama (the other seven), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each linked receipt pins v0.7. [Scoring comparison](https://receiptbench.dev/scoring-preview) links to both versions of each receipt. For this snapshot each signed bundle matched its published SHA-256 digest and passed CLI 0.3.2 validation. The three score columns were independently calculated from the 981 task outcomes in the signed reports.
