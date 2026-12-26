import Link from "next/link";
import { Fragment, useState } from "react";
import {
  buildLabel,
  cleanPasses,
  deadline,
  label as scoreLabel,
  modelLabel,
  ref,
  rig,
  runTitle,
  sparkModelBench,
  type Result,
  type View,
} from "@/lib/board";
import { hardwareKey } from "@/lib/hardware";
import { boardHighlights, type Summary } from "@/lib/highlights";
import type { Run } from "@/lib/types";
import { indexMax, indexMethod, indexParts, indexPending, isTaskIndex, isV08Index, isV08Score, maxDeviationPct, V08_BASELINE, V08_BUNDLE1_MAX } from "@/lib/receipt-index";
import { DivisionBadge } from "./Badge";
import { Mark, Mode, Pop, ScoringVersion, Toggle, type Controls } from "./BoardControls";
import { BuildHistory, BuildScope } from "./BuildHistory";
import { detail } from "./BoardCharts";
import { Breakdown, Limit, ScoredTasks, Tags } from "./RunSummary";
import { setupText } from "@/lib/local-run";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

type Props = Controls & { c: Result; runs: Run[] };
type Metric = keyof Summary["metrics"];
function ViewForm({ s, change }: Controls) {
  const [version, setVersion] = useState(s.indexVersion);
  const [mode, setMode] = useState(s.mode);
  const modeLabel = "Thinking mode for task columns";
  const parts = indexParts(version);
  return (
    <form method="dialog" className="rb-stack" onSubmit={e => {
      change({ group: new FormData(e.currentTarget).has("group"), indexVersion: version, mode });
    }}>
      <label className="filter-check">
        <input type="checkbox" name="group" defaultChecked={s.group} />
        Group by model
      </label>
      <label>{modeLabel}
        <Mode title={modeLabel} s={{ ...s, mode }} change={next => setMode(next.mode)} />
      </label>
      <small>Overall scores and Clean passes stay the same.</small>
      <label>Scoring version
        <ScoringVersion version={version} onChange={setVersion} inForm />
      </label>
      <p className="rb-small">{isV08Index(version)
        ? V08_BASELINE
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

export function IndexTools({ s, change, c }: Controls & { c: Result }) {
  return (
    <div className="rb-row spread result-tools">
      <Toggle
        title="Leaderboard view"
        value={s.full ? "full" : "summary"}
        options={[["summary", "Summary"], ["full", "All metrics"], ["charts", "Charts"]]}
        onChange={key => change(key === "charts" ? { table: false, sort: "rank", reverse: false } : { full: key === "full" })}
      />
      <BuildScope {...{ s, change, c }} />
      <div className="rb-row result-settings">
        <Limit {...{ s, change }} />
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

function CleanBreakdown({ r, s }: { r: Run; s: View }) {
  const counts = cleanPasses(r, s.limit);
  return (
    <div className="result-clean">
      <div className="result-caption">
        {s.limit ? "Clean within " + deadline(s) : "Clean passes"} <span>Both modes · Unscored</span>
      </div>
      {counts ? (
        <>
          <p className="rb-small">Each task counts once. Both attempts must earn full credit without warnings{s.limit ? " and finish within " + deadline(s) + " each" : ""}.</p>
          <dl>
            <div><dt>Ungraded</dt><dd>{counts.ungraded}</dd></div>
            <div><dt>Partial or failed</dt><dd>{counts.incomplete}</dd></div>
            <div><dt>Passed with warning</dt><dd>{counts.warned}</dd></div>
            {!!s.limit && <div><dt>Late</dt><dd>{counts.late}</dd></div>}
            <div><dt>Clean</dt><dd>{counts.passed}</dd></div>
          </dl>
        </>
      ) : <p className="rb-small">Requires validated task results for both thinking modes.</p>}
    </div>
  );
}

function WarningLink({ data, s, r, label }: { data: Summary; s: View; r: Run; label: string }) {
  const v08 = data.index && isV08Score(data.index) ? data.index : null;
  const total = v08?.on ? v08.off.warnings + v08.on.warnings : data.metrics.warnings;
  const mode = v08?.on && (v08.off.warnings === 0) !== (v08.on.warnings === 0)
    ? v08.off.warnings ? "no_think" : "think"
    : s.mode;
  const modes = v08?.on
    ? `${v08.off.warnings} off, ${v08.on.warnings} on`
    : s.mode === "think" ? "thinking on" : "thinking off";
  const text = total == null ? "Warnings unknown" : total === 0 ? "No warnings"
    : v08?.on ? "Warnings · " + modes : total + (total === 1 ? " warning" : " warnings");
  return (
    <Link
      className={total == null ? "result-unknown" : total ? "rb-warning" : "result-best"}
      aria-label={label + " · " + (v08?.on && total ? text : text + " · " + modes)}
      title={"Warnings · " + modes}
      href={detail(r, { ...s, mode }) + "#warnings"}
    >
      {total == null ? "" : total ? "⚠ " : "✓ "}{text}
      {!v08?.on && total != null && (s.mode === "think" ? " · on" : " · off")}
    </Link>
  );
}

function ExpandedResult({ r, data, s, url }: { r: Run; data: Summary; s: View; url: string }) {
  const showPerformance = isTaskIndex(s.indexVersion);
  const v08 = isV08Index(s.indexVersion);
  const partial = !r.recipe_url && !r.example;
  const partner = sparkModelBench(r);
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
      <CleanBreakdown r={r} s={s} />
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
      {partner && (
        <p className="rb-small mt-3">
          <a className="rb-link" href={partner.href} target="_blank" rel="noreferrer">
            Compare engines on SparkModelBench ↗
          </a>{" "}
          · {partner.model && partner.model + " family · "}{rig(r)} · Separate scores
        </p>
      )}
    </>
  );
}

export function IndexTable({ s, c, change, runs }: Props) {
  const hw = hardwareKey(c.rows[0]);
  const mixed = c.rows.some((r) => hardwareKey(r) !== hw);
  const summarize = boardHighlights(mixed ? [] : runs.filter(r => hardwareKey(r) === hw), s, c.rigScore);
  const maximum = indexMax(s.indexVersion);
  const pending = indexPending(s.indexVersion);
  const v08Index = isV08Index(s.indexVersion);
  const taskIndex = isTaskIndex(s.indexVersion);
  const parts = indexParts(s.indexVersion);
  const modeUnit = s.mode === "think" ? "thinking on" : "thinking off";
  const seconds = s.limit + "\u00a0s";
  const summary: [Metric, string, string, number, number?][] = [
    ["rank", "Overall", "out of " + maximum, 2, maximum],
    ["cleanBoth", s.limit ? "Clean ≤" + seconds : "Clean passes", "both modes", 0, 109],
    ["correct", "Full passes", modeUnit, 0, 109],
    ["first", "First token", "ms · lower", 0],
    ["solo", "Chat speed", "tokens/s", 1],
    ["eight", "8 chats", "total tokens/s", 1],
  ];
  const all: typeof summary = [
    ...summary,
    ["hard", "Hard tasks", "of 40", 0, 40],
    ["met", s.limit ? "Within " + seconds : "Any time", "of 109 tasks", 0, 109],
    ["replay", "Long replay", "s · lower", 2],
    ["warnings", "Warnings", modeUnit, 0],
  ];
  const columns = s.full ? all : summary;
  const hiddenOrder = s.sort !== "name" && !columns.some(([k]) => k === s.sort)
    ? all.find(([k]) => k === s.sort)?.[1] ?? "Tool points" : null;
  const sort = (key: View["sort"]) => change({ sort: key, reverse: key === s.sort && !s.reverse });
  const ascending = (key: string) => ["first", "replay", "warnings", "name"].includes(key);
  const asc = ascending(s.sort) !== s.reverse;
  function heading(k: View["sort"], label: string, unit: string) {
    return (
      <th
        key={k}
        data-key={k}
        scope="col"
        aria-sort={s.sort !== k ? undefined : s.group ? "other" : asc ? "ascending" : "descending"}
      >
        <button title={"Sort by " + label} onClick={() => sort(k)}>
          {label}
          <small>
            {unit}
            {s.sort === k && (asc ? " ↑" : " ↓")}
          </small>
        </button>
      </th>
    );
  }
  const title = s.group ? "Build & quantization" : "Build & model";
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
        <span className="result-scale">
          {scoreLabel(s)} · {v08Index
            ? `${V08_BUNDLE1_MAX}/100 measured`
            : taskIndex
              ? `${parts[0].max} accuracy + ${parts[1].max} task speed · Thinking off`
              : `${maximum} points · Thinking off`}
        </span>
        {(v08Index || s.indexVersion === "0.7") && (
          <Link href="/scoring-preview" className="rb-link result-compare-link" aria-label="Versions · Compare v0.7 vs v0.8">
            <span>Compare v0.7 vs v0.8</span><span>Versions</span>
          </Link>
        )}
        <Pop title={"Guide · v" + s.indexVersion} button={"Guide · v" + s.indexVersion} style="rb-link">
          <p><strong>Clean passes.</strong> The same task earns full credit without warnings in both thinking modes. Each attempt gets its own time limit. Changing the limit leaves scores and ranks unchanged.</p>
          <p><strong>Full passes.</strong> Correct tasks in the selected mode, regardless of time or warnings. Hard tasks, on-time counts and warnings also use that mode.</p>
          <p><strong>Latest.</strong> Each build ranks once, using its newest qualifying run even if it slowed down. Expand a row for its history. All runs also shows earlier receipts.</p>
          <p><strong>Rig rank.</strong> Filters keep the same hardware ranking. A check marks a best value, a minus shows a gap of one or two tasks, and a dash means unavailable.</p>
          <Link className="rb-link" href="/standard#build-history">How builds are grouped →</Link>
          <p><strong>Overall.</strong>{" "}{v08Index ? V08_BASELINE : (
            <>
              ReceiptIndex v{s.indexVersion} uses thinking off.
              {pending > 0 && ` The ${pending} long-prompt points are pending for everyone.`}
            </>
          )}</p>
          <Link href={indexMethod(s.indexVersion)} className="rb-link">How ReceiptIndex v{s.indexVersion} works →</Link>
        </Pop>
      </div>
      {hiddenOrder && (
        <div>
          <button className="rb-chip" onClick={() => change({ sort: "rank", reverse: false })}>
            Sorted by {hiddenOrder} {asc ? "↑" : "↓"} · Reset to overall <Mark k="close" size={14} />
          </button>
        </div>
      )}
      <table className="result-grid" data-summary={!s.full}>
        <caption className="sr-only">
          ReceiptIndex and measurements. Pick up to three runs to compare. Select a recipe for its breakdown.
        </caption>
        <thead>
          <tr>
            <th scope="col">Pick</th>
            <th scope="col">Rig rank</th>
            {heading("name", title, "Expand for details")}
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
              const build = buildLabel(r);
              const versions = c.histories.get(r.latest_run_id ?? r.run_id);
              const rank = mixed ? null : c.rank(r);
              const podium = rank != null && rank <= 3 ? rank : undefined;
              const label = [runTitle(r), build, r.quant, ref(r)].join(" · ");
              const v08 = data.index && isV08Score(data.index) ? data.index : null;
              return (
                <Fragment key={r.run_id}>
                  <tr data-run={r.run_id} data-open={expanded} data-podium={podium}
                    data-earlier={r.latest_run_id ? "true" : undefined} className="result-line">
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
                      <span className="sr-only">Rig rank </span>
                      <span className={podium ? "result-stub" : "result-place"}>{rank ?? "—"}</span>
                    </td>
                    <th scope="row">
                      <button
                        className="result-recipe"
                        aria-expanded={expanded}
                        onClick={() => change({ sel: expanded ? "" : r.run_id })}
                      >
                        <Mark k={expanded ? "down" : "right"} />
                        <span>
                          <span className="result-build">{r.example && "Example · "}{build}</span>
                          <span className="result-ref"> {ref(r)}</span>
                          {r.latest_run_id ? (
                            <span className="build-count earlier">Earlier run</span>
                          ) : versions && (
                            <span className="build-count">{versions.length} runs</span>
                          )}
                          <small className="result-model">
                          {s.group ? r.quant : model}
                          {release && (
                            <span className="result-release" title={source || r.model_lineage
                              ? "Declared checkpoint " + r.model_revision.slice(0, 8) + " · See source in receipt evidence"
                              : "Model release from " + r.model_repo}>
                              <span className="sr-only"> Release </span>{release}
                            </span>
                          )}
                          </small>
                          <small>
                            {!s.group && r.quant + " · "}
                            {(mixed || r.hardware.hardware_class === "custom") && rig(r) + " · "}
                            @{r.submitter}
                            {c.variant(r) !== r.quant && " · rev " + r.model_revision.slice(0, 8)}
                          </small>
                          {s.full && <Tags data={data} />}
                          <span className="sr-only"> Breakdown for {model}, receipt {ref(r)}</span>
                        </span>
                      </button>
                      {!s.full && (
                        <div className="result-notes">
                          <Tags data={data} summary />
                          {v08Index && <DivisionBadge run={r} compact />}
                          <WarningLink data={data} s={s} r={r} label={label} />
                        </div>
                      )}
                    </th>
                    {columns.map(([k, l, u, d, max]) => {
                      const n = data.metrics[k],
                        gap = !s.full || k === "cleanBoth" || k === "warnings" || k === "replay" ? undefined : data.marks[k];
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
                        <td key={k} data-key={k} data-tone={gap === 0 ? "best" : gap ? "near" : undefined}
                          data-leader={data.marks[k as keyof Summary["marks"]] === 0 || undefined}>
                          <span className="result-mobile">
                            {l} <small>{u}</small>
                          </span>
                          {k === "rank" ? (
                            <>
                              <Link
                                aria-label={(n != null
                                  ? n.toFixed(d) + (v08 ? ` (${v08.raw.toFixed(2)} of ${v08.measuredMax} measured${v08.capApplied ? ", capped at 75" : ""})` : "")
                                  : "Inspect unscored run") + " · Full details · " + label}
                                href={url}
                              >
                                {n == null ? "Inspect" : number}
                              </Link>
                              {v08?.capApplied && (
                                <small
                                  className="result-cap"
                                  title={`Capped at 75.00 from ${v08.uncappedTotal.toFixed(2)} (5+ warnings in one mode)`}
                                >
                                  cap 75
                                </small>
                              )}
                            </>
                          ) : k === "correct" && !s.full && v08?.on ? (
                            <>
                              {number}
                              <small className="result-raw">
                                {s.mode === "think" ? `${v08.off.passes} off` : `${v08.on.passes} on`}
                              </small>
                            </>
                          ) : k === "warnings" ? (
                            <Link
                              href={url + "#warnings"}
                              className={n ? "rb-warning" : ""}
                              title={v08?.on ? `Thinking off: ${v08.off.warnings} · Thinking on: ${v08.on.warnings}` : undefined}
                              aria-label={label + " · " + (n ?? "Unknown") + " warnings"}
                            >
                              {!!n && "⚠ "}
                              {number}
                            </Link>
                          ) : (
                            number
                          )}
                          {(s.full || k === "cleanBoth" || k === "rank") && !!cap && n != null && (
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
                        {versions && <BuildHistory runs={versions} s={s} selected={r} />}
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
        Only the latest run of each build can rank. Open a score for its receipt or pick up to three to compare.
      </p>
    </div>
  );
}
