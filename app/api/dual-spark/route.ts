import { FIDELITY_META, modelFamilyKey, resolveFidelity } from "../../../lib/fidelity.ts";
import { engineLabel } from "../../../lib/hardware.ts";
import { effectiveLevel, isRanked, LEVELS } from "../../../lib/levels.ts";
import { checkRow } from "../../../lib/rowcheck.ts";
import { datasetUrl, DEFAULT_DATASET } from "../../../lib/site.ts";
import type { Run } from "../../../lib/types";

// Only the bot-published production index. No preview dataset, submissions, or request parameters.
const index = datasetUrl(DEFAULT_DATASET) + "/resolve/main/runs.jsonl";
const family = "deepseek-v4.1-flash";

function comparison(run: Run) {
  const { metrics: m, software, accepted_at: accepted } = run;
  if (run.hidden || run.example || run.run_id.startsWith("test-") || !isRanked(run.cert_level)) return;
  if (run.hardware.hardware_class !== "spark-2x" || modelFamilyKey(run.model_repo) !== family) return;
  if (typeof m.c8_agg_toks !== "number" || m.c8_agg_toks <= 0) return;
  // The bot stamps acceptance independently of the timestamp supplied by the client.
  if (typeof accepted !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(accepted)
      || !Number.isFinite(Date.parse(accepted))) return;

  const { tier, inferred } = resolveFidelity(run);
  const repeats = run.repeat_values?.c8_agg_toks;
  // Older TensorFold receipts used "other". Don't pass through arbitrary engine version text.
  const legacy = software.engine_version?.trim().toLowerCase() === "tensorfold";
  const tool = m.tool_eval_hard_score;
  return {
    id: run.run_id,
    acceptedAt: new Date(accepted).toISOString(),
    submitter: run.submitter,
    engine: engineLabel(software.engine, legacy ? "tensorfold" : undefined),
    quant: run.quant,
    level: LEVELS[effectiveLevel(run)].label,
    fidelity: FIDELITY_META[tier].label + (inferred ? " (inferred)" : ""),
    draftable: m.c1_draftable_toks ?? null,
    adversarial: m.c1_adversarial_toks ?? null,
    c4: m.c4_agg_toks ?? null,
    c8: m.c8_agg_toks,
    range: repeats && repeats.length > 1
      ? { min: Math.min(...repeats), max: Math.max(...repeats), count: repeats.length }
      : null,
    ttft: m.ttft_ms_p50 ?? null,
    think: tool?.think ?? null,
    noThink: tool?.no_think ?? null,
  };
}

export async function GET() {
  try {
    const response = await fetch(index, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error();
    const seen = new Set<string>();
    const receipts = [];
    for (const line of (await response.text()).split("\n")) {
      if (!line.trim()) continue;
      let run: Run;
      try { run = JSON.parse(line); } catch { continue; }
      if (!checkRow(run) || seen.has(run.run_id)) continue;
      seen.add(run.run_id);
      const row = comparison(run);
      if (row) receipts.push(row);
    }
    if (!seen.size) throw new Error();
    receipts.sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt) || a.id.localeCompare(b.id));
    return Response.json({ checkedAt: new Date().toISOString(), receipts }, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
  } catch {
    return Response.json({ error: "Public receipts unavailable" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
