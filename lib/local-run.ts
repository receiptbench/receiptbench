import { engineId, ref, rig } from "./board.ts";
import { resolveFidelity } from "./fidelity.ts";
import { engineFullLabel, hardwareLabel } from "./hardware.ts";
import { buildRunCommand, runFieldStatus, type RunFields } from "./run-command.ts";
import { CHECK_VERSIONS, MODEL_SOURCE_PROMPT, SITE } from "./site.ts";
import type { Run } from "./types";

export function localFields(r: Run): RunFields {
  return {
    modelRepo: r.example ? "" : r.model_repo,
    servedModel: "",
    revision: r.example ? "" : r.model_revision,
    engine: engineId(r),
    quant: r.quant,
    baseUrl: "",
    cooling: "",
  };
}

// A shareable description of the public receipt, independent of edits on this device.
export function setupText(r: Run): string {
  const { hardware: hw, software: sw } = r;
  const fidelity = resolveFidelity(r);
  return [
    (r.example ? "Example · " : "") + "ReceiptBench " + ref(r),
    "Model · " + r.model_repo,
    "Revision · " + r.model_revision,
    "Engine · " + engineFullLabel(sw.engine, sw.engine_version),
    "Quantization · " + r.quant,
    "Fidelity · " + fidelity.tier + (fidelity.inferred ? " (inferred)" : ""),
    "Hardware · " + rig(r),
    hw.parallelism && "Parallelism · " + hw.parallelism,
    hw.interconnect && "Interconnect · " + hw.interconnect,
    hw.cable && "Cable · " + hw.cable,
    hw.driver_cuda && "Driver / CUDA · " + hw.driver_cuda,
    hw.kernel && "Kernel · " + hw.kernel,
    r.context_window && "Context · " + r.context_window + " tokens",
    sw.spec_decoding && "Speculative decoding · " + sw.spec_decoding,
    r.draft_model_repo && "Draft model · " + r.draft_model_repo +
      (r.draft_model_revision ? "@" + r.draft_model_revision : ""),
    r.cli_version && "Original CLI · " + r.cli_version,
    r.spec_version && "Benchmark spec · " + r.spec_version,
    r.harness_version && "Harness · " + r.harness_version,
    r.recipe_url ? "Contributor setup guide · " + r.recipe_url : "Partial setup · Server startup instructions were not supplied.",
    !r.example && SITE.url + "/run/" + encodeURIComponent(r.run_id),
  ].filter(Boolean).join("\n");
}

// Keep free-form contributor text, URLs and server launch arguments out of agent instructions.
export function localRun(r: Run, fields: RunFields, quick: boolean) {
  const values = { ...fields, cooling: "" };
  const { ok, missing } = runFieldStatus(values, false);
  const command = ok ? buildRunCommand(values, false, quick ? ["--quick"] : []) : null;
  const prompt = command && !missing.length ? [
    "Help me run a " + (quick ? "quick unranked test" : "full local benchmark") + " with ReceiptBench.",
    "Keep the result local. Do not submit, publish or upload anything. Never request, read or print credentials.",
    "Check the CLI and benchmark versions first.",
    CHECK_VERSIONS,
    "Confirm the endpoint, served model, revision, engine, quantization and hardware with me before starting.",
    "Check cache precision, draft model and template separately. For aliases or multiple models, verify the exact /v1/models ID and use --served-model.",
    "On multi-model servers confirm the revision and context length with me. Stop if metadata belongs to another model.",
    !r.example && "Original hardware class · " + hardwareLabel(r.hardware.hardware_class),
    !r.recipe_url && "The contributor did not provide server startup instructions.",
    "Use an already running compatible server. Stop if it is missing, ambiguous or mismatched. Do not start or reconfigure services.",
    !quick && "Use Python 3.11 or later. Ask me for actual cooling and any multi-box cable details. Let me answer interactive prompts.",
    quick ? "Report the model source label if available. Quick checks skip the Hugging Face weight lookup." : MODEL_SOURCE_PROMPT,
    "Review this command with me, then run it in an interactive terminal after I confirm.",
    command,
    "Report any setup differences, failed checks and local results. Do not claim an exact reproduction without checking the setup.",
  ].filter(Boolean).join("\n") : null;
  return { command, prompt, missing };
}
