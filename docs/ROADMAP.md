# Roadmap

## ReceiptIndex v0.8 rollout

1. **December 17, 2026 (live now): v0.8 default + 7-day open RFC.**
   - Site defaults to ReceiptIndex `v0.8` (`70 / 12 / 10 / 8`), scoring the `83 / 100` fields measured on all current `bundle/1` receipts with zero imputation.
   - Read-only routing division labels (`Exact (Unpruned)`, `Approximate / Pruned`, `Undisclosed / Legacy`) appear with zero bonus points.
   - `v0.7`, `v0.6`, `v0.5`, and `v0.4` stay frozen in View options and permanent links.
   - Open feedback window runs through December 24, 2026 (see [`docs/receiptindex-v08-rfc-2026-12-17.md`](receiptindex-v08-rfc-2026-12-17.md)).
2. **December 17, 2026 · CLI `0.4.0` introduced `receiptbench-bundle/2`.**
   - Added backend validation, `hfbot.py` ingest, site sanitization, and the [bundle schema](bundle-v2-schema.md).
   - Supplies the remaining `11` telemetry points (`TTFT p95`, `ITL chunk p99` C1, `ITL chunk p95` C8, staggered `4x16K` max pause, and verified context window) plus warm `32K` replay cache-reuse ratio (`>= 80%`) and greedy output parity, C8-vs-C1 greedy batch-parity probe, vision sanity probe, structured `disclosure.json`, local served weight SHA-256 hashes, all-rank GPU provenance, explicit error component sums, and `ttfat_ms`.
3. **December 26, 2026 · CLI [`0.4.1`](https://pypi.org/project/receiptbench/0.4.1/) released on PyPI.**
   - Website commands and `AGENTS.md` now pin `0.4.1`. Full runs record multi-turn tool latency and lane fairness as unscored diagnostics.
4. **Full `100 / 100` `bundle/2` promotion gate.**
   - Enable the full `100 / 100` `v0.8` denominator on the shared board once at least **3 independent submitters** and at least **5** valid `bundle/2` runs (spanning `Exact` and `Approximate`) are published and no open math or telemetry objections remain.
   - Keep legacy `bundle/1` runs clearly labeled and never rank them silently ahead of full `100 / 100` runs.

## Future: support / donations

A Buy Me a Coffee or GitHub Sponsors link may come later, pending Robert's call. Nothing is linked today.
