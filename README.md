# ReceiptBench

Comparable numbers. Actual receipts.

An open, certified benchmark standard for local AI. Only runs that pass the pinned harness checks are ranked. Site: [receiptbench.dev](https://receiptbench.dev). Results: [receiptbench/results](https://huggingface.co/datasets/receiptbench/results).

- `app/` the Next.js site. It reads `runs.jsonl` from the dataset at build time and every 10 minutes, and shows an empty state when there is nothing to read.
- `cli/` the `receiptbench` CLI: runs the harnesses, writes one signed bundle, validates bundles.

```
npm install
npm run dev                    # RECEIPTBENCH_EXAMPLES=1 shows labeled example rows outside production
npm run check                  # lint, typecheck, build
cd cli && python3 -m unittest discover -s tests
```

Harnesses, run unmodified and pinned by commit: [harshilmathur/sparklab](https://github.com/harshilmathur/sparklab) and [SeraphimSerapis/tool-eval-bench](https://github.com/SeraphimSerapis/tool-eval-bench), both MIT (see `third_party/`). ReceiptBench code is Apache-2.0. Results are CC-BY-4.0.
