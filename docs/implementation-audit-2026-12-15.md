# Filters and local runs · 15 December 2026

This pass covers changes after the [follow-up review](review-2026-12-15.md), from `f6e3fd9` through `b44d1ba`. The [original audit](audit-2026-12-15.md) covers the earlier website, CLI and benchmark changes. All changes remain local.

## Finding and trying a run

**Summary** opens with Overall, Accuracy and Chat speed. All metrics shows nine measurements. Hardware, Search, Filters and Share stay together. View options holds grouping and the scoring version.

**Filters** shows the family counts first. Setup, Evidence and Limits expand separately. The action button previews the number of matching runs. Active filters appear as removable tags. Clear filters keeps the selected hardware, grouping, scoring version and task deadline.

**Expand a result** to copy its reported setup or open Run locally. Full benchmark is preselected. Quick test is unranked. The command and agent prompt follow edited settings while Copy setup always uses the original public fields. Neither local mode submits results. Both require a compatible running server. Two of the eight published receipts had no startup guide and show Partial setup.

## Layout measurements

With examples disabled, Chromium displayed the same seven dual Spark runs in the same order in both views. The counts below include visible buttons, links and selects in the main content above the first result.

| Summary | Previous review | This pass |
| --- | ---: | ---: |
| Controls at 1366 px | 17 | 14 |
| Controls at 390 px | 12 | 11 |
| First result height at 390 px | 165 px | 165 px |

Both views fit at 320, 360, 390, 550, 660, 661, 768, 821, 1024, 1091, 1366 and 1440 px without horizontal page scrolling. Three-way comparison fit at 320, 390, 768 and 1440 px.

## Regression checks

| Area | Evidence |
| --- | --- |
| [Filters and Undo](../lib/filters.ts) | Checked 1,200 filter previews and 24,672 workload and Undo cases using offline fixtures. Fixed lost selections, stale wait limits and incompatible sorting. Browser checks covered empty results, invalid fields, keyboard focus, cancel, clear and changing grouping and scoring together. |
| [Local setup](../components/LocalRun.tsx) | Tried both modes on all eight published receipts. Checked copied text against previews, blocked clipboard access, edited values, restore, validation and repeat navigation. Switching models clears a stale revision and served ID. Changing settings clears confirmations. Both receipt types support `#setup` and older `#run-setup` links. |
| [Website tests](../tests/site.test.mjs) | `sfw npm run check` passed lint with no errors, TypeScript, 76 tests and the production build. All 15 static pages generated. Existing image lint and Node module-type warnings remain. |
| [Built site with malformed data](../tests/e2e-hostile.mjs) | `node tests/e2e-hostile.mjs` passed against the local fixture server, including ranked and unranked setup links, missing evidence, malformed records, hidden runs and submission status. |
| Accessibility | Axe reported zero violations in 54 Chromium scans. Each of desktop light and narrow dark mode covered 17 routes or views and 10 interaction states using WCAG 2.0 and 2.1 A and AA rules plus best practices. |
| [CLI compatibility](../cli/tests/smoke_site_commands.py) | The offline source and wheel build succeeded. A clean wheel install with Hub extras passed 291 CLI tests. All 96 generated command cases passed across eight engines, two revision choices, Quick, Full and Submit, and two CLI parsers with execution mocked. |

## Release considerations

- The [website command](../lib/site.ts) pins the released CLI 0.3.0. With a mocked multi-model server, that release read 1,024 tokens of context from the first model instead of the selected model’s 65,536. An unpinned revision could resolve to the repository head. Prefer a single-model endpoint. Otherwise specify the exact served ID, pin the revision and confirm context length. The corrected CLI source remains unreleased.
- Scoring weights, benchmark pins, version numbers, validation thresholds and submission consent are unchanged in this pass.
- These checks did not include a physical phone, a screen reader, a live GPU benchmark, live sign-in, submission or deployment.
