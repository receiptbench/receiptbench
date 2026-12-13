"use client";
import Link from "next/link";
import {
  compareHref,
  deadline,
  display,
  label,
  isCyberFrost,
  low,
  name,
  outcomes,
  profile,
  query,
  ref,
  rig,
  totals,
  value,
  waits,
  waitScope,
  type Result,
  type View,
} from "@/lib/board";
import { LEVELS } from "@/lib/levels";
import type { Run } from "@/lib/types";
import { Glyph, Mark, Toggle, type Controls } from "./BoardControls";

type Chart = Controls & { c: Result };
const colors = ["#007566", "#b56d00", "#6262c5", "#aa4671", "#4581ab", "#6b8333"];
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

function Curve({ s, c, change }: Chart) {
  const list = c.measured.slice(0, 8);
  if (!list.includes(c.pick) && c.measured.includes(c.pick)) list[list.length - 1] = c.pick;
  const max = Math.max(30, s.limit);
  const ticks = Array.from(new Set([5, 10, 15, 30, s.limit].filter((n) => n > 0 && n / max >= 0.05))).sort(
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
              <text textAnchor="middle" x={40 + (480 * n) / max} y="190">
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
      <div className="rb-row">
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
            {ref(r)} · {c.score(r)}
          </button>
        ))}
      </div>
      {s.sel === c.pick.run_id && (
        <a className="rb-selected-link rb-link" href="#selected-run">
          View {ref(c.pick)} and compare <Mark k="desc" size={14} />
        </a>
      )}
      <small>
        Up to 8 receipts. The curve stops at {max} s. Counts use {deadline(s)}.
      </small>
    </div>
  );
}

function Tasks({ s, c, change }: Chart) {
  const [a, b] = c.measured;
  const overall = (r: Run) => outcomes(r, { ...s, limit: 0 })!.met;
  const best = a && c.measured.reduce((x, y) => (overall(y) > overall(x) ? y : x), a);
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
          <div className="rb-bars">
            {c.measured.map((r) => {
              const v = outcomes(r, s)!;
              return (
                <div key={r.run_id}>
                  <button
                    className="rb-bar"
                    onClick={() => change({ sel: r.run_id })}
                    aria-pressed={c.pick === r}
                  >
                    <span className="rb-barname">
                      <Glyph r={r} />
                      <span className="rb-run-label" title={name(r)}>
                        {name(r)}
                      </span>
                      <small>
                        {r.example && "Example "}
                        {ref(r)}
                      </small>
                    </span>
                    <Track {...{ s, r }} />
                    <strong>
                      {v.met}
                      <small> / {v.total}</small>
                    </strong>
                    <span className="sr-only">
                      {" "}
                      {s.limit ? "correct on time, " + v.late + " later," : "correct,"}{" "}
                      {v.total - v.late - v.met} without a full pass
                    </span>
                  </button>
                  {s.sel === r.run_id && (
                    <a className="rb-selected-link rb-link" href="#selected-run">
                      View {ref(r)} and compare <Mark k="desc" size={14} />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      <figcaption className="rb-small">
        {!b ? (
          "One observation. No head-to-head ranking."
        ) : (
          <>
            <strong>
              {ref(a)}{" "}
              {tie ? "shares the lead" : s.limit ? "leads at " + deadline(s) : "has the most full passes"}.
            </strong>{" "}
            {best !== a && (
              <>
                Without a time limit, {ref(best)} passed {overall(best) - overall(a)} more tasks.{" "}
              </>
            )}
            <Link className="rb-link rb-compare-pair" href={compareHref([a, other], s)}>
              Compare {ref(a)} and {ref(other)}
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

function Frontier({ s, c, change }: Chart) {
  const tool = profile(s) === "tools";
  const points = c.measured
    .map((r) => ({
      r,
      x: tool ? r.metrics.c1_draftable_toks : c.score(r),
      y: tool ? c.score(r) : totals(r, s)?.points,
    }))
    .filter((p): p is { r: Run; x: number; y: number } => p.x != null && p.y != null);
  const xTitle = tool ? "Draftable speed" : label(s),
    yTitle = s.m === "passes" ? "Full passes" : "Tool points";
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const scale = (v: number, vs: number[]) =>
    Math.max(...vs) === Math.min(...vs) ? 0.5 : (v - Math.min(...vs)) / (Math.max(...vs) - Math.min(...vs));
  const edge = points.filter(
    (p) =>
      !points.some((q) => (low(s) ? q.x <= p.x : q.x >= p.x) && q.y >= p.y && (q.x !== p.x || q.y !== p.y)),
  );
  return (
    <figure className="rb-card rb-pad rb-stack">
      <div className="rb-row spread">
        <h2>
          {xTitle} vs. {yTitle.toLowerCase()}
        </h2>
        <Link className="rb-link" href="/standard#workloads">
          Method
        </Link>
      </div>
      {points.length > 0 ? (
        <>
          <div className="rb-scatter" role="group" aria-label={xTitle + " versus " + yTitle}>
            <small className="rb-ymax">{Math.max(...ys).toFixed(1)}%</small>
            <small className="rb-ymin">{Math.min(...ys).toFixed(1)}%</small>
            {points.map((p) => (
              <button
                key={p.r.run_id}
                className={edge.includes(p) ? "edge" : ""}
                title={name(p.r) + " · " + p.x.toFixed(2) + " · " + p.y.toFixed(2) + "%"}
                aria-label={
                  ref(p.r) +
                  " " +
                  name(p.r) +
                  ", " +
                  xTitle +
                  " " +
                  p.x.toFixed(2) +
                  ", " +
                  yTitle +
                  " " +
                  p.y.toFixed(2) +
                  "%"
                }
                aria-pressed={p.r === c.pick}
                onClick={() => change({ sel: p.r.run_id })}
                style={{ left: 6 + 88 * scale(p.x, xs) + "%", bottom: 9 + 82 * scale(p.y, ys) + "%" }}
              >
                {ref(p.r)}
              </button>
            ))}
          </div>
          <div className="rb-row spread rb-small">
            <span>{Math.min(...xs).toFixed(1)}</span>
            {xTitle} {low(s) ? "← lower" : "higher →"}
            <span>{Math.max(...xs).toFixed(1)}</span>
          </div>
          <p className="rb-small">
            Best tradeoffs · {edge.map((p) => ref(p.r)).join(", ")}. Selected in gold.{" "}
            {points.length < c.measured.length ? "Some receipts lack exact tool results." : ""}
          </p>
        </>
      ) : (
        <p>No paired measurements for this chart.</p>
      )}
      <figcaption className="rb-note">
        {profile(s) === "custom"
          ? "ReceiptIndex uses fixed assumptions for missing data."
          : low(s)
            ? "First streamed token can include reasoning."
            : "Token rates depend on the tokenizer. Speed includes the initial wait."}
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
          ? "Reported prompt length · first request → replay"
          : "Estimated total · slowest repeat median wait"}
      </div>
      {c.measured.map((r) => {
        const w = waits(r, s);
        return (
          <div key={r.run_id} className="rb-measure rb-row spread" data-active={r === c.pick}>
            <button className="rb-row" aria-pressed={r === c.pick} onClick={() => change({ sel: r.run_id })}>
              <Glyph r={r} />
              <span className="rb-run-label">
                {name(r)} {ref(r)}
              </span>
            </button>
            {long ? (
              <span>
                {r.evidence?.prompt_tokens?.toLocaleString("en-US") ?? "Unknown"} tokens ·{" "}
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
    <Frontier {...props} />
  );
}
export function Ticket({ s, c, change }: Chart) {
  const r = c.pick,
    rank = c.rank(r),
    timed = s.m === "timed",
    t = outcomes(r, s),
    all = totals(r, s);
  const warning = all?.warnings;
  const pinned = c.pins.includes(r),
    full = c.pins.length === 3 && !pinned;
  const url = detail(r, s);
  return (
    <aside id="selected-run" tabIndex={-1} className="rb-ticket rb-stack" aria-label="Selected receipt">
      <div className="rb-row spread">
        <span className="rb-kicker">
          Receipt {ref(r)} {rank ? "· Rank " + rank + " / " + c.measured.length : "· Unranked"}
        </span>
        <span className="rb-row">
          <Mark k={r.example ? "info" : "check"} />
          {r.example ? "Example" : r.cert_level === "valid" ? "Checks passed" : LEVELS[r.cert_level].label}
        </span>
      </div>
      <div>
        <h2>{name(r)}</h2>
        {isCyberFrost(r) && (
          <p>
            <a href={"https://huggingface.co/" + r.model_repo + "/tree/" + r.model_revision}>
              Blackfrost fine-tune of Qwen4-35B-A3B
            </a>
          </p>
        )}
        <p>
          {rig(r)} · {r.quant}
        </p>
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
