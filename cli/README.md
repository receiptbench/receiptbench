# receiptbench CLI

```
pip install "receiptbench @ git+https://github.com/receiptbench/receiptbench@cli-v0.1.0#subdirectory=cli"
receiptbench keygen
receiptbench run --base-url http://localhost:8000 --model-repo ORG/MODEL --revision SHA --engine vllm --quant FP8 --cooling "stock air"
receiptbench validate bundle.rbz
receiptbench submit bundle.rbz
```

`run --dry-run` clones the pinned harnesses and captures provenance without calling a model. Dry-run bundles pass integrity checks but never rank.
