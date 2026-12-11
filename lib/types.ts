export type Level = "submitted" | "valid" | "verified" | "reference";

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

export type Run = {
  run_id: string;
  submitter: string;
  submitted_at: string;
  spec_version: string;
  harness_version: string;
  cli_version?: string;
  signer_key_id?: string;
  cert_level: Level;
  example?: boolean;
  /** Set by a maintainer with the manage-listings workflow. Hidden rows are not shown anywhere on the site. */
  hidden?: boolean;
  harnesses?: Record<string, { head: string; tree_sha256?: string }>;
  model_repo: string;
  model_revision: string;
  quant: string;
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
    repeats?: number;
    error_count?: number;
  };
  repeat_values?: Partial<Record<MetricKey, number[]>>;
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
