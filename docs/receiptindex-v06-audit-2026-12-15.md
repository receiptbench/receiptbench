# ReceiptIndex v0.6 audit · 15 December 2026

Reviewed `fe3f082` against `09d337d` with example data disabled. The [previous audit](implementation-audit-2026-12-15.md) covers filters, local setup and copying commands.

## What changed

Summary opens on v0.6. Use **View options → Scoring version → v0.5 → Apply view** to recover the previous order. v0.4 remains available. Links that specify a scoring version keep it. Older saved Index URLs with `v=2&m=index` and no version still open v0.4.

The [formula](../lib/receipt-index.ts) gives up to 80 points for accuracy and 10 for completion speed. All 109 scheduled tasks count equally with thinking off. Only fully correct tasks earn either kind of credit. Each earns 80/109 plus up to 10/109 points. Speed credit is full through two seconds and half at 17 seconds. Ten long-prompt points remain pending.

The score uses unrounded values. A faster run can overcome a small accuracy gap. The deadline changes the on-time count only. The required signed evidence and repeat checks remain the same.

## Seven runs on two DGX Sparks

Derived from the [published receipts](https://huggingface.co/datasets/receiptbench/results) by @ksekera (#15) and @randomllama (other six), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Both versions use the same input records. Each receipt link identifies the exact recipe and revision.

| Receipt | Setup | Correct / 109 | v0.5 rank | v0.5 / 90 | v0.6 rank | v0.6 / 90 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [#15](https://receiptbench.dev/run/4c7b1fbf-d60a-479b-bdc8-c948bc7e9ade?indexVersion=0.6) | DeepSeek-V4.1 Flash · EXL3-2.8 | 95 | 1 | 73.72 | 1 | 76.84 |
| [#11](https://receiptbench.dev/run/9c1dc13a-1b2a-4392-b653-34fd852b9cdf?indexVersion=0.6) | GLM-5.3 Flash · M1e | 95 | 4 | 71.82 | 2 | 76.75 |
| [#14](https://receiptbench.dev/run/b6c9bfa9-0ae2-4300-8202-02eb6d06bf85?indexVersion=0.6) | GLM-5.3 Flash · M2 | 93 | 7 | 68.32 | 3 | 74.77 |
| [#6](https://receiptbench.dev/run/c849587b-a8e8-435c-9eb6-d2122078442e?indexVersion=0.6) | DeepSeek-V4.1 Flash · EAQ · c5534b9 | 89 | 2 | 73.38 | 4 | 72.12 |
| [#13](https://receiptbench.dev/run/d7575554-4b42-426c-a723-4e694cb4623b?indexVersion=0.6) | DeepSeek-V4.1 Flash · Adaptive | 89 | 6 | 68.39 | 5 | 71.19 |
| [#12](https://receiptbench.dev/run/d0b3a6dd-930b-434e-a093-4de28cc5c802?indexVersion=0.6) | Qwen4 35B · Cyber-Frost | 86 | 3 | 73.05 | 6 | 70.79 |
| [#7](https://receiptbench.dev/run/bcaa79a4-d745-4582-9a17-88d3e8607397?indexVersion=0.6) | DeepSeek-V4.1 Flash · EAQ · aee640e | 85 | 5 | 70.05 | 7 | 68.98 |

GLM #11 gained nine correct tasks over Qwen #12. Qwen still earned more speed points, 7.67 versus 7.02, and finished more correct tasks within ten seconds, 86 versus 81. DeepSeek #15 and GLM #11 tied on accuracy. Task speed decided their 0.09-point displayed gap. With one trial per task and no independent reruns, that gap offers little evidence of a repeatable lead.

## Verification

- `sfw npm run check` passed lint, TypeScript, 81 site tests and the production build. The existing Open Graph image lint warning and Node module-type warning remain.
- `node tests/e2e-hostile.mjs` passed against the production build, including the default, explicit v0.5 and older v0.4 URLs, malformed evidence and unranked receipts.
- Compared 2,048 v0.4 and v0.5 calculations with the prior implementation. All matched. An independent v0.6 calculation matched 980 valid cases to floating-point precision. All 44 deliberately damaged grids were rejected.
- Checked the seven displayed scores and ranks for both versions against the approved comparison at widths of 320, 390 and 1366 pixels. Tested changing, canceling and reloading the version, grouping, filters, Undo, task settings, charts, three-way comparison, pins, setup, copy controls and both local modes. Checked Summary and All metrics at 12 widths from 320 to 1440 pixels.
- Verified selected versions in receipt links, Markdown, JSON and SVG. Fixed unranked links that lost the selected version. Checked that thinking-on counts and thinking-off scoring are clearly identified in receipts and exports.
- Chromium and axe reported zero violations across 72 automated page and interaction scans in desktop light and mobile dark modes. This covers the tested states only.
- Offline CLI checks passed all 291 tests, built the source package and wheel, and parsed 96 generated commands across eight engines. The released CLI remains 0.3.0. Benchmark pins and bundle format are unchanged. No GPU benchmark, login, upload or deployment was performed.
