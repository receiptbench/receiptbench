import { SITE } from "./site";
import { engineLabel, hardwareLabel } from "./hardware";
import { modelName, num, shortSha } from "./format";
import { LEVELS } from "./levels";
import type { Run } from "./types";

export function runUrl(run: Run) {
  return SITE.url + "/run/" + encodeURIComponent(run.run_id);
}

function v(n: number | null | undefined, digits = 0, unit = "") {
  const s = num(n, digits);
  return s === null ? "n/a" : s + unit;
}

export function postText(run: Run) {
  const m = run.metrics;
  const line = [
    `${modelName(run)} (${engineLabel(run.software.engine, run.software.engine_version)} ${run.quant}) on ${hardwareLabel(run.hardware.hardware_class)}`,
    `C1 ${v(m.c1_draftable_toks, 0, " tok/s")}`,
    `C4 ${v(m.c4_agg_toks, 0, " tok/s")}`,
    `TTFT ${v(m.ttft_ms_p50, 0, " ms")}`,
    `Tool-Eval ${v(m.quality_score, 1)}`,
    LEVELS[run.cert_level].label,
    run.example ? "example data" : "",
  ].filter(Boolean).join(" · ");
  return line + "\n" + runUrl(run);
}

export function markdownReceipt(run: Run) {
  const m = run.metrics;
  const hw = hardwareLabel(run.hardware.hardware_class);
  const eng = `${engineLabel(run.software.engine, run.software.engine_version)} ${run.quant}`;
  return [
    `### ReceiptBench — ${modelName(run)} (${eng})`,
    "",
    "| Hardware | Engine / Quant | C1 tok/s | C4 tok/s | TTFT ms | Tool-Eval | Cert |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    `| ${hw} | ${eng} | ${v(m.c1_draftable_toks, 1)} | ${v(m.c4_agg_toks, 1)} | ${v(m.ttft_ms_p50, 0)} | ${v(m.quality_score, 1)} | ${LEVELS[run.cert_level].label} |`,
    "",
    `Model: \`${run.model_repo}@${shortSha(run.model_revision, 12)}\` · Receipt: ${runUrl(run)}`,
  ].join("\n");
}
