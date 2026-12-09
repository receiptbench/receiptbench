export const PLANNED_V02 = new Set([
  "prefill_32k_toks",
  "prefill_128k_toks",
  "prefill_256k_toks",
  "needle_score",
  "soak_minutes",
  "kernels_sha256",
]);

export const SCHEMA: Record<string, [string, string, string][]> = {
  Identity: [
    ["run_id", "uuid", "Harness, required"], ["submitter", "HF username", "Harness, required"], ["submitted_at", "ISO 8601 UTC", "Harness, required"],
    ["spec_version", "string", "Harness, required"], ["harness_version", "semver tag", "Harness, required"], ["harness_commit", "git sha", "Harness, required"], ["notes", "string", "You, optional"],
  ],
  Model: [
    ["model_repo", "HF repo id", "Harness, required"], ["model_revision", "40-char commit sha", "Harness, required"], ["quant", "string", "Harness, required"],
    ["context_window", "int", "Harness, required"], ["draft_model_repo", "HF repo id", "Harness, if used"], ["draft_model_revision", "40-char commit sha", "Harness, if used"],
  ],
  Hardware: [
    ["hardware_class", "enum: 34 hardware classes (RTX, Mac, AMD, DGX Spark, Workstation) + custom", "Harness, required"],
    ["parallelism", "string, for example TP2", "Harness, required"], ["interconnect", "string", "Harness, if multi-box"], ["cable", "string (type, length)", "You, if multi-box"],
    ["kernel", "string", "Harness, required"], ["driver_cuda", "string", "Harness, required"], ["clock_cap_mhz", "int or null", "Harness, required"], ["power_limit_w", "int", "Harness, required"],
    ["cooling", "enum + text", "You, required"], ["os_tuning", "object (governor, hugepages, etc.)", "Harness, required"], ["ambient_c", "number", "You, optional"],
  ],
  Software: [
    ["engine", "string (vllm, sglang, llamacpp, exllama, ollama, mlx, other)", "Harness, required"], ["engine_version", "string", "Harness, required"], ["stack_hash", "sha256 of image digest or lockfile", "Harness, required"],
    ["launch_args", "string[]", "Harness, required"], ["spec_decoding", "enum: none, ngram, draft, eagle, mtp", "Harness, required"], ["token_source", "const: api_usage", "Harness, required"],
    ["retokenized_match", "bool, client count matches reported tokens", "Harness, required"],
  ],
  Metrics: [
    ["repeats", "int, 3 or more", "Harness, required"], ["error_count", "int, must be 0", "Harness, required"], ["c1_draftable_toks", "float, median", "Harness, required"], ["c1_adversarial_toks", "float, median", "Harness, required"],
    ["c4_agg_toks", "float, median", "Harness, required"], ["c8_agg_toks", "float, median", "Harness, required"], ["prefill_32k_toks", "float, cold and warm", "Harness, required"], ["prefill_128k_toks", "float, cold and warm", "Harness, required"],
    ["prefill_256k_toks", "float, cold and warm", "Harness, required"], ["ttft_ms_p50", "float", "Harness, required"], ["quality_score", "float 0 to 100", "Harness, required"], ["tool_eval_hard_score", "float, thinking on and off", "Harness, required"],
    ["needle_score", "float 0 to 1, by depth", "Harness, required"], ["repeat_values", "float[][] (every repeat)", "Harness, required"], ["soak_minutes", "int", "Harness, optional"],
  ],
  Integrity: [
    ["raw_csv_sha256", "sha256", "Harness, required"], ["manifest_sha256", "sha256", "Harness, required"], ["corpus_hashes", "map of name to sha256", "Harness, required"],
    ["build_git_commit", "git sha per build", "Harness, required"], ["weights_sha256", "sha256 of weights", "Harness, required"], ["kernels_sha256", "sha256 of kernels", "Harness, required"],
    ["container_digest", "base container digest", "Harness, required"], ["clock_snapshots", "before and after", "Harness, required"], ["link_state", "network link state", "Harness, if multi-box"],
    ["idle_port_proof", "string", "Harness, required"], ["kernel_error_log", "empty log required", "Harness, required"],
    ["bundle_signature", "ed25519", "Harness, required"], ["signer_key_id", "string", "Harness, required"],
  ],
};
