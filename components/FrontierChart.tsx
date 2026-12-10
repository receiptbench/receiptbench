"use client";

import { useMemo, useState } from "react";
import { modelName, num } from "@/lib/format";
import { engineLabel, hardwareLabel } from "@/lib/hardware";
import { isRanked } from "@/lib/levels";
import type { Run } from "@/lib/types";
import { Badge } from "./Badge";
import { ModelLabel } from "./ModelLabel";

type Pt = {
  run: Run;
  x: number; // C1 tok/s
  y: number; // Tool-Eval score
  frontier: boolean;
  ranked: boolean;
};

function computePoints(runs: Run[]): Pt[] {
  const valid = runs
    .filter((r) => typeof r.metrics.c1_draftable_toks === "number" && typeof r.metrics.quality_score === "number")
    .map((r) => ({
      run: r,
      x: r.metrics.c1_draftable_toks as number,
      y: r.metrics.quality_score as number,
      frontier: false,
      ranked: isRanked(r.cert_level),
    }));

  // Pareto frontier computed over ranked runs (or all visible if no ranked runs exist).
  const pool = valid.some((p) => p.ranked) ? valid.filter((p) => p.ranked) : valid;
  for (const p of pool) {
    const dominated = pool.some((o) => o !== p && o.x >= p.x && o.y >= p.y && (o.x > p.x || o.y > p.y));
    p.frontier = !dominated;
  }
  return valid;
}

export function FrontierChart({
  runs,
  onInspect,
}: {
  runs: Run[];
  onInspect: (run: Run) => void;
}) {
  const pts = useMemo(() => computePoints(runs), [runs]);
  const [activeId, setActiveId] = useState<string | null>(null);

  if (pts.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-line bg-panel p-8 text-left">
        <p className="text-base font-semibold text-ink">Need at least 2 runs with both C1 tok/s and Tool-Eval to plot the frontier.</p>
        <p className="mt-1 text-sm text-muted">Clear a filter or switch back to the Table view.</p>
      </div>
    );
  }

  const active = pts.find((p) => p.run.run_id === activeId) ?? pts.find((p) => p.frontier) ?? pts[0];

  const W = 760;
  const H = 360;
  const pad = { top: 24, right: 28, bottom: 48, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.max(0, Math.floor(Math.min(...xs) * 0.85));
  const maxX = Math.ceil(Math.max(...xs) * 1.1) || 100;
  const minY = Math.max(0, Math.floor(Math.min(...ys) - 5));
  const maxY = Math.min(100, Math.ceil(Math.max(...ys) + 5));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const sx = (x: number) => pad.left + ((x - minX) / spanX) * plotW;
  const sy = (y: number) => pad.top + plotH - ((y - minY) / spanY) * plotH;

  const frontierPts = pts.filter((p) => p.frontier).sort((a, b) => a.x - b.x);
  const poly = frontierPts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(minX + spanX * t));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(minY + spanY * t));

  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            Speed vs. Tool-Eval frontier <span className="font-normal text-muted">(top-right is faster and more accurate)</span>
          </p>
          <p className="mt-0.5 text-xs text-muted">
            Click any point to open its Thermal Receipt. Dashed line marks the Pareto frontier.
          </p>
        </div>
        {active ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel2 px-3 py-1.5 text-xs">
            <span className="font-semibold text-ink"><ModelLabel repo={active.run.model_repo} /></span>
            <span className="text-muted">· {hardwareLabel(active.run.hardware.hardware_class)} · {engineLabel(active.run.software.engine, active.run.software.engine_version)} {active.run.quant}</span>
            <span className="font-mono font-semibold text-ink">{num(active.x, 0)} tok/s</span>
            <span className="font-mono text-good">{num(active.y, 1)} pts</span>
            <Badge level={active.run.cert_level} />
          </div>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={`Speed vs Tool-Eval scatter plot of ${pts.length} runs`}
      >
        {yTicks.map((t) => {
          const y = sy(t);
          return (
            <g key={"y-" + t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
              <text x={pad.left - 10} y={y + 4} textAnchor="end" fill="var(--muted)" fontSize="11" fontFamily="var(--font-mono)">
                {t}
              </text>
            </g>
          );
        })}

        {xTicks.map((t) => {
          const x = sx(t);
          return (
            <g key={"x-" + t}>
              <line x1={x} x2={x} y1={pad.top} y2={H - pad.bottom} stroke="var(--line)" strokeWidth={1} strokeDasharray="2 4" />
              <text x={x} y={H - pad.bottom + 18} textAnchor="middle" fill="var(--muted)" fontSize="11" fontFamily="var(--font-mono)">
                {t}
              </text>
            </g>
          );
        })}

        <text x={pad.left + plotW / 2} y={H - 8} textAnchor="middle" fill="var(--muted)" fontSize="12" fontWeight="600">
          C1 throughput (tok/s, higher is faster) -&gt;
        </text>
        <text
          x={16}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fill="var(--muted)"
          fontSize="12"
          fontWeight="600"
          transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
        >
          Tool-Eval (self-reported)
        </text>

        {frontierPts.length >= 2 ? (
          <polyline
            fill="none"
            stroke="var(--gold)"
            strokeWidth={2}
            strokeDasharray="6 4"
            points={poly}
          />
        ) : null}

        {(() => {
          const placed: { x1: number; x2: number; y: number }[] = [];
          const dots = pts.map((p) => ({ x: sx(p.x), y: sy(p.y) }));
          return pts.map((p) => {
            const cx = sx(p.x);
            const cy = sy(p.y);
            const isSel = active?.run.run_id === p.run.run_id;
            const showLabel = p.frontier || isSel;
            const shortName = modelName(p.run).slice(0, 22);
            const estW = shortName.length * 6.4;
            const alignEnd = cx > W - 180;
            const lx = alignEnd ? cx - 10 : cx + 10;
            const x1 = alignEnd ? lx - estW : lx;
            const x2 = alignEnd ? lx : lx + estW;
            const candidates = [cy - 12, cy + 20, cy - 28, cy + 36];
            let ly = candidates[0];
            if (showLabel) {
              const bad = (y: number) =>
                placed.some((o) => x1 < o.x2 + 6 && x2 > o.x1 - 6 && Math.abs(o.y - y) < 16) ||
                dots.some((d) => d.x >= x1 - 10 && d.x <= x2 + 10 && Math.abs(d.y - (y - 4)) < 14);
              ly = candidates.find((y) => !bad(y)) ?? candidates[1];
              placed.push({ x1, x2, y: ly });
            }
            const label = `${modelName(p.run)} (${hardwareLabel(p.run.hardware.hardware_class)}): ${num(p.x, 0)} tok/s, ${num(p.y, 1)} Tool-Eval`;
            return (
              <g
                key={p.run.run_id}
                tabIndex={0}
                role="button"
                aria-label={`Inspect ${label}`}
                className="cursor-pointer outline-none"
                onMouseEnter={() => setActiveId(p.run.run_id)}
                onFocus={() => setActiveId(p.run.run_id)}
                onClick={() => onInspect(p.run)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspect(p.run);
                  }
                }}
              >
                <title>{label}</title>
                {isSel ? (
                  <circle cx={cx} cy={cy} r={13} fill="var(--gold-soft)" stroke="var(--gold)" strokeWidth={1.5} />
                ) : null}
                <circle
                  cx={cx}
                  cy={cy}
                  r={p.frontier ? 7 : 5.5}
                  fill={p.ranked ? (p.frontier ? "var(--gold)" : "var(--ink)") : "var(--panel)"}
                  stroke={p.ranked ? "var(--bg)" : "var(--muted)"}
                  strokeWidth={p.ranked ? 1.5 : 2}
                  strokeDasharray={p.ranked ? undefined : "2 2"}
                />
                {showLabel ? (
                  <text
                    x={lx}
                    y={ly}
                    textAnchor={alignEnd ? "end" : "start"}
                    fill="var(--ink)"
                    fontSize="11"
                    fontWeight={p.frontier ? "600" : "400"}
                  >
                    {shortName}
                  </text>
                ) : null}
              </g>
            );
          });
        })()}
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-gold" aria-hidden="true" />
          Pareto frontier
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-ink" aria-hidden="true" />
          Ranked run
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-muted bg-panel" aria-hidden="true" />
          Unreviewed (Submitted)
        </span>
      </div>
    </div>
  );
}
