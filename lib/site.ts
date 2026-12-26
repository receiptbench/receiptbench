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

// Promote a CLI here only after its wheel is available and verified on PyPI.
// The installed package derives its own Hub fallback tag from its package version.
export const CLI_VERSION = "0.4.1";
export const CLI_REF = "cli-v" + CLI_VERSION;
export const GIT_SOURCE = "git+https://github.com/receiptbench/receiptbench@" + CLI_REF + "#subdirectory=cli";
export const UVX = `uvx --from "receiptbench[hub]==${CLI_VERSION}"`;
export const CHECK_VERSIONS = UVX + " receiptbench versions --json";
export const MODEL_SOURCE_PROMPT = "If the CLI asks which upstream model I used, let me choose or press Enter for Unknown. Never guess from a server alias. Report the model source label separately from run certification.";
export const RUN_SUBMIT = UVX + " receiptbench run --submit";
