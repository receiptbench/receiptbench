import { num } from "@/lib/format";
import { FIDELITY_META } from "@/lib/fidelity";
import { INDEX_ANCHORS, indexBreakdown, RANK_TILTS, type IndexBreakdown, type RankTilt } from "@/lib/ranking";
import type { Run } from "@/lib/types";

const PILLAR_COLORS = {
  quality: "bg-emerald-500",
  decode: "bg-sky-500",
  concurrency: "bg-amber-500",
  latency: "bg-violet-500",
} as const;

function fmtMax(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function IndexMiniBar({ b }: { b: IndexBreakdown }) {
  const title = `Qual+Fid ${b.quality.toFixed(1)}/${b.weights.quality} · Dec ${b.decode.toFixed(1)}/${b.weights.decode} · Conc ${b.concurrency.toFixed(1)}/${b.weights.concurrency} · Lat+32K ${b.latency.toFixed(1)}/${b.weights.latency}`;
  return (
    <span
      className="mt-1 flex h-1.5 w-16 overflow-hidden rounded-full bg-line"
      title={title}
      aria-hidden="true"
    >
      <span className={PILLAR_COLORS.quality} style={{ width: `${Math.max(0, b.quality)}%` }} />
      <span className={PILLAR_COLORS.decode} style={{ width: `${Math.max(0, b.decode)}%` }} />
      <span className={PILLAR_COLORS.concurrency} style={{ width: `${Math.max(0, b.concurrency)}%` }} />
      <span className={PILLAR_COLORS.latency} style={{ width: `${Math.max(0, b.latency)}%` }} />
    </span>
  );
}

export function IndexScoreCell({
  run,
  tilt,
  pool,
  children,
}: {
  run: Run;
  tilt: RankTilt;
  pool?: Run[];
  children: React.ReactNode;
}) {
  const b = indexBreakdown(run, tilt, pool);
  if (!b) return <>{children}</>;
  const tip = `ReceiptIndex v0.3 ${b.total.toFixed(1)}/100 (${b.weights.quality}/${b.weights.decode}/${b.weights.concurrency}/${b.weights.latency}): Qual ${b.toolEval.toFixed(1)}+Fid ${b.fidelity.toFixed(1)} · Dec ${b.decode.toFixed(1)} · Conc ${b.concurrency.toFixed(1)} · TTFT ${b.ttft.toFixed(1)}+32K ${b.context32k.toFixed(1)}+Stab ${b.stability.toFixed(1)}${b.gate < 1 ? ` · Quality gate x${b.gate.toFixed(2)}` : ""}`;
  return (
    <span className="inline-flex flex-col items-end" title={tip}>
      <span>{children}</span>
      <IndexMiniBar b={b} />
    </span>
  );
}

export function IndexBreakdownCard({
  run,
  tilt = "balanced",
  pool,
  compact = false,
}: {
  run: Run;
  tilt?: RankTilt;
  pool?: Run[];
  compact?: boolean;
}) {
  const b = indexBreakdown(run, tilt, pool);
  return b ? <IndexDetails run={run} b={b} compact={compact} /> : null;
}

export function IndexDetails({ run, b, compact = false }: { run: Run; b: IndexBreakdown; compact?: boolean }) {
  const tilt = b.tilt;
  const tiltDef = RANK_TILTS.find((t) => t.value === tilt) ?? RANK_TILTS[1];
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.min(1, b.total / 100));
  const cold = run.hardware.start_state === "cold";
  const m = run.metrics;
  const fidLabel = FIDELITY_META[b.fidelityTier].label;

  return (
    <div className="rounded-xl border border-line bg-panel2/60 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">
              ReceiptIndex v0.3 · {tiltDef.short}
            </span>
            <span className="font-mono text-xs text-muted">{tiltDef.splitLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-ink">
              {FIDELITY_META[b.fidelityTier].glyph} {fidLabel}
            </span>
            {cold ? (
              <span className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-emerald-500">
                Cold start ✓
              </span>
            ) : null}
            <span className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-muted">
              {b.throttled ? "Thermal slowdown" : !run.thermal?.has_gpu_telemetry || run.thermal.throttle_malformed || run.thermal.thermal_slowdown == null ? "Thermal state unknown" : "No slowdown recorded"}
            </span>
            {b.gate < 1 ? (
              <span className="rounded border border-red/50 bg-panel px-1.5 py-0.5 font-mono font-semibold text-red">
                Q-Gate ×{b.gate.toFixed(2)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center" aria-label={`ReceiptIndex v0.3 ${b.total.toFixed(1)} out of 100`}>
          <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r={r} fill="none" stroke="currentColor" className="text-line-strong" strokeWidth="5" />
            <circle
              cx="32"
              cy="32"
              r={r}
              fill="none"
              stroke="currentColor"
              className="text-gold"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circ.toFixed(1)}
              strokeDashoffset={offset.toFixed(1)}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-sm font-bold leading-none text-ink">{b.total.toFixed(1)}</span>
            <span className="mt-0.5 font-mono text-[10px] leading-none text-muted">/100</span>
          </div>
        </div>
      </div>

      <dl className={"grid gap-2 text-xs " + (compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        <div className="rounded-lg border border-line bg-panel p-2.5 space-y-0.5">
          <dt className="flex items-center justify-between font-semibold text-ink">
            <span>Quality &amp; Fid</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.quality} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.quality.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.quality}</span>
          </dd>
          <dd className="text-[11px] text-muted">
            {b.toolEval.toFixed(1)}/{fmtMax(b.toolEvalMax)} TE + {b.fidelity.toFixed(1)}/{fmtMax(b.fidelityMax)} fid
          </dd>
        </div>

        <div className="rounded-lg border border-line bg-panel p-2.5 space-y-0.5">
          <dt className="flex items-center justify-between font-semibold text-ink">
            <span>Decode</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.decode} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.decode.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.decode}</span>
          </dd>
          <dd className="text-[11px] text-muted">
            {b.decodeDraftMax > 0 ? `${b.decodeDraft.toFixed(1)}/${b.decodeDraftMax.toFixed(0)} draft` : null}
            {b.decodeDraftMax > 0 && b.decodeAdvMax > 0 ? " + " : null}
            {b.decodeAdvMax > 0 ? `${b.decodeAdv.toFixed(1)}/${b.decodeAdvMax.toFixed(0)} adv` : null}
          </dd>
        </div>

        <div className="rounded-lg border border-line bg-panel p-2.5 space-y-0.5">
          <dt className="flex items-center justify-between font-semibold text-ink">
            <span>Concurrency</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.concurrency} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.concurrency.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.concurrency}</span>
          </dd>
          <dd className="text-[11px] text-muted">
            {b.c4Max > 0 ? `${b.c4.toFixed(1)}/${b.c4Max.toFixed(0)} C4` : null}
            {b.c4Max > 0 && b.c8Max > 0 ? " + " : null}
            {b.c8Max > 0 ? `${b.c8.toFixed(1)}/${b.c8Max.toFixed(0)} C8` : null}
          </dd>
        </div>

        <div className="rounded-lg border border-line bg-panel p-2.5 space-y-0.5">
          <dt className="flex items-center justify-between font-semibold text-ink">
            <span>Lat &amp; 32K</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.latency} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.latency.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.latency}</span>
          </dd>
          <dd className="text-[11px] text-muted">
            {b.ttft.toFixed(1)}/{fmtMax(b.ttftMax)} TTFT + {b.context32k.toFixed(1)}/{fmtMax(b.context32kMax)} 32K + {b.stability.toFixed(1)}/{fmtMax(b.stabilityMax)} stab
          </dd>
        </div>
      </dl>

      <p className="text-sm text-muted">
        <strong>v0.3 stability</strong> · {b.spreadPct === null
          ? "Repeat variation unavailable. The preset assigns 70% base credit."
          : b.spreadSource === "range"
            ? b.spreadPct.toFixed(1) + "% range. Without a recorded workload summary, v0.3 uses the largest gap between fastest and slowest repeats divided by their mean. The 10% certification limit applies to each repeat’s distance from the mean."
            : b.spreadPct.toFixed(1) + "% maximum deviation from the mean, from the recorded workload summary."}
      </p>
      <div className="space-y-0.5 font-mono text-[11px] text-muted">
        <p>
          Quality: Tool-Eval {num(m.quality_score, 1) ?? "n/a"}/100 · Fidelity {fidLabel} ({Math.round(b.fidelityFactor * 100)}%{b.deltaNll !== null ? `, ΔNLL ${b.deltaNll >= 0 ? "+" : ""}${b.deltaNll.toFixed(4)}` : ""})
        </p>
        <p>
          Decode: {num(m.c1_draftable_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c1Draft} draft · {num(m.c1_adversarial_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c1Adv} adv · Conc: {num(m.c4_agg_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c4} C4 · {num(m.c8_agg_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c8} C8
        </p>
        <p>
          32K: {b.context32kMeasured ? `${num(m.prefill_32k_toks, 0) ?? "n/a"}/${INDEX_ANCHORS.prefill32kToks} prefill · ${num(m.replay_32k_ttft_ms, 0) ?? "n/a"} ms replay` : "unmeasured (35% base)"} · Request errors {m.error_count ?? "not recorded"}
        </p>
      </div>
    </div>
  );
}
