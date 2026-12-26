import { SITE } from "./site.ts";
import { engineFullLabel, hardwareLabel } from "./hardware.ts";
import { FIDELITY_META, resolveFidelity } from "./fidelity.ts";
import { modelName, num, shortSha } from "./format.ts";
import { LEVELS } from "./levels.ts";
import { CURRENT_INDEX, indexMax, indexMethod, indexPending, isV08Score, type IndexVersion, provisionalIndex } from "./receipt-index.ts";
import type { Run } from "./types";

export function runUrl(run: Run) {
  return SITE.url + "/run/" + encodeURIComponent(run.run_id);
}

export function markdownCell(text: string) {
  return text.replace(/[\r\n]+/g, " ").replace(/[\\|<>\[\]]/g, "\\$&");
}

function v(n: number | null | undefined, digits = 0, unit = "") {
  const s = num(n, digits);
  return s === null ? "n/a" : s + unit;
}

export function formatV08Pending(score: {
  pendingBundle2: number;
  pendingLongContext: number;
  pendingThink: number;
}) {
  return [
    score.pendingLongContext > 0 ? `${score.pendingLongContext} long-prompt 32K held out` : "",
    score.pendingBundle2 > 0 ? `${score.pendingBundle2} bundle/2 points pending` : "",
    score.pendingThink > 0 ? `${score.pendingThink} thinking-on unmeasured` : "",
  ].filter(Boolean);
}

function indexLine(run: Run, version: IndexVersion) {
  const score = provisionalIndex(run, version);
  if (!score) return "";
  if (isV08Score(score)) {
    const cap = score.capApplied ? " · capped at 75" : "";
    const pendingParts = formatV08Pending(score);
    const pendingText = pendingParts.length ? ` · ${pendingParts.join(", ")}` : "";
    const status = score.pending > 0
      ? `provisional · ${score.total.toFixed(2)}/100 (${score.raw.toFixed(2)}/${score.measuredMax} measured${pendingText})${cap}`
      : `${score.total.toFixed(2)}/100${cap}`;
    return `ReceiptIndex v0.8 ${status}`;
  }
  const pending = indexPending(version);
  const points = `${score.total.toFixed(2)}/${indexMax(version)}`;
  return pending
    ? `ReceiptIndex v${version} provisional · ${points} · ${pending} long-prompt points pending`
    : `ReceiptIndex v${version} · ${points}`;
}

export function postText(run: Run, version: IndexVersion = CURRENT_INDEX) {
  const m = run.metrics;
  const line = [
    `${modelName(run)} (${engineFullLabel(run.software.engine, run.software.engine_version)} ${run.quant}) on ${hardwareLabel(run.hardware.hardware_class, run.hardware.gpus)}`,
    indexLine(run, version),
    `C1 ${v(m.c1_draftable_toks, 0, " tok/s")}`,
    `Estimated C4 ${v(m.c4_agg_toks, 0, " tok/s")}`,
    `TTFT ${v(m.ttft_ms_p50, 0, " ms")}`,
    `Tool-Eval ${v(m.quality_score, 1)}`,
    LEVELS[run.cert_level].label,
    "@"+run.submitter+" · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
    run.example ? "example data" : "",
  ].filter(Boolean).join(" · ");
  return line + "\n" + runUrl(run) + "?indexVersion=" + version;
}

export function markdownReceipt(run: Run, version: IndexVersion = CURRENT_INDEX) {
  const m = run.metrics;
  const index = indexLine(run, version);
  const hw = markdownCell(hardwareLabel(run.hardware.hardware_class, run.hardware.gpus));
  const eng = markdownCell(`${engineFullLabel(run.software.engine, run.software.engine_version)} ${run.quant}`);
  const fid = resolveFidelity(run);
  const fidText = FIDELITY_META[fid.tier].label;
  const extraBits = [
    `Fidelity: ${fidText}`,
    typeof m.prefill_32k_toks === "number" ? `Long prompt Prefill: ${v(m.prefill_32k_toks, 0, " tok/s")}` : "",
    typeof m.replay_32k_ttft_ms === "number"
      ? `Long prompt Replay: ${v(m.replay_32k_ttft_ms, 0, " ms")}${typeof m.replay_32k_speedup_x === "number" ? ` (${v(m.replay_32k_speedup_x, 1, "x")})` : ""}`
      : "",
  ].filter(Boolean).join(" · ");
  return [
    `### ReceiptBench — ${modelName(run)} (${eng})`,
    "",
    ...(index ? [`[${index}](${SITE.url}${indexMethod(version)})`, ""] : []),
    "| Hardware | Engine / Quant | C1 tok/s | Est. C4 tok/s | TTFT ms | Tool-Eval | Cert |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    `| ${hw} | ${eng} | ${v(m.c1_draftable_toks, 1)} | ${v(m.c4_agg_toks, 1)} | ${v(m.ttft_ms_p50, 0)} | ${v(m.quality_score, 1)} | ${LEVELS[run.cert_level].label} |`,
    "",
    `Results by @${run.submitter} · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)`,
    `Model: \`${run.model_repo}@${shortSha(run.model_revision, 12)}\` · ${extraBits} · Receipt: ${runUrl(run)}?indexVersion=${version}`,
  ].join("\n");
}
