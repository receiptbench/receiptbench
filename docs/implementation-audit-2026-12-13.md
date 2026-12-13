# ReceiptBench V2 implementation audit

Review of the local production build on December 13, 2026. See the [original audit](audit-2026-12-12.md) and [approved mockup](receiptbench-prototype-v2.html). No deployment, data publication or benchmark submission was part of this review.

## What changes the result

The opening view uses two DGX Sparks when timing data exists for that class, all 109 tasks, thinking off and a 10-second deadline. Six of the seven original receipts match the hardware filter. Each task needs a full pass at or before the deadline. The denominator includes all scheduled tasks, even when a task could not be graded. Warnings remain visible.

| Receipt | By 10 seconds | By 30 seconds |
| --- | ---: | ---: |
| #12 Cyber-Frost 35B | 86 | 86 |
| #11 GLM-5.3 Flash | 81 | 95 |

At 10 seconds both passed 70 of the same tasks. Another 16 passed only on #12 and 11 only on #11. The order reverses when the deadline changes. The two setups differ in several ways, so the comparison cannot isolate a single cause.

The deadlines were chosen after data collection. One contributor supplied all seven original receipts, with one trial per task and mode and no independent reruns. The on-time view is a pilot. It leaves the upstream grade, historical ReceiptIndex and certification rules intact. A formal timing standard would need predeclared deadlines, repeated independent sessions and held-out validation.

## Evidence and credits

- The [source snapshot](https://huggingface.co/datasets/receiptbench/results/tree/ad19618e2c326f7de2cd24e3d7a8d8016fc92b38) contains the seven receipts from [@randomllama](https://huggingface.co/randomllama). The [derived data](../lib/archive-evidence.json) uses [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes include extracting numeric scores, durations in centiseconds, affected task numbers, repeat measurements and available prompt counts.
- Checked each bundle digest against its row and used the bundle validator. The website joins the archive by both digest and receipt ID on the default dataset, after checking live visibility. The [reader](../lib/evidence.ts) checks pinned harness revisions, dimensions and consistency with published values. Missing timing evidence cannot earn a score.
- The [bot projection](../cli/receiptbench/evidence.py) derives optional fields for future validated bundles. This requires release of the bot changes to affect future public rows. No live rows were rewritten.
- Standard and About identify who measured what and explain ReceiptBench’s choices. Credits links to the pinned SparkLab and Tool-Eval Bench sources and includes their MIT notices. Both notices were checked against the pinned upstream files. The [reference list](../components/Methods.tsx) describes the ideas each project contributed.

## Verification

| Check | Result |
| --- | --- |
| Site | Typecheck, 26 tests and production build passed. Lint had zero errors and one existing image warning in the receipt share image renderer. |
| CLI | 258 tests passed. |
| Timing | 252 of 252 counts matched an independent tally from the original reports. Seven receipts × two modes × three task sets × six deadlines (5, 5.25, 10, 15, 30 seconds and no limit). |
| Hostile dataset | Production test passed with a simulated Hub. Covered hidden, invalid, duplicate and submitted rows, missing receipts, share images, sitemap and submission status outages. |
| Chromium | 20 page states across six width and theme combinations, plus 22 expanded states. No page overflow or automated violations in 142 axe-core 4.14.1 scans using WCAG A and AA tags through 2.2. |
| WebKit and Firefox | Each passed 30 layout checks across 320, 390 and 820 CSS pixels, plus deadline changes, Undo, dialog dismissal and preset navigation. |
| Interaction | Verified keyboard focus after reranking and resetting, custom deadlines, empty results, pinning, swapping, three-way comparison, setup checks, submission guidance, share URL redaction and parseable JSON and SVG downloads. |

The review caught an incorrect preset on receipt navigation, missing wait units, keyboard access to the expanded repeat table, a streamed 200 for missing receipts and horizontal scrolling in WebKit’s comparison controls. The final checks include these fixes.

To reproduce the project checks, run `sfw npm run check` and `node tests/e2e-hostile.mjs` sequentially. The latter uses a temporary directory inside the build output. Run the Python suite with `PYTHONPATH=cli` and `python -B -m unittest discover -s cli/tests` in a noninteractive shell. Browser scans and the independent timing tally were local review checks outside those suites.

## Follow-up review of the comparison and receipt screens

The second review covered the default-open detail table, clearer model names, the per-task time control and the new comparison layout. The site changes in `b0c9dc6` retain the v0.3 scoring formula. See the [ReceiptIndex evaluation note](receiptindex-next.md) for the tradeoffs and proposed complex-work protocol.

- Site checks passed with 30 tests, typecheck and a production build. Lint retained the existing image warning. The simulated Hub test passed.
- Chromium returned no automated violations or page overflow in 144 page checks and 28 expanded-state checks. WebKit and Firefox each passed 30 layout checks. Inspected the highlighted table in grayscale and tested keyboard and mobile controls.
- In the #12, #11 and #9 comparison at 10 seconds with thinking off, all three passed 67 shared tasks on time. The exclusive counts were 7, 6 and 1. The paired points analysis identifies which two runs it compares. The export names the scope of the all-task grade and the thinking-off index.
- At 1,200 CSS pixels in dark mode, the chart and additional measurements on #12 have a 16-pixel gap. The receipt and verification history also have a 16-pixel gap. The metric units fit at 320, 375, 390, 768, 960 and 1,280 CSS pixels.

## Remaining validation

Automated scans cannot establish accessibility conformance or usability for people with ADHD. Test with screen readers, physical phones and participants who use attention supports. Have participants find the best result at 10 seconds, change to 30 seconds, explain the reversal and return to the prior selection. Observe where they lose their place or need to remember a value across screens.
