export const SITE = {
  name: "ReceiptBench",
  tagline: "Comparable numbers. Actual receipts.",
  url: "https://receiptbench.dev",
  repo: "https://github.com/receiptbench/receiptbench",
  dataset: "receiptbench/results",
  datasetUrl: "https://huggingface.co/datasets/receiptbench/results",
};

export const GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench#subdirectory=cli";
export const UVX = `uvx --from "receiptbench[hub] @ ${GIT_SOURCE}"`;
export const RUN_SUBMIT = `uvx --from "receiptbench[hub] @ ${GIT_SOURCE}" receiptbench run --submit \\
  --base-url http://localhost:8000 \\
  --model-repo ORG/MODEL \\
  --revision FULL_40_CHAR_SHA \\
  --engine vllm --quant FP8 \\
  --cooling "describe your cooling"`;
