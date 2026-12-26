export type Level = "submitted" | "valid" | "verified" | "reference";
export type FidelityTier = "lossless" | "calibrated" | "lossy";
export type Division = "exact" | "approximate" | "undisclosed";
export type StartState = "cold" | "warm";
export type BundleFormat = "receiptbench-bundle/1" | "receiptbench-bundle/2";
export type VisionStatus = "verified" | "failed" | "unsupported" | "not_applicable" | "error";
export type SetupCompleteness = "full" | "partial" | "private";
export type ProbedCtxSource = "usage" | "estimated";

export type RunDisclosure = {
  schema_version?: number;
  routing_exact?: boolean | null;
  pruning_flags?: string[];
  batch_parity_passed?: boolean | null;
  setup_completeness?: SetupCompleteness | null;
  served_weights_verified?: boolean | null;
  served_weights_sha256?: string | null;
  weights_file_count?: number | null;
  all_ranks_captured?: boolean | null;
  rank_count?: number | null;
  spec_decoding_mode?: string | null;
  kv_cache_dtype?: string | null;
  single_mode_model?: boolean | null;
};

export type Bundle2Telemetry = {
  ttft_p95_ms?: number | null;
  ttft_p99_ms?: number | null;
  itl_chunk_p50_ms?: number | null;
  itl_chunk_p95_ms?: number | null;
  itl_chunk_p99_c1_ms?: number | null;
  itl_chunk_p95_c8_ms?: number | null;
  itl_chunk_max_ms?: number | null;
  tbt_ms_mean?: number | null;
  tbt_ms_p95?: number | null;
  burst_ratio?: number | null;
  buffered_sse?: boolean | null;
  staggered_c4_max_gap_ms?: number | null;
  staggered_c4_wall_s_median?: number | null;
  staggered_c4_p99_itl_ms?: number | null;
  replay_prompt_tokens?: number | null;
  prefix_replay_min_ok?: boolean | null;
  replay_cached_tokens_reused?: number | null;
  replay_reuse_ratio?: number | null;
  replay_parity_match?: boolean | null;
  batch_parity_top1_match_rate?: number | null;
  batch_parity_mean_kl?: number | null;
  batch_parity_prompt_count?: number | null;
  batch_parity_passed?: boolean | null;
  probed_context_window?: number | null;
  probed_ctx_source?: ProbedCtxSource | null;
  native_context_window?: number | null;
  over_limit_rejected?: boolean | null;
  requests_err?: number | null;
  truncated_streams?: number | null;
  malformed_sse_lines?: number | null;
  ttfat_ms?: number | null;
  single_mode_model?: boolean | null;
};

export const MODEL_SOURCES = {
  repository: "Repository name",
  local_metadata: "Local model metadata",
  local_snapshot: "Server snapshot",
  hf_base_model: "Hugging Face model card",
  revision_record: "Revision record",
  user_confirmed: "Submitter confirmation",
  conflict: "Conflicting sources",
  hub_verified: "Hugging Face revision check",
} as const;
export type ModelLineage = {
  status: "verified" | "detected" | "unknown";
  release: string | null;
  base_model: string | null;
  evidence: (keyof typeof MODEL_SOURCES)[];
};

export type ThermalSeries = {
  workload: "draftable" | "adversarial";
  concurrency: number;
  repeats: number;
  drift_pct?: number | null;
  spread_pct?: number | null;
  temp_c_by_repeat?: number[];
  temp_c_max?: number | null;
  power_w_mean_max?: number | null;
  power_w_peak?: number | null;
  sm_clock_min_mhz?: number | null;
  gpu_samples_by_repeat?: number[];
  clock_events?: string[];
  thermal_slowdown?: boolean;
  throttle_malformed?: boolean;
};

export type ThermalSummary = {
  has_gpu_telemetry: boolean;
  scope: "sampled_gpu";
  before_temp_c?: number | null;
  after_temp_c?: number | null;
  peak_temp_c?: number | null;
  before_power_w?: number | null;
  after_power_w?: number | null;
  sustained_power_w?: number | null;
  peak_power_w?: number | null;
  min_sm_clock_mhz?: number | null;
  c1_draft_drift_pct?: number | null;
  worst_spread_pct?: number | null;
  thermal_slowdown?: boolean;
  clock_events?: string[];
  throttle_malformed?: boolean;
  series?: ThermalSeries[];
};

export type HardwareClass =
  | "spark-1x" | "spark-2x" | "spark-3x" | "spark-4x"
  | "rtx-3090" | "rtx-3090-2x" | "rtx-3090-4x"
  | "rtx-4070-ti" | "rtx-4080" | "rtx-4090" | "rtx-4090-2x" | "rtx-4090-4x"
  | "rtx-5070-ti" | "rtx-5080" | "rtx-5090" | "rtx-5090-2x" | "rtx-5090-4x"
  | "rtx-pro-blackwell" | "rtx-pro-blackwell-2x"
  | "rtx-a6000" | "rtx-6000-ada" | "l40s" | "h100"
  | "mac-m1-ultra" | "mac-m2-ultra"
  | "mac-m3-max" | "mac-m3-ultra"
  | "mac-m4-pro" | "mac-m4-max" | "mac-m4-ultra"
  | "amd-strix-halo" | "amd-7900-xtx" | "amd-7900-xtx-2x" | "amd-mi300x"
  | "custom";

export type MetricKey = "c1_draftable_toks" | "c1_adversarial_toks" | "c4_agg_toks" | "c8_agg_toks" | "ttft_ms_p50";

export type Verification = {
  verifier: string;
  at: string;
  result: "pass" | "fail";
  note?: string;
  signer_key_id?: string;
};

export type Mode = "no_think" | "think";
export type TaskEvidence = { points: number[]; centiseconds: number[]; warnings: number[] };
export type LoadKey = `${"draftable" | "adversarial"}_${1 | 4 | 8}`;
export type LoadGrid = Record<LoadKey, { speed: number[]; wait: number[] }>;
export type Evidence = Partial<Record<Mode, TaskEvidence>> & { version: 1; grid?: LoadGrid; prompt_tokens?: number };

export type Run = {
  evidence?: Evidence;
  run_id: string;
  /** Derived by the site after validation. Only earlier revisions have a pointer. */
  latest_run_id?: string;
  submitter: string;
  submitted_at: string;
  spec_version: string;
  harness_version: string;
  cli_version?: string;
  bundle_format?: BundleFormat;
  signer_key_id?: string;
  cert_level: Level;
  example?: boolean;
  /** Set by a maintainer with the manage-listings workflow. Hidden rows are not shown anywhere on the site. */
  hidden?: boolean;
  harnesses?: Record<string, { head: string; tree_sha256?: string }>;
  model_repo: string;
  model_revision: string;
  model_lineage?: ModelLineage;
  quant: string;
  fidelity_tier?: FidelityTier | null;
  inferred_fidelity?: FidelityTier;
  inferred_division?: Division;
  division_reason?: string;
  division?: Division;
  division_evidence?: string[];
  disclosure?: RunDisclosure | null;
  bundle2_telemetry?: Bundle2Telemetry | null;
  vision_status?: VisionStatus | null;
  probed_context_window?: number | null;
  native_context_window?: number | null;
  setup_completeness?: SetupCompleteness | null;
  model_total_params_b?: number | null;
  model_active_params_b?: number | null;
  single_mode_model?: boolean | null;
  context_window?: number | null;
  draft_model_repo?: string | null;
  draft_model_revision?: string | null;
  recipe_url?: string | null;
  hardware: {
    hardware_class: HardwareClass;
    parallelism?: string;
    interconnect?: string;
    cable?: string;
    cooling?: string;
    kernel?: string;
    driver_cuda?: string | null;
    clock_cap_mhz?: number | null;
    power_limit_w?: number | null;
    ambient_c?: number | null;
    wall_watts?: number | null;
    wall_watts_idle?: number | null;
    start_state?: StartState | null;
    gpus?: string[];
  };
  software: {
    engine: string;
    engine_version?: string;
    stack_hash?: string;
    launch_args?: string[];
    spec_decoding?: string;
  };
  metrics: Partial<Record<MetricKey, number | null>> & {
    quality_score?: number | null;
    tool_eval_hard_score?: {
      think?: number | null;
      no_think?: number | null;
    } | null;
    fidelity_nll?: number | null;
    prefill_32k_toks?: number | null;
    cold_32k_ttft_ms?: number | null;
    replay_32k_ttft_ms?: number | null;
    replay_32k_speedup_x?: number | null;
    ttft_p95_ms?: number | null;
    itl_chunk_p99_c1_ms?: number | null;
    itl_chunk_p95_c8_ms?: number | null;
    staggered_c4_max_gap_ms?: number | null;
    replay_reuse_ratio?: number | null;
    replay_parity_match?: boolean | null;
    ttfat_ms?: number | null;
    repeats?: number;
    error_count?: number;
    requests_err?: number;
    truncated_streams?: number;
    malformed_sse_lines?: number;
    ungraded_tool_eval_think?: number;
    ungraded_tool_eval_no_think?: number;
  };
  repeat_values?: Partial<Record<MetricKey, number[]>>;
  thermal?: ThermalSummary | null;
  raw_sha256?: Record<string, string>;
  verifications?: Verification[];
  notes?: string;
  bundle_path?: string;
  bundle_sha256?: string;
  pr?: number;
  accepted_at?: string;
};

export type Submission = {
  num: number;
  title: string;
  author: string;
  createdAt?: string;
  status: "open" | "closed" | "merged" | "draft";
  url: string;
};
