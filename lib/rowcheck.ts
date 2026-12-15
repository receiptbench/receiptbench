/**
 * Strict checks for rows from the public results dataset. Anyone can open a pull request there, so
 * every field is treated as untrusted. A row that fails is skipped instead of crashing a page.
 */
import { MODEL_SOURCES, type ModelLineage } from "./types.ts";

const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TEST_ID = /^test-[A-Za-z0-9][A-Za-z0-9._-]{0,94}$/;
const EXAMPLE_ID = /^example-[a-z0-9-]{1,40}$/;
export const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9._-]{1,96}$/;
export const RECIPE_URL_RE = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]{0,120}(?:\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?$/;
const SHA64_RE = /^[0-9a-f]{64}$/;
// The CLI allows 64 archive members and may publish both original and canonical CSV hashes.
const MAX_RAW_HASHES = 128;
export const SHA40_RE = /^[0-9a-f]{40}$/;
export const QUANT_RE = /^[A-Za-z0-9._+-]{1,32}$/;
export const ENGINES = ["vllm", "sglang", "llamacpp", "exllama", "tensorfold", "ollama", "mlx", "other"];
export const FIDELITY_TIERS = ["lossless", "calibrated", "lossy"];
export const START_STATES = ["cold", "warm"];
const EVENT_RE = /^[a-z0-9_]{1,48}$/;
export const HW_CLASSES = [
  "spark-1x", "spark-2x", "spark-3x", "spark-4x",
  "rtx-3090", "rtx-3090-2x", "rtx-3090-4x",
  "rtx-4070-ti", "rtx-4080", "rtx-4090", "rtx-4090-2x", "rtx-4090-4x",
  "rtx-5070-ti", "rtx-5080", "rtx-5090", "rtx-5090-2x", "rtx-5090-4x",
  "rtx-pro-blackwell", "rtx-pro-blackwell-2x",
  "rtx-a6000", "rtx-6000-ada", "l40s", "h100",
  "mac-m1-ultra", "mac-m2-ultra",
  "mac-m3-max", "mac-m3-ultra",
  "mac-m4-pro", "mac-m4-max", "mac-m4-ultra",
  "amd-strix-halo", "amd-7900-xtx", "amd-7900-xtx-2x", "amd-mi300x",
  "custom",
];
const LEVELS_OK = ["submitted", "valid", "verified", "reference"];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const SUBMITTER = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9])?$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown) => v === undefined || v === null || (typeof v === "number" && Number.isFinite(v));
const isAscii = (v: unknown, max: number) =>
  v === undefined || v === null || (typeof v === "string" && v.length <= max && /^[\x20-\x7e]*$/.test(v));
const isStrList = (v: unknown, maxItems: number, maxLen: number) =>
  v === undefined || v === null || (Array.isArray(v) && v.length <= maxItems && v.every((x) => isAscii(x, maxLen) && typeof x === "string"));

export function validRunId(id: unknown, example = false): boolean {
  if (typeof id !== "string") return false;
  return UUID4.test(id) || TEST_ID.test(id) || (example && EXAMPLE_ID.test(id));
}

// The only source we can verify on-site independently of a Hub check.
export function revisionRecord(repo: string, revision: string) {
  if (repo !== "Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw" ||
      revision !== "c5534b90602b4090980a1c3ded1eb3b4d99a38d5") return null;
  return {
    release: "pre-1017",
    source: "https://github.com/random-llama/dgx-spark-dsv41-1000gbs-recipe/blob/5cce55e0343b7c7ca2e0a6be74894d69cfee4284/README.md#L75-L88",
  };
}

// Match the CLI's narrower allowlist for IDs discovered in third-party model metadata.
function publicModelId(value: unknown): value is string {
  if (typeof value !== "string" || !REPO_RE.test(value) || !/\/[A-Za-z0-9]/.test(value) ||
      /[.-](?:\/|$)|\.\.|--|\.git$|^localhost\//i.test(value)) return false;
  return !/(?:^|[./_-])(?:hf_|github_pat_|gh[pousr]_|sk-)[A-Za-z0-9_-]{12,}/i.test(value) &&
    !/(?:^|\/)(?:hf_|sk[-_]|gh[pos]_|github_pat_|xox[abprs]-|AKIA|AIza|glpat-)[A-Za-z0-9_-]{8,}(?:\/|$)/.test(value) &&
    !/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/.test(value) &&
    !/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i.test(value) &&
    !/\b(?:[A-Za-z0-9-]+\.)+(?:ts\.net|ngrok\.io|ngrok-free\.app|ngrok-free\.dev|ngrok\.app|ngrok\.dev|ngrok\.pizza|trycloudflare\.com|loca\.lt|localtunnel\.me|localhost|local|lan|internal|intranet|home|corp|arpa)(?:\.[A-Za-z0-9-]+)*\b\.?/i.test(value);
}

// Date formats in cli/receiptbench/lineage.py. Only recognize dates at a known model boundary.
export function repositoryDate(repo: string): string | null {
  const name = repo.split("/").pop() ?? "";
  const month = /^(?:Qwen\d|Mistral[-_]).*[-_](?:Instruct|Thinking)[-_](2\d(?:0[1-9]|1[0-2]))(?=[-_]|$)/i.exec(name);
  const tag = month ?? /^(?:DeepSeek[-_][VR]|GLM[-_])\d+(?:\.\d+)*(?:[-_](?:Flash|Pro|\d+B))?[-_](\d{2})(\d{2})(?=[-_]|$)/i.exec(name);
  if (!tag || /^[-_](?:ctx|context|tokens?)(?:[-_]|$)/i.test(name.slice(tag[0].length))) return null;
  if (month) return month[1];
  const days = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const day = Number(tag[2]);
  return day > 0 && day <= days[Number(tag[1])] ? tag[1] + tag[2] : null;
}

function validLineage(value: unknown, repo: string, revision: string): value is ModelLineage {
  if (!isObj(value) || Object.keys(value).length !== 4) return false;
  const { status, release, base_model, evidence } = value;
  if (status !== "verified" && status !== "detected" && status !== "unknown") return false;
  if (release !== null && (typeof release !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(release))) return false;
  if (base_model !== null && (!publicModelId(base_model) || base_model.toLowerCase() === repo.toLowerCase())) return false;
  if (!Array.isArray(evidence) || evidence.length > Object.keys(MODEL_SOURCES).length ||
      !evidence.every(token => typeof token === "string" && Object.hasOwn(MODEL_SOURCES, token)) ||
      new Set(evidence).size !== evidence.length) return false;
  const record = revisionRecord(repo, revision);
  if (evidence.includes("revision_record")) {
    return status === "verified" && evidence.length === 1 && record?.release === release && base_model === null;
  }
  if ((status === "verified") !== evidence.includes("hub_verified")) return false;
  if (status === "unknown") return release === null && base_model === null;
  if (record || evidence.includes("conflict") || !evidence.length || (!release && !base_model)) return false;
  const hasBase = evidence.includes("local_metadata") || evidence.includes("hf_base_model");
  if (hasBase !== (base_model !== null)) return false;
  const inherited = base_model ? repositoryDate(base_model) : null;
  const date = repositoryDate(repo);
  if (status === "detected") {
    // An explicit choice resolves ambiguity. A served alias alone is never a release source.
    if (evidence.includes("user_confirmed")) return hasBase && release === inherited;
    if (inherited && release !== inherited) return false;
    return evidence.includes("repository") ? !date || release === date : hasBase;
  }
  // Match the publication bot's corroboration requirements at the exact declared revision.
  return revision !== "0".repeat(40) && publicModelId(repo) && base_model !== null &&
    evidence.includes("hf_base_model") && !evidence.includes("user_confirmed") &&
    (evidence.includes("local_metadata") || evidence.includes("local_snapshot")) &&
    release === inherited && (!date || date === release);
}

/** Returns true only for rows whose fields have the types and formats the pages rely on. */
export function checkRow(x: unknown): boolean {
  if (!isObj(x)) return false;
  const example = x.example === true;
  if (!validRunId(x.run_id, example)) return false;
  if (x.pr !== undefined && (typeof x.pr !== "number" || !Number.isSafeInteger(x.pr) || x.pr < 1)) return false;
  if (x.bundle_sha256 !== undefined && (typeof x.bundle_sha256 !== "string" || !SHA64_RE.test(x.bundle_sha256))) return false;
  if (x.bundle_path != null && x.bundle_path !== "submissions/" + x.run_id + ".rbz") return false;
  if (!isAscii(x.accepted_at, 50) || !isAscii(x.spec_version, 40) || !isAscii(x.harness_version, 40)) return false;
  if (x.harnesses != null && (!isObj(x.harnesses) || !Object.values(x.harnesses).every(h => isObj(h) && typeof h.head === "string" && SHA40_RE.test(h.head)))) return false;
  if (typeof x.submitter !== "string" || !SUBMITTER.test(x.submitter)) return false;
  if (typeof x.submitted_at !== "string" || !ISO.test(x.submitted_at) || Number.isNaN(Date.parse(x.submitted_at))) return false;
  if (typeof x.model_repo !== "string" || !REPO_RE.test(x.model_repo)) return false;
  if (typeof x.model_revision !== "string" || !SHA40_RE.test(x.model_revision)) return false;
  if (x.model_lineage !== undefined && !validLineage(x.model_lineage, x.model_repo, x.model_revision)) return false;
  if (x.draft_model_repo != null && (typeof x.draft_model_repo !== "string" || !REPO_RE.test(x.draft_model_repo))) return false;
  if (x.draft_model_revision != null && (typeof x.draft_model_revision !== "string" || !SHA40_RE.test(x.draft_model_revision))) return false;
  if (!isAscii(x.signer_key_id, 32)) return false;
  if (typeof x.quant !== "string" || !QUANT_RE.test(x.quant)) return false;
  if (x.fidelity_tier !== undefined && x.fidelity_tier !== null) {
    if (typeof x.fidelity_tier !== "string" || !FIDELITY_TIERS.includes(x.fidelity_tier)) return false;
  }
  if (typeof x.cert_level !== "string" || !LEVELS_OK.includes(x.cert_level)) return false;
  if (x.hidden !== undefined && typeof x.hidden !== "boolean") return false;
  if (!isAscii(x.cli_version, 40)) return false;
  if (x.recipe_url !== undefined && x.recipe_url !== null) {
    if (typeof x.recipe_url !== "string" || x.recipe_url.length > 300 || !RECIPE_URL_RE.test(x.recipe_url)) return false;
  }
  if (!isNum(x.context_window)) return false;
  const hw = x.hardware;
  if (!isObj(hw) || typeof hw.hardware_class !== "string" || !HW_CLASSES.includes(hw.hardware_class)) return false;
  for (const k of ["parallelism", "interconnect", "cable", "cooling", "kernel"]) if (!isAscii(hw[k], 200)) return false;
  if (!isAscii(hw.driver_cuda, 200)) return false;
  if (!isNum(hw.clock_cap_mhz) || !isNum(hw.power_limit_w)) return false;
  if (!isNum(hw.ambient_c) || !isNum(hw.wall_watts) || !isNum(hw.wall_watts_idle)) return false;
  if (hw.start_state !== undefined && hw.start_state !== null) {
    if (typeof hw.start_state !== "string" || !START_STATES.includes(hw.start_state)) return false;
  }
  if (!isStrList(hw.gpus, 16, 200)) return false;
  const sw = x.software;
  if (!isObj(sw) || typeof sw.engine !== "string" || !ENGINES.includes(sw.engine)) return false;
  if (!isAscii(sw.engine_version, 100) || !isAscii(sw.spec_decoding, 20)) return false;
  if (!isAscii(sw.stack_hash, 200)) return false;
  if (!isStrList(sw.launch_args, 64, 300)) return false;
  const m = x.metrics;
  if (!isObj(m)) return false;
  for (const k of [
    "c1_draftable_toks",
    "c1_adversarial_toks",
    "c4_agg_toks",
    "c8_agg_toks",
    "ttft_ms_p50",
    "quality_score",
    "fidelity_nll",
    "prefill_32k_toks",
    "cold_32k_ttft_ms",
    "replay_32k_ttft_ms",
    "replay_32k_speedup_x",
    "repeats",
    "error_count",
  ]) {
    const upper = ({quality_score:100,fidelity_nll:50,replay_32k_speedup_x:1e6,repeats:1000,error_count:1e6} as Record<string,number>)[k] ?? 1e7;
    const v=m[k];
    if (!isNum(v) || (typeof v === "number" && (v<0 || v>upper))) return false;
  }
  if (m.tool_eval_hard_score !== undefined && m.tool_eval_hard_score !== null) {
    if (!isObj(m.tool_eval_hard_score)) return false;
    for (const v of [m.tool_eval_hard_score.think,m.tool_eval_hard_score.no_think]) {
      if (!isNum(v) || (typeof v==="number" && (v<0 || v>100))) return false;
    }
  }
  if (x.raw_sha256 !== undefined && x.raw_sha256 !== null) {
    if (!isObj(x.raw_sha256)) return false;
    const entries = Object.entries(x.raw_sha256);
    if (entries.length > MAX_RAW_HASHES) return false;
    for (const [k, v] of entries) {
      if (!isAscii(k, 200) || typeof v !== "string" || !SHA64_RE.test(v)) return false;
    }
  }
  if (x.repeat_values !== undefined && x.repeat_values !== null) {
    if (!isObj(x.repeat_values)) return false;
    for (const v of Object.values(x.repeat_values)) {
      if (!Array.isArray(v) || v.length > 50 || !v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e7)) return false;
    }
  }
  if (x.thermal !== undefined && x.thermal !== null) {
    const t = x.thermal;
    if (!isObj(t)) return false;
    if (typeof t.has_gpu_telemetry !== "boolean") return false;
    if (t.scope !== "sampled_gpu") return false;
    if (t.thermal_slowdown !== undefined && typeof t.thermal_slowdown !== "boolean") return false;
    if (t.throttle_malformed !== undefined && typeof t.throttle_malformed !== "boolean") return false;
    for (const k of [
      "before_temp_c",
      "after_temp_c",
      "peak_temp_c",
      "before_power_w",
      "after_power_w",
      "sustained_power_w",
      "peak_power_w",
      "min_sm_clock_mhz",
      "c1_draft_drift_pct",
      "worst_spread_pct",
    ]) {
      if (!isNum(t[k])) return false;
    }
    if (t.clock_events !== undefined && t.clock_events !== null) {
      if (!Array.isArray(t.clock_events) || t.clock_events.length > 16 || !t.clock_events.every((e) => typeof e === "string" && EVENT_RE.test(e))) return false;
    }
    if (t.series !== undefined && t.series !== null) {
      if (!Array.isArray(t.series) || t.series.length > 12) return false;
      for (const s of t.series) {
        if (!isObj(s)) return false;
        if (s.workload !== "draftable" && s.workload !== "adversarial") return false;
        if (typeof s.concurrency !== "number" || !Number.isInteger(s.concurrency) || s.concurrency < 1 || s.concurrency > 256) return false;
        if (typeof s.repeats !== "number" || !Number.isInteger(s.repeats) || s.repeats < 0 || s.repeats > 50) return false;
        for (const sk of ["drift_pct", "spread_pct", "temp_c_max", "power_w_mean_max", "power_w_peak", "sm_clock_min_mhz"]) {
          if (!isNum(s[sk])) return false;
        }
        for (const ak of ["temp_c_by_repeat", "gpu_samples_by_repeat"]) {
          if (s[ak] !== undefined && s[ak] !== null) {
            if (!Array.isArray(s[ak]) || s[ak].length > 50 || !s[ak].every((n) => typeof n === "number" && Number.isFinite(n))) return false;
          }
        }
        if (s.clock_events !== undefined && s.clock_events !== null) {
          if (!Array.isArray(s.clock_events) || s.clock_events.length > 16 || !s.clock_events.every((e) => typeof e === "string" && EVENT_RE.test(e))) return false;
        }
        if (s.thermal_slowdown !== undefined && typeof s.thermal_slowdown !== "boolean") return false;
        if (s.throttle_malformed !== undefined && typeof s.throttle_malformed !== "boolean") return false;
      }
    }
  }
  if (x.verifications !== undefined && x.verifications !== null) {
    if (!Array.isArray(x.verifications) || x.verifications.length > 50) return false;
    for (const v of x.verifications) {
      if (!isObj(v) || typeof v.verifier !== "string" || !SUBMITTER.test(v.verifier)) return false;
      if (typeof v.at !== "string" || !ISO.test(v.at)) return false;
      if (v.result !== "pass" && v.result !== "fail") return false;
      if (!isAscii(v.signer_key_id, 32)) return false;
      if (!isAscii(v.note, 300)) return false;
    }
  }
  return true;
}

/** POSIX single-quote a value for copy-paste shell commands: wrap in ' and escape ' as '\''. */
export function shellQuote(v: string): string {
  return "'" + v.replace(/'/g, "'\\''") + "'";
}

/** A single command value safe to copy into Bash or PowerShell, or null if not portable. */
export function portableCommandValue(value: string): string | null {
  if (!/^[A-Za-z0-9 .,_+:/@?&=#%()[\]'-]+$/.test(value) || /[\r\n]/.test(value)) return null;
  // Double quotes are safe for this allowlist and preserve a literal apostrophe in both shells.
  return value.includes("'") ? '"' + value + '"' : shellQuote(value);
}

/** An engine may live behind a path prefix. The CLI appends its own API paths. */
export function validEngineUrl(value: string): boolean {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#]/.test(value)) return false;
  const authority = value.split("/")[2];
  if (authority.includes("@") || authority.endsWith(":")) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && url.port !== "0";
  } catch {
    return false;
  }
}

/** True when every value is safe to put in a shell command (strict formats, A1). */
export function commandValuesOk(v: { modelRepo?: string; revision?: string; engine?: string; quant?: string; hardwareClass?: string }): boolean {
  if (v.modelRepo !== undefined && v.modelRepo !== "" && !REPO_RE.test(v.modelRepo)) return false;
  if (v.revision !== undefined && v.revision !== "" && !SHA40_RE.test(v.revision)) return false;
  if (v.engine !== undefined && v.engine !== "" && !ENGINES.includes(v.engine)) return false;
  if (v.quant !== undefined && v.quant !== "" && !QUANT_RE.test(v.quant)) return false;
  if (v.hardwareClass !== undefined && v.hardwareClass !== "" && !HW_CLASSES.includes(v.hardwareClass)) return false;
  return true;
}
