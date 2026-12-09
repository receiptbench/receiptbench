# Security policy

## Reporting a vulnerability

Please report security issues privately with GitHub private vulnerability reporting:
https://github.com/receiptbench/receiptbench/security/advisories/new

Do not open a public issue for a vulnerability. We aim to acknowledge reports within 3 business days.

## Scope

- The ReceiptBench CLI (`cli/`)
- The submission bot and listing management workflows (`.github/workflows/`)
- The website (receiptbench.dev)

Submitted bundles are untrusted input. The bot never merges contributor pull requests on Hugging Face. It verifies the bundle, then commits the verified bytes and an allowlisted row to the dataset itself and closes the pull request.

## Removal and takedown

To have a submitted run removed, use the Security advisory link above, or open an issue titled "Removal request" with the run id and your reason. Maintainers remove listings with the audited `manage-listings` workflow. Deleted files can remain in Hugging Face dataset history; permanent removal from history uses Hugging Face `super_squash_history`, which a maintainer runs by hand.
