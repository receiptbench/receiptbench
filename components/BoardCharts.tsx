"use client";
import { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import {
  compareHref,
  deadline,
  display,
  engineId,
  label,
  isCyberFrost,
  low,
  methodHref,
  runTitle,
  outcomes,
  profile,
  query,
  ref,
  rig,
  scoreHeading,
  totals,
  value,
  waits,
  waitScope,
  type Result,
  type View,
} from "@/lib/board";
import { day } from "@/lib/format";
import { engineLabel } from "@/lib/hardware";
import { LEVELS } from "@/lib/levels";
import { indexMax, indexPending, isV08Score, provisionalIndex, scoredParts } from "@/lib/receipt-index";
import { formatV08Pending } from "@/lib/share";
import type { Run } from "@/lib/types";
import { DivisionBadge } from "./Badge";
import { Glyph, Mark, Toggle, type Controls } from "./BoardControls";
import { ScoredTasks } from "./RunSummary";

type Chart = Controls & { c: Result };
const colors = ["var(--rb-pass)", "var(--rb-accent)", "var(--rb-caution)", "var(--muted)"];
const patterns = ["none", "7 3", "2 3", "8 3 2 3", "4 2", "10 3 2 3 2 3", "12 4", "3 3 6 3"];
export const detail = (r: Run, s: View) => "/run/" + r.run_id + "?" + query({ ...s, sel: r.run_id });
export function Track({ r, s }: { r: Run; s: View }) {
  const t = outcomes(r, s);
  if (!t) return null;
  return (
    <span className="rb-track" aria-hidden="true">
      <i style={{ width: (t.met * 100) / t.total + "%" }} />
      <i style={{ width: (t.late * 100) / t.total + "%" }} />
    </span>
  );
}

function RunLabel({ r, c }: { r: Run; c: Result }) {
  const rank = c.rank(r);
  return (
    <span className="rb-run-identity">
      {c.rankCount > 1 && (
        <span className="rb-place"><span className="sr-only">Rank </span>{rank ?? "—"}</span>
      )}
      <span className="rb-run-name">
        <span className="rb-run-label" title={runTitle(r)}>{runTitle(r)}</span>
        <small>{r.example && "Example · "}{c.variant(r)} · {ref(r)}</small>
      </span>
      {r === c.pick && <Mark k="tick" size={16} />}
    </span>
  );
}

function SelectedLink({ r }: { r: Run }) {
  return (
    <a className="rb-selected-link rb-link" href="#selected-run">
      View receipt {ref(r)} and compare <Mark k="desc" size={14} />
    </a>
  );
}

// Primary values, ranks, units, selection and ordering all come from the same board as the table.
function RankedBars({ s, c, change }: Chart) {
  const timed = s.m === "timed";
  const tools = profile(s) === "tools";
  const fixed = tools || profile(s) === "custom";
  const max = s.m === "index" ? indexMax(s.indexVersion) : fixed ? 100 : Math.max(1, ...c.measured.map((r) => c.score(r)!));
  const second = tools ? "Draftable speed" : "Tool points";
  return (
    <div className="rb-bars" data-timed={timed}>
      <div className="rb-rank-row rb-rank-head" aria-hidden="true">
        <span>{c.rankCount > 1 && <span className="rb-place">Rank</span>}Model</span>
        <span>{scoreHeading(s)}</span>
        {!timed && <span>{second}</span>}
      </div>
      {c.rows.map((r) => {
        const score = c.score(r);
        const points = !tools && !timed ? totals(r, s)?.points : null;
        const secondary = tools
          ? display(r.metrics.c1_draftable_toks ?? null, { ...s, m: "c1" })
          : points == null ? "Unknown" : points.toFixed(2) + "%";
        const tasks = timed ? outcomes(r, s) : null;
        return (
          <div key={r.run_id}>
            <button
              className="rb-rank-row rb-bar"
              data-run={r.run_id}
              onClick={() => change({ sel: r.run_id })}
              aria-pressed={c.pick === r}
            >
              <RunLabel r={r} c={c} />
              <span className="rb-bar-value">
                <span className="sr-only">{scoreHeading(s)} </span>
                <strong>{display(score, s)}</strong>
              </span>
              {tasks ? (
                <>
                  <Track {...{ s, r }} />
                  <span className="sr-only">
                    {s.limit ? tasks.late + " later, " : ""}{tasks.total - tasks.late - tasks.met} without a full pass
                  </span>
                </>
              ) : (
                <span className="rb-meter" aria-hidden="true">
                  {score != null && <i style={{ width: (100 * score) / max + "%" }} />}
                </span>
              )}
              {!timed && (
                <span className="rb-secondary">
                  <span className="sr-only">{second} </span>
                  <span aria-hidden="true">{second} </span>{secondary}
                </span>
              )}
            </button>
            {c.hasSelection && c.pick === r && <SelectedLink r={r} />}
          </div>
        );
      })}
    </div>
  );
}

function Curve({ s, c, change }: Chart) {
  const list = c.chartRows.slice(0, 8);
  if (!list.includes(c.pick) && c.chartRows.includes(c.pick)) list[list.length - 1] = c.pick;
  if (!list.length) return <p>No measured tasks in these rows.</p>;
  const max = s.limit ? Math.max(30, s.limit) : Math.max(30, ...list.map((r) =>
    Math.ceil(Math.max(0, ...outcomes(r, s)!.items.filter((x) => x.score === 2).map((x) => x.time)) / 100)
  ));
  const ticks = Array.from(new Set([5, 10, 15, 30, s.limit, max].filter((n) => n > 0 && n / max >= 0.05))).sort(
    (a, b) => a - b,
  );
  return (
    <div>
      <svg
        className="rb-plot"
        viewBox="0 0 540 205"
        role="img"
        aria-label={
          "Cumulative full passes through " + max + " seconds. Select a receipt below for exact counts."
        }
      >
        {[0, 25, 50, 75, 100].map((n) => (
          <g key={n}>
            <path d={"M40 " + (170 - 1.5 * n) + "h484"} stroke="var(--line-strong)" />
            <text x="34" textAnchor="end" y={174 - 1.5 * n}>
              {n}%
            </text>
          </g>
        ))}
        {ticks.map((n, i) => (
          <g key={n}>
            <path
              d={"M" + (40 + (480 * n) / max) + " 20v150"}
              stroke={n === s.limit ? "currentColor" : "var(--line)"}
              strokeDasharray="4 4"
            />
            {(!i || (n - ticks[i - 1]) / max > 0.1) && (
              <text textAnchor={n === max ? "end" : "middle"} x={40 + (480 * n) / max} y="190">
                {n} s
              </text>
            )}
          </g>
        ))}
        {list.map((r, i) => {
          const t = outcomes(r, s)!;
          const times = t.items
            .filter((x) => x.score === 2 && x.time <= max * 100)
            .map((x) => x.time)
            .sort((a, b) => a - b);
          const line = times
            .map((v, j) => "H" + (40 + (4.8 * v) / max) + "V" + (170 - (150 * (j + 1)) / t.total))
            .join("");
          return (
            <path
              key={r.run_id}
              d={"M40 170" + line + "H520"}
              stroke={colors[i % colors.length]}
              strokeDasharray={patterns[i]}
              fill="none"
              opacity={r === c.pick ? 1 : 0.62}
              strokeWidth={r === c.pick ? 3.5 : 1.6}
            />
          );
        })}
      </svg>
      <div className="rb-plot-key">
        {list.map((r, i) => (
          <button
            className="rb-key"
            key={r.run_id}
            aria-pressed={r === c.pick}
            onClick={() => change({ sel: r.run_id })}
          >
            <svg width="32" height="10" aria-hidden="true">
              <path
                d="M0 5H32"
                stroke={colors[i % colors.length]}
                strokeDasharray={patterns[i]}
                strokeWidth="3"
              />
            </svg>
            <RunLabel r={r} c={c} />
            <strong>{display(c.score(r), s)}</strong>
          </button>
        ))}
      </div>
      {c.hasSelection && <SelectedLink r={c.pick} />}
      <small>
        Up to 8 receipts. The curve stops at {max} s. Counts use {deadline(s)}.
      </small>
    </div>
  );
}

function Tasks({ s, c, change }: Chart) {
  const current = c.measured.filter(r => !r.latest_run_id);
  const [a, b] = current;
  const overall = (r: Run) => outcomes(r, { ...s, limit: 0 })!.met;
  const best = a && current.reduce((x, y) => (overall(y) > overall(x) ? y : x), a);
  const other = best === a ? b : best;
  const tie = b && c.score(a) === c.score(b);
  return (
    <figure className="rb-card rb-pad rb-stack">
      <div className="rb-row spread">
        <div className="rb-row">
          <h2>
            {s.set === "hard"
              ? s.limit
                ? "Hard tasks on time"
                : "Hard tasks completed correctly"
              : label(s)}
          </h2>
          <Link className="rb-tag" href="/standard#on-time" title="Read the pilot rules">
            Ranking pilot <Mark k="info" size={14} />
          </Link>
        </div>
        <Toggle
          title="Chart view"
          options={[
            [
              "bars",
              <span className="rb-chart-choice" key="bars">
                <Mark k="bars" />
                Bars
              </span>,
            ],
            [
              "curve",
              <span className="rb-chart-choice" key="curve">
                <Mark k="chart" />
                Over time
              </span>,
            ],
          ]}
          value={s.curve ? "curve" : "bars"}
          onChange={(k) => change({ curve: k === "curve" })}
        />
      </div>
      {s.curve ? (
        <Curve {...{ s, c, change }} />
      ) : (
        <>
          <div className="rb-row rb-legend">
            <span>
              <i />
              {s.limit ? "On time" : "Passed"}
            </span>
            {!!s.limit && (
              <span>
                <i className="late" />
                Passed later
              </span>
            )}
            <span>
              <i className="miss" />
              No full pass
            </span>
          </div>
          <RankedBars {...{ s, c, change }} />
        </>
      )}
      <figcaption className="rb-small">
        {!b ? (
          "A head-to-head ranking needs two current runs."
        ) : (
          <>
            <strong>
              {runTitle(a)} (receipt {ref(a)}){" "}
              {tie ? "shares the lead" : s.limit ? "leads at " + deadline(s) : "has the most full passes"}.
            </strong>{" "}
            {best !== a && (
              <>
                Without a time limit, {runTitle(best)} (receipt {ref(best)}) passed {overall(best) - overall(a)} more tasks.{" "}
              </>
            )}
            <Link className="rb-link rb-compare-pair" href={compareHref([a, other], s)}>
              Compare receipts {ref(a)} and {ref(other)}
            </Link>
          </>
        )}
      </figcaption>
      <p className="rb-note">
        <Mark k="info" /> One trial per task.{" "}
        {s.set === "hard"
          ? "These tasks test tool use. Longer projects need separate testing."
          : "The timer uses recorded results."}
      </p>
      <div className="rb-row rb-hard-choice">
        <button
          className="rb-link"
          onClick={() =>
            change({
              set: s.set === "hard" && !s.limit ? "all" : "hard",
              limit: s.set === "hard" && !s.limit ? 10 : 0,
              sel: "",
              sort: "rank",
              reverse: false,
              curve: false,
            })
          }
        >
          {s.set === "hard" && !s.limit ? "All 109 tasks · 10 s each" : "40 hard tasks · No time limit"}
        </button>
      </div>
    </figure>
  );
}

// Keep each marker at its measured value. Label it directly when space allows.
// The name buttons below the plot remain available even for coincident points.
function labelPoints(field: HTMLDivElement) {
  const bounds = field.getBoundingClientRect();
  const markers = Array.from(field.querySelectorAll("button"));
  const boxes = markers.map((marker) => marker.getBoundingClientRect());
  const occupied = [...boxes];
  const overlaps = (a: DOMRect, b: DOMRect) =>
    a.left < b.right + 3 && b.left < a.right + 3 && a.top < b.bottom + 3 && b.top < a.bottom + 3;
  const sides = markers.map((marker, i) => {
    const label = marker.querySelector("span.rb-point-label")!.getBoundingClientRect();
    const box = boxes[i];
    for (const side of ["right", "left"]) {
      const x = side === "right" ? box.right + 5 : box.left - 5 - label.width;
      const y = box.top + (box.height - label.height) / 2;
      const slot = new DOMRect(x, y, label.width, label.height);
      if (x < bounds.left - 12 || slot.right > bounds.right + 12 || occupied.some((r) => overlaps(slot, r))) continue;
      occupied.push(slot);
      return side;
    }
    return "hidden";
  });
  markers.forEach((marker, i) => { marker.dataset.side = sides[i]; });
}

function Frontier({ s, c, change }: Chart) {
  const field = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    const observer = new ResizeObserver(() => labelPoints(node));
    observer.observe(node);
    return () => observer.disconnect();
  }, [c]);
  const tool = profile(s) === "tools";
  const xView = tool ? { ...s, m: "c1" as const } : s;
  const yView = tool ? s : { ...s, m: "points" as const };
  const xTitle = scoreHeading(xView);
  const yTitle = label(yView);
  const points = c.chartRows.flatMap((r) => {
    const x = tool ? r.metrics.c1_draftable_toks : c.score(r);
    const y = tool ? c.score(r) : totals(r, s)?.points;
    return x == null || y == null ? [] : [{ r, x, y }];
  });
  if (!points.length) return <p>No paired measurements. Switch to bars to see the available results.</p>;

  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = Math.min(...ys), yMax = Math.max(...ys);
  const scale = (v: number, min: number, max: number) => min === max ? 50 : 100 * (v - min) / (max - min);
  const edge = points.length < 2 ? [] : points.filter(
    (p) =>
      !points.some((q) => (low(s) ? q.x <= p.x : q.x >= p.x) && q.y >= p.y && (q.x !== p.x || q.y !== p.y)),
  );
  const active = points.find(({ r }) => r === c.pick);
  const describe = (p: (typeof points)[number]) =>
    runTitle(p.r) + " Receipt " + ref(p.r) + " · " + xTitle + " " + display(p.x, xView) +
    " · " + yTitle + " " + display(p.y, yView) + (edge.includes(p) ? " · Best tradeoff" : "");
  return (
    <>
      <div className="rb-small">{yTitle} ↑</div>
      <div className="rb-scatter" role="group" aria-label={xTitle + " versus " + yTitle}>
        <div className="rb-field" ref={field}>
          {yMax !== yMin && <small className="rb-ymax">{display(yMax, yView)}</small>}
          <small className={yMax === yMin ? "rb-middle" : "rb-ymin"}>{display(yMin, yView)}</small>
          {points.map((p) => (
            <button
              key={p.r.run_id}
              className={edge.includes(p) ? "edge" : ""}
              title={describe(p)}
              aria-label={describe(p)}
              aria-pressed={p.r === c.pick}
              onClick={() => change({ sel: p.r.run_id })}
              style={{ left: scale(p.x, xMin, xMax) + "%", bottom: scale(p.y, yMin, yMax) + "%" }}
            >
              <Glyph r={p.r} />
              <span className="rb-point-label" aria-hidden="true">
                {runTitle(p.r)}{" "}
                <span>Receipt {ref(p.r)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="rb-axis rb-small">
        <span>{xMin !== xMax && display(xMin, xView)}</span>
        <span>{xTitle} {low(s) ? "← lower" : "higher →"}</span>
        <span>{display(xMax, xView)}</span>
      </div>
      <div className="rb-plot-reading" role="status">
        {active ? (
          <>
            <b>{c.rank(active.r) != null && "Rank " + c.rank(active.r) + " · "}{runTitle(active.r)} · Receipt {ref(active.r)}</b>
            <span>{display(active.x, xView)} · {display(active.y, yView)} {yTitle.toLowerCase()}</span>
          </>
        ) : "The selected receipt is missing a measurement."}
      </div>
      <div className="rb-plot-key">
        {points.map((p) => (
          <button
            key={p.r.run_id}
            className="rb-key"
            aria-pressed={p.r === c.pick}
            title={describe(p)}
            onClick={() => change({ sel: p.r.run_id })}
          >
            <Glyph r={p.r} />
            <RunLabel r={p.r} c={c} />
            {edge.includes(p) && <span className="rb-edge">Best tradeoff</span>}
          </button>
        ))}
      </div>
      {active && <SelectedLink r={active.r} />}
      <small>
        {points.length < 2
          ? "One paired measurement. No head-to-head comparison."
          : "Best tradeoff means no other plotted run improves one measure without losing ground on the other."}
        {points.length < c.rows.length && " Only runs with both measurements appear here."}
      </small>
    </>
  );
}

function MetricChart(props: Chart) {
  const { s, change } = props;
  const tool = profile(s) === "tools";
  return (
    <figure className="rb-card rb-pad rb-stack">
      <div className="rb-row spread">
        <h2>
          {s.tradeoffs
            ? (tool ? "Draftable speed" : scoreHeading(s)) + " vs. " + (s.m === "passes" ? "full passes" : "tool points")
            : low(s) ? "Time to first token" : tool ? "Tool use" : profile(s) === "custom" ? "ReceiptIndex" : "Output speed"}
        </h2>
        <Toggle
          title="Chart view"
          options={[["bars", "Bars"], ["tradeoffs", "Tradeoffs"]]}
          value={s.tradeoffs ? "tradeoffs" : "bars"}
          onChange={(view) => change({ tradeoffs: view === "tradeoffs" })}
        />
      </div>
      {s.tradeoffs ? <Frontier {...props} /> : <RankedBars {...props} />}
      <figcaption className="rb-note">
        <Mark k="info" />
        <span>
          {s.m === "index"
            ? "Only full passes earn task points in ReceiptIndex. The separate Tool points percentage includes partial credit."
            : profile(s) === "custom"
              ? "ReceiptIndex v0.3 uses fixed assumptions for missing data."
              : low(s)
                ? "Shorter waits are better. The first token can include reasoning."
                : tool
                  ? "Tool points include partial credit. Full passes require a completely correct result."
                  : "Tokens per second include the initial wait. Token sizes vary by model."}{" "}
          <Link className="rb-link" href={methodHref(s)}>
            Method
          </Link>
        </span>
      </figcaption>
    </figure>
  );
}

function Measurements({ s, c, change }: Chart) {
  const long = profile(s) === "long";
  return (
    <figure className="rb-card rb-pad rb-stack">
      <h2>{long ? "Long prompt observations" : "Estimated throughput · " + waitScope(s)}</h2>
      <div className="rb-small">
        {long
          ? "Reported prompt length · prefill · first request → replay"
          : "Estimated total · slowest repeat median wait"}
      </div>
      {c.rows.map((r) => {
        const w = waits(r, s);
        return (
          <div key={r.run_id} className="rb-measure rb-row spread" data-active={r === c.pick}>
            <button className="rb-row" aria-pressed={r === c.pick} onClick={() => change({ sel: r.run_id })}>
              {long ? <span>{runTitle(r)} · Receipt {ref(r)}</span> : <RunLabel r={r} c={c} />}
            </button>
            {long ? (
              <span>
                {r.evidence?.prompt_tokens?.toLocaleString("en-US") ?? "Unknown"} tokens ·{" "}
                {display(r.metrics.prefill_32k_toks ?? null, { ...s, m: "prefill" })} ·{" "}
                {r.metrics.cold_32k_ttft_ms ?? "—"} → {r.metrics.replay_32k_ttft_ms ?? "—"} ms
              </span>
            ) : (
              <span>
                {display(c.score(r), s)} · {w.length ? Math.max(...w) + " ms" : "Unknown"}
              </span>
            )}
          </div>
        );
      })}
      <figcaption className="rb-note">
        {long
          ? "One pair per receipt. Cache hits are unconfirmed. No ranks."
          : "Wall rate per stream × stream count. The wait limit checks every selected repeat median."}
      </figcaption>
    </figure>
  );
}

export function ChartPanel(props: Chart) {
  const kind = profile(props.s);
  return kind === "timed" ? (
    <Tasks {...props} />
  ) : kind === "shared" || kind === "long" ? (
    <Measurements {...props} />
  ) : (
    <MetricChart {...props} />
  );
}
export function Ticket({ s, c, change }: Chart) {
  const r = c.pick,
    rank = c.rank(r),
    timed = s.m === "timed",
    t = outcomes(r, s),
    all = totals(r, s);
  const warning = all?.warnings;
  const index = s.m === "index" ? provisionalIndex(r, s.indexVersion) : null;
  const pending = indexPending(s.indexVersion);
  const bySubmitter = s.submitter === r.submitter;
  const pinned = c.pins.includes(r),
    full = c.pins.length === 3 && !pinned;
  const url = detail(r, s);
  return (
    <aside id="selected-run" tabIndex={-1} className="rb-ticket rb-stack" aria-label="Selected receipt">
      <div className="rb-row spread">
        <span className="rb-kicker">
          Receipt {ref(r)} {r.latest_run_id ? "· Earlier run" : rank ? "· Rank " + rank + " / " + c.rankCount : "· Unranked"}
        </span>
        <span className="rb-row">
          <Mark k={r.example ? "info" : "check"} />
          {r.example ? "Example" : r.cert_level === "valid" ? "Checks passed" : LEVELS[r.cert_level].label}
        </span>
      </div>
      <div>
        <h2>{runTitle(r)}</h2>
        {isCyberFrost(r) && (
          <p>
            <a href={"https://huggingface.co/" + r.model_repo + "/tree/" + r.model_revision}>
              Blackfrost fine-tune of Qwen4-35B-A3B
            </a>
          </p>
        )}
        <p className="text-balance">
          {rig(r)} · {engineLabel(engineId(r), r.software.engine_version)} · {r.quant}
        </p>
        {!r.example && (
          <p className="rb-row spread">
            <span>
              Submitted by{" "}
              <button
                className="rb-link"
                aria-label={"Filter by contributor @" + r.submitter}
                aria-pressed={bySubmitter}
                title={bySubmitter ? "Clear contributor filter" : "Filter by this contributor"}
                onClick={() => change({ submitter: bySubmitter ? "" : r.submitter })}
              >
                @{r.submitter}
              </button>
            </span>
            <time dateTime={r.submitted_at}>{day(r.submitted_at)}</time>
          </p>
        )}
      </div>
      <div className="rb-total">
        <div className="rb-row spread">
          {timed && t ? (
            <>
              <strong>
                {t.met}
                <span> / {t.total} tasks</span>
              </strong>
              <b>{((t.met * 100) / t.total).toFixed(1)}%</b>
            </>
          ) : (
            <strong>{display(c.score(r), s)}</strong>
          )}
        </div>
        <p>
          {timed
            ? s.limit
              ? "Fully passed within " + s.limit + " seconds"
              : "Full passes, any duration"
            : label(s)}
        </p>
      </div>
      {index && (
        <details>
          <summary className="rb-link cursor-pointer">How the score adds up</summary>
          {(isV08Score(index) || s.mode === "think" || s.set !== "all") && <ScoredTasks index={index} />}
          {isV08Score(index) && (
            <div className="rb-row mt-1">
              <DivisionBadge run={r} compact />
              {index.capApplied && (
                <span className="result-cap" title={`Capped at 75.00 from ${index.uncappedTotal.toFixed(2)} (5+ warnings in one mode)`}>
                  cap 75
                </span>
              )}
            </div>
          )}
          <dl className="mt-2 tabular-nums">
            {scoredParts(index).map((part) => {
              const measured = "measuredMax" in part ? part.measuredMax : part.max;
              return (
                <div key={part.key} className="rb-row spread">
                  <dt>{part.label}</dt>
                  <dd>{measured > 0 ? `${part.value.toFixed(2)} / ${measured}` : `${part.max} pending`}</dd>
                </div>
              );
            })}
            {isV08Score(index) ? (
              <div className="rb-row spread">
                <dt>Measured subtotal</dt>
                <dd>{index.raw.toFixed(2)} / {index.measuredMax}</dd>
              </div>
            ) : pending > 0 && (
              <div className="rb-row spread">
                <dt>Long prompts</dt>
                <dd>{pending} pending</dd>
              </div>
            )}
          </dl>
          {isV08Score(index) && index.pending > 0 && (
            <p className="rb-small mt-1">{formatV08Pending(index).join(" · ")}.</p>
          )}
        </details>
      )}
      <div className="rb-columns">
        {timed && t ? (
          <>
            <div>
              <b>{s.limit ? t.late : t.partial}</b>
              {s.limit ? "Passed later" : "Partial credit"}
            </div>
            <div>
              <b>{t.total - t.met - t.late - (s.limit ? 0 : t.partial)}</b>
              {s.limit ? "No full pass" : "Failed or ungraded"}
            </div>
          </>
        ) : (
          <>
            <div>
              <b>{all ? all.points.toFixed(2) + "%" : "—"}</b>Tool points
            </div>
            {s.m === "c1" ? (
              <div>
                <b>{r.metrics.ttft_ms_p50 == null ? "—" : r.metrics.ttft_ms_p50 + " ms"}</b>First token
              </div>
            ) : (
              <div>
                <b>{display(value(r, { ...s, m: "c1" }, c.pool), { ...s, m: "c1" })}</b>Draftable C1
              </div>
            )}
          </>
        )}
      </div>
      <div className="rb-row spread underline-offset-4">
        <Link className="rb-alert min-h-9 underline" href={url + "#warnings"}>
          <Mark k={warning ? "warn" : "info"} size={15} />
          {warning == null ? "Warnings unknown" : warning + " Tool-Eval warning" + (warning === 1 ? "" : "s")}
          {timed && s.set !== "all" ? " · all 109" : ""}
        </Link>
        {r.recipe_url ? (
          <a
            className="inline-flex min-h-9 items-center gap-1 underline"
            href={r.recipe_url}
            target="_blank"
            rel="noopener noreferrer"
            title={r.recipe_url}
          >
            Setup guide <span aria-hidden="true">↗</span>
            <span className="sr-only"> from the contributor (opens in a new tab)</span>
          </a>
        ) : (
          <Link className="inline-flex min-h-9 items-center underline" href={url + "#setup"}>Run locally ›</Link>
        )}
      </div>
      <div className="rb-ticketacts">
        <Link className="rb-btn primary" href={url}>
          View run details <Mark k="arrow" />
        </Link>
        <button
          className="rb-btn"
          aria-pressed={pinned}
          disabled={full}
          onClick={() =>
            change({
              pins: (pinned ? c.pins.filter((x) => x !== r) : [...c.pins, r]).map((x) => x.run_id).join(","),
            })
          }
        >
          <Mark k="pin" />
          {pinned ? "Pinned" : full ? "3 pinned" : "Pin to compare"}
        </button>
      </div>
    </aside>
  );
}
