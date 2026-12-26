# Roadmap

## Current

- [Build history](receiptindex-v08-spec.md#build-history) keeps the latest qualifying revision in the ranking. Earlier receipts remain available for comparison in All runs.

- ReceiptIndex v0.8 scales 83 shared points to 100. Earlier formulas remain in View options. The [initial feedback period](receiptindex-v08-rfc-2026-12-17.md) ran December 17–24, 2026.
- CLI 0.4.0 introduced [bundle/2](bundle-v2-schema.md). [CLI 0.4.1](https://pypi.org/project/receiptbench/0.4.1/) adds unscored tool latency and lane fairness.
- The leaderboard pairs tasks across both thinking modes. [Clean passes](leaderboard-comparison.md) and links to SparkModelBench help compare builds without changing scores.

## Next evidence to collect

1. Seek independent repeats on the same hardware and build. Check whether differences in clean task counts survive reruns.
2. Check the [full score preview](https://receiptbench.dev/scoring-preview) against at least five complete bundle/2 runs from three independent submitters, including both Exact and Approximate results.
3. Resolve open objections before any scoring change. Keep earlier receipts comparable on their original scale. The preview never changes the default automatically.

## Future: support / donations

A Buy Me a Coffee or GitHub Sponsors link may come later, pending Robert's call. Nothing is linked today.
