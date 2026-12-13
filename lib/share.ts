import { SITE } from "./site";
import { engineLabel, hardwareLabel } from "./hardware";
import { FIDELITY_META, resolveFidelity } from "./fidelity";
import { modelName, num, shortSha } from "./format";
import { LEVELS } from "./levels";
import { INDEX_MAX, INDEX_PENDING, provisionalIndex } from "./receipt-index";
import type { Run } from "./types";

export function runUrl(run: Run) {
  return SITE.url + "/run/" + encodeURIComponent(run.run_id);
}

function v(n: number | null | undefined, digits = 0, unit = "") {
  const s = num(n, digits);
  return s === null ? "n/a" : s + unit;
}

function indexLine(run: Run) {
  const score = provisionalIndex(run);
  return score
    ? `ReceiptIndex v0.4 provisional · ${score.total.toFixed(2)}/${INDEX_MAX} · ${INDEX_PENDING} long-prompt points pending`
    : "";
}

export function postText(run: Run) {
  const m = run.metrics;
  const line = [
    `${modelName(run)} (${engineLabel(run.software.engine, run.software.engine_version)} ${run.quant}) on ${hardwareLabel(run.hardware.hardware_class)}`,
    indexLine(run),
    `C1 ${v(m.c1_draftable_toks, 0, " tok/s")}`,
    `Estimated C4 ${v(m.c4_agg_toks, 0, " tok/s")}`,
    `TTFT ${v(m.ttft_ms_p50, 0, " ms")}`,
    `Tool-Eval ${v(m.quality_score, 1)}`,
    LEVELS[run.cert_level].label,
    "@"+run.submitter+" · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
    run.example ? "example data" : "",
  ].filter(Boolean).join(" · ");
  return line + "\n" + runUrl(run);
}

export function markdownReceipt(run: Run) {
  const m = run.metrics;
  const index = indexLine(run);
  const hw = hardwareLabel(run.hardware.hardware_class);
  const eng = `${engineLabel(run.software.engine, run.software.engine_version)} ${run.quant}`;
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
    ...(index ? [`[${index}](${SITE.url}/standard#ranking)`, ""] : []),
    "| Hardware | Engine / Quant | C1 tok/s | Est. C4 tok/s | TTFT ms | Tool-Eval | Cert |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    `| ${hw} | ${eng} | ${v(m.c1_draftable_toks, 1)} | ${v(m.c4_agg_toks, 1)} | ${v(m.ttft_ms_p50, 0)} | ${v(m.quality_score, 1)} | ${LEVELS[run.cert_level].label} |`,
    "",
    `Results by @${run.submitter} · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)`,
    `Model: \`${run.model_repo}@${shortSha(run.model_revision, 12)}\` · ${extraBits} · Receipt: ${runUrl(run)}`,
  ].join("\n");
}
