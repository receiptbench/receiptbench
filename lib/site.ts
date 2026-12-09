export const SITE = {
  name: "ReceiptBench",
  tagline: "Comparable numbers. Actual receipts.",
  url: "https://receiptbench.dev",
  repo: "https://github.com/receiptbench/receiptbench",
};

/** Production results dataset. Used whenever RECEIPTBENCH_DATASET is unset or blank. */
export const DEFAULT_DATASET = "receiptbench/results";

/** Dataset the site reads. Server only: the env var is not exposed to the browser. */
export function datasetId(): string {
  const v = typeof process !== "undefined" ? process.env.RECEIPTBENCH_DATASET?.trim() : "";
  return v && /^[\w.-]+\/[\w.-]+$/.test(v) ? v : DEFAULT_DATASET;
}

export function datasetUrl(id: string = datasetId()): string {
  return "https://huggingface.co/datasets/" + id;
}

// The one place to bump the CLI version the site tells people to install. Must be a tag or a full commit SHA,
// never a branch. Keep it equal to CLI_REF in cli/receiptbench/hub.py.
export const CLI_REF = "cli-v0.1.0";
export const GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench@" + CLI_REF + "#subdirectory=cli";
export const UVX = `uvx --from "receiptbench[hub] @ ${GIT_SOURCE}"`;
export const RUN_SUBMIT = `uvx --from "receiptbench[hub] @ ${GIT_SOURCE}" receiptbench run --submit \\
  --base-url http://localhost:8000 \\
  --model-repo ORG/MODEL \\
  --revision FULL_40_CHAR_SHA \\
  --engine vllm --quant FP8 \\
  --cooling "describe your cooling"`;
