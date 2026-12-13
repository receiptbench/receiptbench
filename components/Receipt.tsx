import { Icon } from "./Icon";
import { Tip } from "./Tip";
import { hardwareLabel, engineFullLabel } from "@/lib/hardware";
import { FIDELITY_META, resolveFidelity } from "@/lib/fidelity";
import { day, num, shortSha } from "@/lib/format";
import { isRanked } from "@/lib/levels";
import type { MetricKey, Run } from "@/lib/types";

function spread(run: Run, key: MetricKey) {
  const v = run.repeat_values?.[key];
  if (!v || v.length < 2) return null;
  return Math.min(...v).toFixed(1) + " to " + Math.max(...v).toFixed(1) + " tok/s, " + v.length + " repeats";
}

function spec(v: string | undefined) {
  if (!v) return null;
  if (v === "none" || v === "off") return "off";
  return "on (" + v + ")";
}

type Row = [string, string | null | undefined];

function Leader({ k, v }: { k: string; v: string }) {
  return (
    <div className="leader">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

/** The receipt block: every setting that changes the number, printed like a till receipt. */
export function Receipt({ run }: { run: Run }) {
  const hw = run.hardware;
  const sw = run.software;
  const m = run.metrics;
  const fid = resolveFidelity(run);
  const fidLabel = `${FIDELITY_META[fid.tier].label}${fid.inferred ? " (inferred)" : ""}`;
  const ranked = isRanked(run.cert_level);
  const prefill32k =
    typeof m.prefill_32k_toks === "number"
      ? `${num(m.prefill_32k_toks, 0)} tok/s${typeof m.cold_32k_ttft_ms === "number" ? ` (${num(m.cold_32k_ttft_ms, 0)} ms)` : ""}`
      : null;
  const replay32k =
    typeof m.replay_32k_ttft_ms === "number"
      ? `${num(m.replay_32k_ttft_ms, 0)} ms${typeof m.replay_32k_speedup_x === "number" ? ` (${num(m.replay_32k_speedup_x, 1)}x)` : ""}`
      : null;
  const h = run.harnesses ?? {};
  const harness = ["sparklab", "tool-eval-bench"]
    .map((n) => (h[n]?.head ? n + " " + shortSha(h[n].head, 7) : null))
    .filter(Boolean)
    .join(", ");
  const samplerSuffix = ranked ? "" : " (unverified)";
  const groups: Row[][] = [
    [
      ["C1 draftable", typeof m.c1_draftable_toks === "number" ? `${num(m.c1_draftable_toks, 1)} tok/s` : null],
      ["C1 adversarial", typeof m.c1_adversarial_toks === "number" ? `${num(m.c1_adversarial_toks, 1)} tok/s` : null],
      ["C4 aggregate", typeof m.c4_agg_toks === "number" ? `${num(m.c4_agg_toks, 1)} tok/s` : null],
      ["C8 aggregate", typeof m.c8_agg_toks === "number" ? `${num(m.c8_agg_toks, 1)} tok/s` : null],
      ["Long prompt prefill", prefill32k],
      ["Long prompt replay wait", replay32k],
      ["TTFT p50", typeof m.ttft_ms_p50 === "number" ? `${num(m.ttft_ms_p50, 0)} ms` : null],
    ],
    [
      ["Rig", hardwareLabel(hw.hardware_class, hw.gpus)],
      ["Engine", engineFullLabel(sw.engine, sw.engine_version)],
      ["Quant", run.quant],
      ["Fidelity tier", fidLabel],
    ],
    [
      ["Decode sampler", `temp=1.0 · top_p=0.95 · max=512${samplerSuffix}`],
      ["Tool-Eval sampler", `temp=0 · seed=42 · max_turns=8${samplerSuffix}`],
      ["Context size", run.context_window ? run.context_window.toLocaleString("en-US") + " tokens" : null],
      ["Speculative decoding", spec(sw.spec_decoding)],
      ["Power limit", hw.power_limit_w ? hw.power_limit_w + " W" : null],
    ],
    [
      ["Harness commits", harness || null],
      ["C1 spread", spread(run, "c1_draftable_toks")],
    ],
  ];
  const missing = groups.flat().filter(([, v]) => !v).map(([k]) => k);
  const recorded = groups.map((g) => g.filter(([, v]) => !!v) as [string, string][]).filter((g) => g.length);
  const sig = run.signer_key_id;
  const bundle = run.bundle_sha256;
  return (
    <section aria-labelledby="receipt" className="min-w-0">
      <h2 id="receipt" className="mb-3 flex items-center gap-2 text-xl font-semibold">
        <Icon name="receipt" size={20} className="text-muted" />
        Receipt
        <Tip label="Receipt" text="Every setting that changes the number. A field the bundle did not record is listed as not recorded." />
      </h2>
      <div className="paper">
        <p className="paper-head">RECEIPT #{run.run_id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase()} · {day(run.submitted_at).toUpperCase()}</p>
        {recorded.map((g, i) => (
          <div key={i}>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              {g.map(([k, v]) => <Leader key={k} k={k} v={v} />)}
            </dl>
          </div>
        ))}
        {missing.length ? (
          <>
            <hr className="paper-rule" />
            <details className="disclosure">
              <summary className="text-sm"><Icon name="circle-dashed" />{missing.length} {missing.length === 1 ? "field" : "fields"} not recorded</summary>
              <ul className="mt-1 text-sm text-muted">
                {missing.map((k) => <li key={k}>{k}</li>)}
              </ul>
            </details>
          </>
        ) : null}
        {sig || bundle ? (
          <>
            <hr className="paper-rule" />
            <dl className="space-y-1 text-xs">
              {bundle ? <Leader k="Bundle sha256" v={shortSha(bundle, 12)} /> : null}
              {sig ? <Leader k="Signed by key" v={shortSha(sig, 12)} /> : null}
            </dl>
            {sig ? <p className="mt-2 text-center text-xs"><Icon name="file-signature" size={12} className="mr-1 inline" />signed</p> : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
