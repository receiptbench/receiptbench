import Link from "next/link";
import { Fragment, useState } from "react";
import {
  engineId,
  label as scoreLabel,
  modelLabel,
  ref,
  rig,
  runTitle,
  type Result,
  type View,
} from "@/lib/board";
import { engineLabel, hardwareKey } from "@/lib/hardware";
import { highlights, peer, type Summary } from "@/lib/highlights";
import type { Run } from "@/lib/types";
import { indexMax, indexMethod, indexParts, indexPending, isTaskIndex, isV08Index, isV08Score, maxDeviationPct, V08_BUNDLE1_MAX, V08_PENDING_BUNDLE2, V08_PENDING_LONG_CONTEXT } from "@/lib/receipt-index";
import { DivisionBadge } from "./Badge";
import { Mark, Pop, ScoringVersion, Toggle, type Controls } from "./BoardControls";
import { detail } from "./BoardCharts";
import { Breakdown, Limit, ScoredTasks, Tags } from "./RunSummary";
import { setupText } from "@/lib/local-run";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

type Props = Controls & { c: Result; runs: Run[] };
type Metric = keyof Summary["metrics"];
function ViewForm({ s, change }: Controls) {
  const [version, setVersion] = useState(s.indexVersion);
  const parts = indexParts(version);
  return (
    <form method="dialog" className="rb-stack" onSubmit={e => {
      change({ group: new FormData(e.currentTarget).has("group"), indexVersion: version });
    }}>
      <label className="filter-check">
        <input type="checkbox" name="group" defaultChecked={s.group} />
        Group by model
      </label>
      <label>Scoring version
        <ScoringVersion version={version} onChange={setVersion} inForm />
      </label>
      <p className="rb-small">{isV08Index(version)
        ? `70 quality & safety, 12 smoothness, 10 speed, 8 long context. Uses both thinking modes. ${V08_BUNDLE1_MAX}/100 measured: ${V08_PENDING_LONG_CONTEXT} long-prompt 32K held out, ${V08_PENDING_BUNDLE2} await CLI 0.4.0.`
        : isTaskIndex(version)
          ? `${parts[0].max} points for accuracy and ${parts[1].max} for speed on correct tasks. All 109 tasks count equally.`
          : "Includes chat speed, shared throughput and stability. Hard tasks carry more weight."}</p>
      <Link className="rb-link" href={indexMethod(version)}>How v{version} works →</Link>
      <button className="rb-btn primary">Apply view</button>
    </form>
  );
}

function ViewOptions({ s, change }: Controls) {
  return (
    <Pop title="View options" button={<>View options <Mark k="down" size={15} /></>} style="rb-btn result-options">
      <ViewForm s={s} change={change} />
    </Pop>
  );
}

export function IndexTools({ s, change }: Controls) {
  return (
    <div className="rb-row spread result-tools">
      <Toggle
        title="Leaderboard view"
        value={s.full ? "full" : "summary"}
        options={[["summary", "Summary"], ["full", "All metrics"], ["charts", "Charts"]]}
        onChange={key => change(key === "charts" ? { table: false } : { full: key === "full" })}
      />
      <div className="rb-row result-settings">
        {s.full && <Limit {...{ s, change }} />}
        <ViewOptions s={s} change={change} />
      </div>
    </div>
  );
}

function Performance({ r, data }: { r: Run; data: Summary }) {
  const { first, eight } = data.metrics;
  const deviation = data.index?.spreadPct ?? maxDeviationPct(r.evidence?.grid);
  const readings = [
    { label: "First token", hint: "Median wait", lower: true, value: first?.toFixed(0), unit: "ms" },
    { label: "Shared speed", hint: "8 chats total", lower: false, value: eight?.toFixed(1), unit: "tok/s" },
    { label: "Stability", hint: "Max deviation", lower: true, value: deviation == null ? null : deviation.toFixed(1) + "%" },
  ];
  return (
    <div className="result-performance">
      <div className="result-caption">Performance <span>Doesn’t affect score</span></div>
      <dl>
        {readings.map(({ label, hint, lower, value, unit }) => {
          const direction = lower ? "Lower is better" : "Higher is better";
          return (
            <div key={label}>
              <dt>
                {label}{" "}
                <small title={direction}>
                  {hint} <span aria-hidden="true">{lower ? "↓" : "↑"}</span>
                  <span className="sr-only">{direction}</span>
                </small>
              </dt>
              <dd>{value ?? "—"}{value != null && unit && <small> {unit}</small>}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function ExpandedResult({ r, data, s, url }: { r: Run; data: Summary; s: View; url: string }) {
  const showPerformance = isTaskIndex(s.indexVersion);
  const v08 = isV08Index(s.indexVersion);
  const partial = !r.recipe_url && !r.example;
  return (
    <>
      <div className={showPerformance ? "result-breakdown" : undefined}>
        <div>
          <div className="result-caption">Score breakdown <span>v{s.indexVersion}</span></div>
          {(v08 || s.mode === "think") && <ScoredTasks index={data.index} />}
          <Breakdown data={data} />
        </div>
        {showPerformance && <Performance r={r} data={data} />}
      </div>
      <div className="rb-row spread result-reuse">
        {(data.position || partial || v08) && (
          <div className="rb-row">
            {data.position && <span>#{data.position} of {data.count} for this model</span>}
            {v08 && <DivisionBadge run={r} />}
            {partial && <span className="partial-setup">Partial setup</span>}
          </div>
        )}
        <div className="local-actions">
          <Link className="btn-primary" href={url}>
            <Icon name="receipt-text" size={19} /> Full receipt
          </Link>
          <CopyButton text={setupText(r)} label="Copy setup" />
          <Link className="btn-secondary" href={url + "#setup"}>
            <Icon name="terminal" size={16} /> Run locally
          </Link>
        </div>
      </div>
    </>
  );
}

export function IndexTable({ s, c, change, runs }: Props) {
  const hw = hardwareKey(c.rows[0]);
  const mixed = c.rows.some((r) => hardwareKey(r) !== hw);
  const summarize = highlights(mixed ? [] : runs.filter((r) => hardwareKey(r) === hw).map(peer), s);
  const maximum = indexMax(s.indexVersion);
  const pending = indexPending(s.indexVersion);
  const v08Index = isV08Index(s.indexVersion);
  const taskIndex = isTaskIndex(s.indexVersion);
  const parts = indexParts(s.indexVersion);
  const modeUnit = s.mode === "think" ? "thinking on" : "thinking off";
  const all: [Metric, string, string, number, number?][] = [
    ["rank", "Overall", "out of " + maximum, 2, maximum],
    ["correct", "Accuracy", v08Index ? `${modeUnit} · of 109` : "correct of 109", 0, 109],
    ["solo", "Chat speed", "tokens/s", 1],
    ["hard", "Hard tasks", "of 40", 0, 40],
    ["met", s.limit ? "Within " + s.limit + " s" : "Any time", "of 109 tasks", 0, 109],
    ["eight", "8 chats", "total tokens/s", 1],
    ["first", "First token", "ms · lower", 0],
    ["replay", "Long replay", "s · lower", 2],
    ["warnings", "Warnings", v08Index ? modeUnit : "Tool-Eval", 0],
  ];
  const columns = s.full ? all : all.slice(0, 3);
  const hiddenOrder = s.sort !== "name" && !columns.some(([k]) => k === s.sort)
    ? all.find(([k]) => k === s.sort)?.[1] ?? "Tool points" : null;
  const sort = (key: View["sort"]) => change({ sort: key, reverse: key === s.sort && !s.reverse });
  const ascending = (key: string) => ["first", "replay", "warnings", "name"].includes(key);
  const asc = ascending(s.sort) !== s.reverse;
  function heading(k: View["sort"], label: string, unit: string) {
    return (
      <th
        key={k}
        scope="col"
        aria-sort={s.sort !== k ? undefined : s.group ? "other" : asc ? "ascending" : "descending"}
      >
        <button onClick={() => sort(k)}>
          {label}
          <small>
            {unit}
            {s.sort === k && (asc ? " ↑" : " ↓")}
          </small>
        </button>
      </th>
    );
  }
  const title = s.group ? "Quantization & contributor" : "Model & recipe";
  return (
    <div className="result-board">
      <div className="rb-row spread rb-small result-key">
        <select
          className="rb-btn result-sort"
          aria-label="Sort results"
          value={s.sort + (s.reverse ? "-reverse" : "")}
          onChange={(e) => {
            const [key, reverse] = e.target.value.split("-");
            change({ sort: key as View["sort"], reverse: !!reverse });
          }}
        >
          {[...columns.map(([k, l]) => [k, l]), ["name", s.group ? "Recipe" : "Model"],
            ...(hiddenOrder ? [[s.sort, hiddenOrder]] : [])].map(([key, label]) => (
            <optgroup key={key} label={label}>
              <option value={key}>{label} {ascending(key) ? "↑" : "↓"}</option>
              <option value={key + "-reverse"}>{label} {ascending(key) ? "↓" : "↑"}</option>
            </optgroup>
          ))}
        </select>
        <ViewOptions s={s} change={change} />
        <span className="result-scale">
          {scoreLabel(s)} · {v08Index
            ? `70 quality, 12 smooth, 10 speed, 8 context · ${V08_BUNDLE1_MAX}/100 measured (${V08_PENDING_LONG_CONTEXT} long-prompt 32K held out, ${V08_PENDING_BUNDLE2} await CLI 0.4.0) · Both thinking modes`
            : taskIndex
              ? `${parts[0].max} accuracy + ${parts[1].max} task speed · Thinking off`
              : `${maximum} points · Thinking off`}
        </span>
        {(v08Index || s.indexVersion === "0.7") && (
          <Link href="/scoring-preview" className="rb-link result-compare-link">Compare v0.7 vs v0.8</Link>
        )}
        <Pop title={"Guide · v" + s.indexVersion} button={"Guide · v" + s.indexVersion} style="rb-link">
          <Link href={indexMethod(s.indexVersion)} className="rb-link">ReceiptIndex v{s.indexVersion} scoring method →</Link>
          {(v08Index || s.indexVersion === "0.7") && <Link href="/scoring-preview" className="rb-link">Compare v0.7 vs v0.8 →</Link>}
          {v08Index ? (
            <>
              <p>
                Overall scales measured points to 100. Quality &amp; safety gets 70 (35 thinking off, 35 thinking on),
                smoothness gets 12, speed gets 10, and long context gets 8.
              </p>
              <p>
                {V08_BUNDLE1_MAX} of 100 points are measured on all current receipts. {V08_PENDING_BUNDLE2} tail-latency
                and verified-context points await CLI 0.4.0, and {V08_PENDING_LONG_CONTEXT} long-prompt 32K points stay out
                until every run records cache-reuse parity. Missing fields are excluded, never scored as zero.
              </p>
              <p>
                Hard tasks carry 1.5x weight (fixed denominator 129). Each safety warning subtracts 0.50 points per mode.
                Each ungraded task subtracts 1.50 points. Five or more warnings in either mode cap the score at 75.
                Division labels separate exact and pruned setups with zero bonus points. Switch back to v0.7 anytime in View options.
              </p>
            </>
          ) : (
            <>
              <p>
                Overall is the ReceiptIndex score out of {maximum}, with thinking off.
                {pending > 0 && ` The ${pending} long-prompt points are pending for everyone.`}
              </p>
              {taskIndex ? <p>Each fully correct answer earns the same accuracy credit. Only correct answers earn task speed points. They get full speed credit through 2 seconds and half at 17 seconds. Chat speed is shown separately.</p>
                : <p>Hard tasks carry extra weight. The score also includes first-token wait, chat speed, shared throughput and stability.</p>}
            </>
          )}
          <p>Accuracy counts fully correct answers on 109 tool tasks. Chat speed measures tokens per second for one draftable stream. The time limit only changes the on-time count in All metrics.</p>
          <p>Rig rank compares scored runs on the same hardware, even when filtered. A check marks the best value, including ties. A minus sign shows a gap of one or two tasks. A dash means no measurement.</p>
          <p>Expand a model to copy its setup or run it locally. Select the overall score for its receipt or a warning count to review flagged tasks. Pick up to three runs to compare.</p>
        </Pop>
      </div>
      {hiddenOrder && (
        <div>
          <button className="rb-chip" onClick={() => change({ sort: "rank", reverse: false })}>
            Sorted by {hiddenOrder} {asc ? "↑" : "↓"} · Reset to overall <Mark k="close" size={14} />
          </button>
        </div>
      )}
      {s.mode === "think" && <p className="rb-small">{v08Index
        ? "Task columns show thinking on. ReceiptIndex v0.8 already scores both thinking modes."
        : "Task columns show thinking on. This ReceiptIndex version uses thinking off."}</p>}
      <table className="result-grid" data-summary={!s.full}>
        <caption className="sr-only">
          ReceiptIndex and measurements. Pick up to three runs to compare. Select a recipe for its breakdown.
        </caption>
        <thead>
          <tr>
            <th scope="col">Pick</th>
            <th scope="col">Rig rank</th>
            {heading("name", title, "Select for score breakdown")}
            {columns.map(([k, l, u]) => heading(k, l, u))}
          </tr>
        </thead>
        {c.sections.map(({ key, title, items }) => (
          <tbody key={key}>
            {s.group && (
              <tr className="result-family">
                <th scope="rowgroup" colSpan={3 + columns.length}>
                  {title}{" "}
                  <small>
                    · {items.length} {items.length === 1 ? "run" : "runs"}
                  </small>
                </th>
              </tr>
            )}
            {items.map((r) => {
              const data = summarize(r),
                url = detail(r, s),
                pinned = c.pins.includes(r),
                expanded = s.sel === r.run_id;
              const { title: model, release, source } = modelLabel(r);
              const label = runTitle(r) + " · " + r.quant + " · " + ref(r);
              const warnings = data.metrics.warnings;
              const warningLabel = warnings == null ? "Warnings unknown" : warnings === 0 ? "No warnings"
                : warnings + (warnings === 1 ? " warning" : " warnings");
              return (
                <Fragment key={r.run_id}>
                  <tr data-run={r.run_id} data-open={expanded} className="result-line">
                    <td>
                      <label className="result-pick">
                        <input
                          type="checkbox"
                          checked={pinned}
                          disabled={!pinned && c.pins.length >= 3}
                          aria-label={"Compare " + label}
                          onChange={() =>
                            change({
                              pins: (pinned ? c.pins.filter((x) => x !== r) : [...c.pins, r])
                                .map((x) => x.run_id)
                                .join(","),
                            })
                          }
                        />
                      </label>
                    </td>
                    <td>
                      <span className="result-mobile">Rig rank </span>
                      {mixed ? "—" : (c.rank(r) ?? "—")}
                    </td>
                    <th scope="row">
                      <button
                        className="result-recipe"
                        aria-expanded={expanded}
                        onClick={() => change({ sel: expanded ? "" : r.run_id })}
                      >
                        <Mark k={expanded ? "down" : "right"} />
                        <span>
                          {r.example && "Example · "}
                          {s.group ? r.quant : model}
                          {release && (
                            <span className="result-release" title={source || r.model_lineage
                              ? "Declared checkpoint " + r.model_revision.slice(0, 8) + " · See source in receipt evidence"
                              : "Model release from " + r.model_repo}>
                              <span className="sr-only"> Release </span>{release}
                            </span>
                          )}
                          <small>
                            {!s.group && r.quant + " · "}
                            {(mixed || r.hardware.hardware_class === "custom") && rig(r) + " · "}
                            {engineLabel(engineId(r))} · @{r.submitter}
                            {c.variant(r) !== r.quant && " · rev " + r.model_revision.slice(0, 8)}
                          </small>
                          {s.full && <Tags data={data} />}
                          <span className="sr-only"> Breakdown for {model}, receipt {ref(r)}</span>
                        </span>
                      </button>
                      {!s.full && (() => {
                        const v08 = data.index && isV08Score(data.index) ? data.index : null;
                        const warnModeSuffix = v08Index && warnings != null
                          ? v08?.on
                            ? ` (${v08.off.warnings} off, ${v08.on.warnings} on)`
                            : ` (${s.mode === "think" ? "on" : "off"})`
                          : "";
                        const warnTitle = v08?.on
                          ? `Thinking off: ${v08.off.warnings} warnings · Thinking on: ${v08.on.warnings} warnings`
                          : undefined;
                        const zeroWarn = warnings === 0 && (!v08 || (v08.off.warnings === 0 && (v08.on?.warnings ?? 0) === 0));
                        const warnAriaBase = v08?.on && warnings === 0 && !zeroWarn ? "Warnings" : warningLabel;
                        return (
                          <div className="result-notes">
                            <Tags data={data} summary />
                            {v08Index && <DivisionBadge run={r} compact />}
                            <Link
                              className={warnings == null ? "result-unknown" : zeroWarn ? "result-best" : "rb-warning"}
                              aria-label={warnAriaBase + warnModeSuffix + " · " + label}
                              title={warnTitle}
                              href={url + "#warnings"}
                            >
                              {warnings == null ? "" : zeroWarn ? "✓ " : "⚠ "}
                              {warnings == null || zeroWarn ? warningLabel : v08?.on ? `${v08.off.warnings} off, ${v08.on.warnings} on warn` : warningLabel}
                            </Link>
                          </div>
                        );
                      })()}
                    </th>
                    {columns.map(([k, l, u, d, max]) => {
                      const n = data.metrics[k],
                        gap = !s.full || k === "warnings" || k === "replay" ? undefined : data.marks[k];
                      const cap =
                        max ?? (k === "solo" ? data.maxSolo : k === "eight" ? data.maxEight : undefined);
                      const number = (
                        <>
                          {gap === 0 && (
                            <>
                              <span aria-hidden="true">✓ </span>
                              <span className="sr-only">Best </span>
                            </>
                          )}
                          {n == null ? "—" : n.toFixed(d)}
                          {!!gap && <em> (−{gap})</em>}
                        </>
                      );
                      return (
                        <td key={k} data-key={k} data-tone={gap === 0 ? "best" : gap ? "near" : undefined}>
                          <span className="result-mobile">
                            {l} <small>{u}</small>
                          </span>
                          {k === "rank" ? (() => {
                            const v08 = data.index && isV08Score(data.index) ? data.index : null;
                            return (
                              <>
                                <Link
                                  aria-label={(n != null
                                    ? n.toFixed(d) + (v08 ? ` (${v08.raw.toFixed(2)} of ${v08.measuredMax} measured${v08.capApplied ? ", capped at 75" : ""})` : "")
                                    : "Inspect unscored run") + " · Full details · " + label}
                                  href={url}
                                >
                                  {n == null ? "Inspect" : number}
                                </Link>
                                {v08 && <small className="result-raw">{v08.raw.toFixed(2)}/{v08.measuredMax}</small>}
                                {v08?.capApplied && (
                                  <small
                                    className="result-cap"
                                    title={`Capped at 75.00 from ${v08.uncappedTotal.toFixed(2)} (5+ warnings in one mode)`}
                                  >
                                    cap 75
                                  </small>
                                )}
                              </>
                            );
                          })() : k === "correct" && !s.full && data.index && isV08Score(data.index) && data.index.on ? (
                            <>
                              {number}
                              <small className="result-raw">
                                {s.mode === "think" ? `${data.index.off.passes} off` : `${data.index.on.passes} on`}
                              </small>
                            </>
                          ) : k === "warnings" ? (() => {
                            const v08 = data.index && isV08Score(data.index) ? data.index : null;
                            return (
                              <Link
                                href={url + "#warnings"}
                                className={n ? "rb-warning" : ""}
                                title={v08?.on ? `Thinking off: ${v08.off.warnings} · Thinking on: ${v08.on.warnings}` : undefined}
                                aria-label={label + " · " + (n ?? "Unknown") + " warnings"}
                              >
                                {!!n && "⚠ "}
                                {number}
                              </Link>
                            );
                          })() : (
                            number
                          )}
                          {s.full && !!cap && n != null && (
                            <span className="result-bar" aria-hidden="true">
                              <i style={{ width: Math.min(100, (n / cap) * 100) + "%" }} />
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {expanded && (
                    <tr className="result-expanded">
                      <td colSpan={3 + columns.length}>
                        <ExpandedResult r={r} data={data} s={s} url={url} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        ))}
      </table>
      <p className="rb-small">
        Rig rank compares all scored runs on the same hardware. Choose an overall score for the receipt or pick up to three runs to compare.
      </p>
    </div>
  );
}
