export type CheckGroup = "Signature & integrity" | "Harness & model pins" | "Hardware & log proof";

export const CHECK_GROUPS: CheckGroup[] = [
  "Signature & integrity",
  "Harness & model pins",
  "Hardware & log proof",
];

export const CHECKS: { group: CheckGroup; label: string; fix: string }[] = [
  { group: "Signature & integrity", label: "Bundle signature valid", fix: "Re-create the bundle with receiptbench run. Never edit files inside it." },
  { group: "Signature & integrity", label: "Every file matches the manifest", fix: "A file changed after signing. Run again." },
  { group: "Signature & integrity", label: "Model lineage matches signed observations", fix: "Check the model repository, revision and weight evidence, then run again. An Unknown source is allowed." },
  { group: "Signature & integrity", label: "Full Certified run, not a dry run or --quick check", fix: "Drop --dry-run and --quick. Tier 1 dev checks never rank." },
  { group: "Signature & integrity", label: "Metrics recomputed from the raw CSV match", fix: "Numbers in result.json must come from the raw CSV." },
  { group: "Harness & model pins", label: "Bundle reports the pinned harness commits", fix: "Use the released CLI. It fetches the pinned commits for you." },
  { group: "Harness & model pins", label: "Model pinned to a commit revision", fix: "Pass the 40-character commit with --revision. If omitted, the CLI uses a matching snapshot when available, then falls back to Hugging Face HEAD." },
  { group: "Harness & model pins", label: "Draftable and adversarial corpora both ran", fix: "Run the full command, not a single workload." },
  { group: "Harness & model pins", label: "Tool-Eval Hard Mode reports match both scores and the served model", fix: "Run the full Certified command so both thinking modes finish against the same model with enough gradable scenarios." },
  { group: "Harness & model pins", label: "Tokens from the API usage field, with the re-count as reported by the CLI", fix: "Included in receiptbench[hub]. For GGUF repos without base_model metadata, pass --tokenizer-repo." },
  { group: "Hardware & log proof", label: "Cooling declared", fix: "Describe the cooling on your rig with --cooling." },
  { group: "Hardware & log proof", label: "Cable declared for multi-box rigs", fix: "Add --cable with type and length." },
  { group: "Hardware & log proof", label: "At least 3 distinct repeats for each workload and concurrency, 45s or longer, zero request errors", fix: "Run the Certified default without --quick." },
  { group: "Hardware & log proof", label: "Throughput repeat noise at most 10% per workload and concurrency", fix: "Close other workloads and let the rig cool between runs." },
  { group: "Hardware & log proof", label: "Idle ports, weight hashes for the declared revision (this does not prove which weights were served), and NVIDIA clock snapshots. NVIDIA systems outside Windows also require an empty kernel error log", fix: "Run on the serving machine with permission to read any required logs." },
];
