import { SITE } from "./site";
import { hardwareLabel } from "./hardware";
import { modelName, num } from "./format";
import { LEVELS } from "./levels";
import type { Run } from "./types";

export function runUrl(run: Run) {
  return SITE.url + "/run/" + encodeURIComponent(run.run_id);
}

function v(n: number | null | undefined, digits = 0, unit = "") {
  const s = num(n, digits);
  return s === null ? "not recorded" : s + unit;
}

export function postText(run: Run) {
  const m = run.metrics;
  const line = [
    modelName(run) + " on " + hardwareLabel(run.hardware.hardware_class),
    "C1 " + v(m.c1_draftable_toks, 0, " tok/s"),
    "C4 " + v(m.c4_agg_toks, 0, " tok/s"),
    "TTFT " + v(m.ttft_ms_p50, 0, " ms"),
    LEVELS[run.cert_level].label,
    run.example ? "example data" : "",
  ].filter(Boolean).join(", ");
  return line + "\n" + runUrl(run);
}
