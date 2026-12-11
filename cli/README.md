# receiptbench CLI

```
pip install "receiptbench[hub]"
receiptbench run --submit
```

Certified runs require Python 3.11 or later.

With no flags, `receiptbench run --submit` auto-probes common local OpenAI-compatible ports (`8000`, `8080`, `11434`, `1234`, `30000`), detects the served model ID and Hugging Face HEAD commit, and prompts only for missing fields.

Explicit flags for scripts and headless runs:

```
receiptbench run --submit --base-url http://localhost:8000 --model-repo ORG/MODEL --engine vllm --quant FP8 --cooling "stock air"
receiptbench validate bundle.rbz
receiptbench submit bundle.rbz
```

`run --dry-run` clones the pinned harnesses and captures provenance without calling a model. Dry-run bundles pass integrity checks but never rank.

After uploading, use the Hugging Face PR number to check [submission status](https://receiptbench.dev/submit#status). The bot posts the checklist on the PR and automatically publishes a ranked receipt when every check passes.
