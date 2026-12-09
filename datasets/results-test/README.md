---
license: cc-by-4.0
pretty_name: ReceiptBench test results
tags:
  - benchmark
  - llm
  - inference
---

# ReceiptBench test results

Test dataset for the ReceiptBench submission path. Rows here are not shown on receiptbench.dev.

Runs submitted to ReceiptBench. Each row in `runs.jsonl` points at a signed bundle under `submissions/`.

## License

Data is licensed under CC-BY-4.0.

## Schema (runs.jsonl, one JSON object per line)

| Field | Type | Notes |
| --- | --- | --- |
| run_id | string | uuid4 (test-* only on the test dataset) |
| submitter | string | Hugging Face account that opened the submission |
| submitted_at | string | ISO 8601 UTC |
| model_repo, model_revision | string | Declared by the submitter; revision is a 40-character commit |
| quant | string | Declared quantization |
| hardware, software | object | Declared rig and engine settings; launch args are allowlisted |
| metrics | object | Quality is self-reported by the submitter's harness output |
| cert_level | string | submitted, valid, verified, reference. Set by the bot or maintainers |
| hidden | boolean | Optional. Hidden rows stay in the data but are not shown on the site |
| bundle_path, bundle_sha256 | string | Set by the bot |
| raw_hashes | object | sha256 of raw files, used to reject copied data |

## Consent and what is collected

By submitting, you agree that the bundle and its row are public. The CLI shows an upload preview and asks for consent before uploading. Collected: the signed bundle (result, provenance, raw harness output), your Hugging Face username, and the submission time. Launch arguments and paths are redacted before the row is built. Do not submit secrets.

## Self-reported scores

Quality scores come from the submitter's own harness output inside their signed bundle. They are labeled "self-reported" on the site.

## Removal

See the [security policy](https://github.com/receiptbench/receiptbench/blob/main/SECURITY.md). Removed files can stay in dataset history until a maintainer runs `super_squash_history`.

## Audit

Maintainer actions (promote, hide, unhide, delete) are logged to `audit.jsonl`.
