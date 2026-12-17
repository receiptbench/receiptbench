import { Icon, type IconName } from "@/components/Icon";
import { resolveDivision, type DivisionInfo } from "@/lib/divisions";
import { FIDELITY_META } from "@/lib/fidelity";
import { LEVELS } from "@/lib/levels";
import type { FidelityTier, Level, Run } from "@/lib/types";

const ICON: Record<Level, { name: IconName; filled?: boolean }> = {
  submitted: { name: "upload" },
  valid: { name: "check" },
  verified: { name: "check-check" },
  reference: { name: "star", filled: true },
};

export function Badge({ level }: { level: Level }) {
  const i = ICON[level];
  return (
    <span className={"badge badge-" + level} title={LEVELS[level].meaning}>
      <Icon name={i.name} size={14} filled={i.filled} />
      {LEVELS[level].label}
    </span>
  );
}

export function FidelityBadge({
  tier,
  inferred = false,
  deltaNll,
}: {
  tier: FidelityTier;
  inferred?: boolean;
  deltaNll?: { isRef: boolean; delta: number; nll: number } | null;
}) {
  const meta = FIDELITY_META[tier];
  const nllNote = deltaNll
    ? deltaNll.isRef
      ? ` · NLL ${deltaNll.nll.toFixed(4)} (family ref)`
      : ` · ΔNLL ${deltaNll.delta >= 0 ? "+" : ""}${deltaNll.delta.toFixed(4)} nats`
    : "";
  const title = `${meta.label}: ${meta.meaning}${inferred ? " (inferred from quant on legacy v0.1 receipt)" : ""}${nllNote}`;
  return (
    <span className={"fidelity-tag fidelity-" + tier} title={title}>
      <span aria-hidden="true">{meta.glyph}</span>
      <span>{meta.label}</span>
    </span>
  );
}

export function DivisionBadge({
  run,
  info,
  compact = false,
}: {
  run?: Run;
  info?: DivisionInfo;
  compact?: boolean;
}) {
  const resolved = info ?? (run ? resolveDivision(run) : null);
  if (!resolved) return null;
  const { division, meta, reason } = resolved;
  return (
    <span
      className={"division-tag division-" + division}
      title={`${meta.label}: ${reason}`}
    >
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

export function ExampleTag() {
  return <span className="example-tag">Example</span>;
}

function formatCtxLabel(tokens: number): string {
  if (tokens >= 1_048_576) {
    const m = tokens / 1_048_576;
    return (Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)) + "M";
  }
  return Math.round(tokens / 1024) + "K";
}

function formatSizeClass(paramsB: number): string {
  if (paramsB <= 40) return "<= 40B";
  if (paramsB <= 150) return "41B-150B";
  return "> 150B";
}

/** Orthogonal bundle/2 capability and diagnostic pills (zero bonus points). Returns null for bundle/1. */
export function Bundle2Badges({ run }: { run: Run }) {
  if (run.bundle_format !== "receiptbench-bundle/2") return null;
  const pills: { key: string; label: string; tone?: "good" | "warn"; title: string }[] = [];
  const vis = run.vision_status;
  if (vis === "verified") {
    pills.push({ key: "vision", label: "Vision: Verified", tone: "good", title: "Passed 3/3 deterministic CC0 vision checks (OCR, color, count)." });
  } else if (vis === "failed") {
    pills.push({ key: "vision", label: "Vision: Failed", tone: "warn", title: "Accepted image input but passed fewer than 3/3 vision checks." });
  } else if (vis === "unsupported") {
    pills.push({ key: "vision", label: "Text-only (dropped)", title: "Server rejected multimodal image_url input." });
  } else if (vis === "not_applicable") {
    pills.push({ key: "vision", label: "Vision: N/A", title: "Marked text-only or vision probe skipped." });
  }
  const tel = run.bundle2_telemetry;
  if (
    tel?.probed_ctx_source === "usage" &&
    typeof run.probed_context_window === "number" &&
    run.probed_context_window >= 1024
  ) {
    pills.push({
      key: "ctx",
      label: "Probed " + formatCtxLabel(run.probed_context_window),
      title: `Live accepted context boundary confirmed by usage.prompt_tokens: ${run.probed_context_window.toLocaleString("en-US")} tokens.`,
    });
  } else if (
    tel?.probed_ctx_source === "estimated" ||
    typeof run.native_context_window === "number" ||
    typeof run.context_window === "number"
  ) {
    pills.push({
      key: "ctx",
      label: "Declared only",
      title: tel?.probed_ctx_source === "estimated"
        ? "Server omitted usage.prompt_tokens on the context probe; treated as unconfirmed."
        : "Context window was declared without a usage-confirmed boundary probe.",
    });
  }
  const setup = run.setup_completeness;
  if (setup === "full" || setup === "partial" || setup === "private") {
    const label = setup === "full" ? "Setup: Full" : setup === "private" ? "Setup: Private" : "Setup: Partial";
    pills.push({ key: "setup", label, tone: setup === "full" ? "good" : undefined, title: "Structured bundle/2 setup disclosure completeness." });
  }
  if (typeof run.model_total_params_b === "number" && run.model_total_params_b > 0) {
    pills.push({
      key: "size",
      label: formatSizeClass(run.model_total_params_b),
      title: `Declared total parameters: ${run.model_total_params_b}B (filter metadata, never a handicap).`,
    });
  }
  if (tel?.buffered_sse === true) {
    pills.push({ key: "buffered", label: "Buffered-SSE", tone: "warn", title: "High burst ratio detected (itl_chunk_p50_ms / tbt_ms_mean >= 8.0)." });
  }
  if (tel?.replay_parity_match === false || (typeof tel?.replay_reuse_ratio === "number" && tel.replay_reuse_ratio < 0.8)) {
    pills.push({ key: "replay-mismatch", label: "Replay-Mismatch", tone: "warn", title: "Warm 32K replay had <80% cache reuse or failed greedy output parity." });
  }
  if (!pills.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" aria-label="Bundle/2 verification badges">
      {pills.map((p) => (
        <span
          key={p.key}
          className={
            "division-tag " +
            (p.tone === "good" ? "division-exact" : p.tone === "warn" ? "division-approximate" : "division-undisclosed")
          }
          title={p.title}
        >
          {p.label}
        </span>
      ))}
    </span>
  );
}
