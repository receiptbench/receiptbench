
import { CopyButton } from "./CopyButton";
import { UVX } from "@/lib/site";
import { hardwareLabel, engineLabel } from "@/lib/hardware";
import { shortSha } from "@/lib/format";
import type { MetricKey, Run } from "@/lib/types";

function Cell({ label, value }: { label: string; value: string | null | undefined }) {
  const missing = value === null || value === undefined || value === "";
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={missing ? "text-muted" : "font-medium break-words"}>{missing ? "not recorded" : value}</dd>
    </div>
  );
}

function spread(run: Run, key: MetricKey) {
  const v = run.repeat_values?.[key];
  if (!v || v.length < 2) return null;
  return Math.min(...v).toFixed(1) + " to " + Math.max(...v).toFixed(1) + " tok/s over " + v.length + " repeats";
}

function spec(v: string | undefined) {
  if (!v) return null;
  if (v === "none" || v === "off") return "off";
  return "on (" + v + ")";
}

export function Receipt({ run }: { run: Run }) {
  const hw = run.hardware;
  const sw = run.software;
  const h = run.harnesses ?? {};
  const harness = ["sparklab", "tool-eval-bench"]
    .map((n) => (h[n]?.head ? n + " " + shortSha(h[n].head, 7) : null))
    .filter(Boolean)
    .join(", ");
  const q = (v: string) => (/\s/.test(v) ? '"' + v + '"' : v);
  const cmd = [
    UVX + " receiptbench run",
    "  --base-url <engine-url>",
    "  --model-repo " + (run.example ? "<model-repo>" : q(run.model_repo)),
    "  --revision " + (run.example ? "<40-char-revision>" : run.model_revision),
    "  --engine " + sw.engine,
    "  --quant " + q(run.quant),
    "  --hardware-class " + hw.hardware_class,
  ].join(" \\\n");
  return (
    <section aria-labelledby="receipt" className="card">
      <h2 id="receipt" className="text-lg font-semibold">Receipt</h2>
      <p className="mt-1 text-sm text-muted">Every setting that changes the number. Blank means the bundle did not record it.</p>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
        <Cell label="Quant" value={run.quant} />
        <Cell label="Engine" value={[engineLabel(sw.engine), sw.engine_version].filter(Boolean).join(" ")} />
        <Cell label="Context size" value={run.context_window ? run.context_window.toLocaleString("en-US") + " tokens" : null} />
        <Cell label="KV cache precision" value={null} />
        <Cell label="Speculative decoding" value={spec(sw.spec_decoding)} />
        <Cell label="Power limit" value={hw.power_limit_w ? hw.power_limit_w + " W" : null} />
        <Cell label="Harness commits" value={harness || null} />
        <Cell label="C1 spread" value={spread(run, "c1_draftable_toks")} />
        <Cell label="Rig" value={hardwareLabel(hw.hardware_class)} />
      </dl>
      <div className="mt-4">
        <CopyButton text={cmd} label="Copy reproduce command" />
      </div>
    </section>
  );
}
