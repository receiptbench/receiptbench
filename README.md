# ReceiptBench

Comparable numbers. Actual receipts.

An open benchmark standard for local AI. Runs are signed, self-reported submissions checked against pinned tools; a run is Verified only when someone else re-ran it. Site: [receiptbench.dev](https://receiptbench.dev). Results: [receiptbench/results](https://huggingface.co/datasets/receiptbench/results).

- `app/` the Next.js site. It reads `runs.jsonl` from the dataset at build time and every 10 minutes, and shows an empty state when there is nothing to read.
- `cli/` the `receiptbench` CLI: runs the harnesses, writes one signed bundle, validates bundles.

```
npm install
npm run dev                    # RECEIPTBENCH_EXAMPLES=1 shows labeled example rows outside production
npm run check                  # lint, typecheck, build
cd cli && python3 -m unittest discover -s tests
```

Harnesses, run unmodified and pinned by commit: [harshilmathur/sparklab](https://github.com/harshilmathur/sparklab) and [SeraphimSerapis/tool-eval-bench](https://github.com/SeraphimSerapis/tool-eval-bench), both MIT (see `third_party/`). ReceiptBench code is Apache-2.0. Results are CC-BY-4.0.

## Signing in to submit

`receiptbench run --submit` signs in to Hugging Face with a browser device-code flow. On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes. The sign-in is kept in memory only, so each submit asks for a fresh approval.

## Security

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/receiptbench/receiptbench/security/advisories/new). See [SECURITY.md](SECURITY.md).

## Removal and takedown

To have a submitted run removed, use private vulnerability reporting or open an issue titled "Removal request" with the run id. Maintainers remove it with the audited `manage-listings` workflow. Removed files can remain in Hugging Face dataset history until a maintainer runs `super_squash_history`.
