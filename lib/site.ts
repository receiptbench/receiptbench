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
export const CLI_VERSION = "0.2.14";
export const CLI_REF = "cli-v" + CLI_VERSION;
export const GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench@" + CLI_REF + "#subdirectory=cli";
export const UVX = `uvx --from "receiptbench[hub]==${CLI_VERSION}"`;
export const RUN_SUBMIT = UVX + " receiptbench run --submit";
