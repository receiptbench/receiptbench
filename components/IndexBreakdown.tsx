import { num } from "@/lib/format";
import { INDEX_ANCHORS, indexBreakdown, RANK_TILTS, type IndexBreakdown, type RankTilt } from "@/lib/ranking";
import type { Run } from "@/lib/types";

const PILLAR_COLORS = {
  quality: "bg-emerald-500",
  decode: "bg-sky-500",
  concurrency: "bg-amber-500",
  latency: "bg-violet-500",
} as const;

export function IndexMiniBar({ b }: { b: IndexBreakdown }) {
  const title = `Qual ${b.quality.toFixed(1)}/${b.weights.quality} · Dec ${b.decode.toFixed(1)}/${b.weights.decode} · Conc ${b.concurrency.toFixed(1)}/${b.weights.concurrency} · Lat ${b.latency.toFixed(1)}/${b.weights.latency}`;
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
  children,
}: {
  run: Run;
  tilt: RankTilt;
  children: React.ReactNode;
}) {
  const b = indexBreakdown(run, tilt);
  if (!b) return <>{children}</>;
  const tip = `ReceiptIndex ${b.total.toFixed(1)}/100 (${b.weights.quality}/${b.weights.decode}/${b.weights.concurrency}/${b.weights.latency}): Qual ${b.quality.toFixed(1)} · Dec ${b.decode.toFixed(1)} · Conc ${b.concurrency.toFixed(1)} · Lat/Stab ${b.latency.toFixed(1)}${b.gate < 1 ? ` · Quality gate x${b.gate.toFixed(2)}` : ""}`;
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
  compact = false,
}: {
  run: Run;
  tilt?: RankTilt;
  compact?: boolean;
}) {
  const b = indexBreakdown(run, tilt);
  if (!b) return null;

  const tiltDef = RANK_TILTS.find((t) => t.value === tilt) ?? RANK_TILTS[1];
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.min(1, b.total / 100));
  const cold = run.hardware.start_state === "cold";
  const m = run.metrics;

  return (
    <div className="rounded-xl border border-line bg-panel2/60 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">
              ReceiptIndex ({tiltDef.short})
            </span>
            <span className="font-mono text-xs text-muted">{tiltDef.splitLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {cold ? (
              <span className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-emerald-500">
                Cold start ✓
              </span>
            ) : null}
            <span className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-muted">
              {b.throttled ? "Thermal throttle" : "0 throttle"}
            </span>
            {b.gate < 1 ? (
              <span className="rounded border border-red/50 bg-panel px-1.5 py-0.5 font-mono font-semibold text-red">
                Q-Gate ×{b.gate.toFixed(2)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center" aria-label={`ReceiptIndex ${b.total.toFixed(1)} out of 100`}>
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
            <span>Quality</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.quality} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.quality.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.quality}</span>
          </dd>
          <dd className="text-[11px] text-muted">Tool-Eval {num(m.quality_score, 1)}/100</dd>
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
            <span>Lat &amp; Stab</span>
            <span className={"h-2 w-2 rounded-sm " + PILLAR_COLORS.latency} aria-hidden="true" />
          </dt>
          <dd className="font-mono text-sm font-bold text-ink">
            {b.latency.toFixed(1)}<span className="text-xs font-normal text-muted">/{b.weights.latency}</span>
          </dd>
          <dd className="text-[11px] text-muted">
            {b.ttft.toFixed(1)}/{Number.isInteger(b.ttftMax) ? b.ttftMax : b.ttftMax.toFixed(1)} TTFT + {b.stability.toFixed(1)}/{Number.isInteger(b.stabilityMax) ? b.stabilityMax : b.stabilityMax.toFixed(1)} stab
          </dd>
        </div>
      </dl>

      <div className="space-y-0.5 font-mono text-[11px] text-muted">
        <p>
          Decode: {num(m.c1_draftable_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c1Draft} draft · {num(m.c1_adversarial_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c1Adv} adv
        </p>
        <p>
          Conc: {num(m.c4_agg_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c4} C4 · {num(m.c8_agg_toks, 1) ?? "n/a"}/{INDEX_ANCHORS.c8} C8 · Stab: {b.spreadPct !== null ? `${b.spreadPct.toFixed(1)}% spread` : "spread n/a"} · {b.errors} err
        </p>
      </div>
    </div>
  );
}
