export type CheckGroup = "Signature & integrity" | "Harness & model pins" | "Hardware & log proof";

export const CHECK_GROUPS: CheckGroup[] = [
  "Signature & integrity",
  "Harness & model pins",
  "Hardware & log proof",
];

export const CHECKS: { group: CheckGroup; label: string; fix: string }[] = [
  { group: "Signature & integrity", label: "Bundle signature valid", fix: "Re-create the bundle with receiptbench run. Never edit files inside it." },
  { group: "Signature & integrity", label: "Every file matches the manifest", fix: "A file changed after signing. Run again." },
  { group: "Signature & integrity", label: "Full Certified run, not a dry run or --quick check", fix: "Drop --dry-run and --quick. Tier 1 dev checks never rank." },
  { group: "Signature & integrity", label: "Metrics recomputed from the raw CSV match", fix: "Numbers in result.json must come from the raw CSV." },
  { group: "Harness & model pins", label: "Bundle reports the pinned harness commits", fix: "Use the released CLI. It fetches the pinned commits for you." },
  { group: "Harness & model pins", label: "Model pinned to a commit revision", fix: "Pass a 40-character revision or omit --revision so the CLI resolves HEAD." },
  { group: "Harness & model pins", label: "Draftable and adversarial corpora both ran", fix: "Run the full command, not a single workload." },
  { group: "Harness & model pins", label: "Tool-eval Hard Mode ran, thinking on and off", fix: "Run the full command so both modes run." },
  { group: "Harness & model pins", label: "Tokens from the API usage field, with the re-count as reported by the CLI", fix: "Included in receiptbench[hub]. For GGUF repos without base_model metadata, pass --tokenizer-repo." },
  { group: "Hardware & log proof", label: "Cooling declared", fix: "Add --cooling. It is the only field you type by hand." },
  { group: "Hardware & log proof", label: "Cable declared for multi-box rigs", fix: "Add --cable with type and length." },
  { group: "Hardware & log proof", label: "3 or more repeats, >= 45s measurement window, zero request errors", fix: "Run the Certified default without --quick. Short burst windows are rejected." },
  { group: "Hardware & log proof", label: "Throughput repeat noise under 10%", fix: "Close other workloads and let the rig cool between runs." },
  { group: "Hardware & log proof", label: "Idle ports, weight hashes for the declared revision (this does not prove which weights were served), and on NVIDIA rigs GPU clocks and an empty kernel error log, all as reported by the CLI", fix: "Run on the serving machine, with permission to read the kernel log." },
];
