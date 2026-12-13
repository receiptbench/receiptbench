"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  compareHref,
  deadline,
  label,
  modeName,
  low,
  name,
  outcomes,
  paired,
  parseView,
  query,
  reasons,
  ref,
  rig,
  setName,
  totals,
  value,
  waits,
  waitScope,
  profile,
  type View,
} from "@/lib/board";
import { engineFullLabel } from "@/lib/hardware";
import { resolveFidelity } from "@/lib/fidelity";
import { LEVELS } from "@/lib/levels";
import type { Run } from "@/lib/types";
import { CopyButton } from "./CopyButton";
import { compareReadings, sharedPasses, type Direction, type Reading } from "@/lib/comparison";
import { Glyph, Mark, Timing, RunSource, taskCount, seconds } from "./BoardControls";
import { detail } from "./BoardCharts";
import { Share } from "./BoardShare";
import { CaseList } from "./TaskEvidence";

const fields: [string, (r: Run) => string | null | undefined][] = [
  ["Hardware", rig],
  ["Topology", (r) => [r.hardware.parallelism, r.hardware.interconnect].filter(Boolean).join(" ")],
  ["Repository", (r) => r.model_repo],
  ["Revision", (r) => r.model_revision],
  ["Quantization", (r) => r.quant],
  ["Fidelity", (r) => resolveFidelity(r).tier],
  ["Engine", (r) => engineFullLabel(r.software.engine, r.software.engine_version)],
  ["Context", (r) => r.context_window?.toLocaleString("en-US")],
  ["Speculative decoding", (r) => r.software.spec_decoding],
  ["Stack digest", (r) => r.software.stack_hash],
  ["SparkLab revision", (r) => r.harnesses?.sparklab?.head],
  ["Tool-Eval revision", (r) => r.harnesses?.["tool-eval-bench"]?.head],
  ["Contributor", (r) => r.submitter],
  ["Validation", (r) => LEVELS[r.cert_level].label],
];
type Row = {
  title: string;
  values: Reading[];
  text: string[];
  direction?: Direction;
  hint?: string;
  warning?: boolean;
};

function ResultsTable({
  rows,
  rs,
  s,
  title,
  differences = false,
  setup = false,
  deltas,
}: {
  rows: Row[];
  rs: Run[];
  s: View;
  title: string;
  differences?: boolean;
  setup?: boolean;
  deltas?: string[];
}) {
  const visible = rows.filter((row) => !differences || !compareReadings(row.values).same);
  if (!visible.length) return <p className="rb-small">Every field in this section matches.</p>;
  return (
    <div className="rb-card rb-matrix">
      <table aria-label={title} role="table" data-runs={rs.length}>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              {title}
            </th>
            {rs.map((r) => (
              <th role="columnheader" scope="col" key={r.run_id}>
                <Link className="rb-link" href={detail(r, s)}>
                  <Glyph r={r} />
                  <span>
                    {ref(r)} <span>{name(r)}</span>
                  </span>
                </Link>
                <small>
                  {rig(r)}
                  {r.example && " · Example"}
                </small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {visible.map(({ title, values, text, direction, hint, warning }, index) => {
            const { same, different, leaders, incomplete } = compareReadings(values, direction);
            const label = same ? "Same" : different ? "Different" : "Incomplete";
            const arrow = direction === "higher" ? "up" : "desc";
            return (
              <tr role="row" key={title} data-setup={setup ? label : undefined} data-key={!!deltas && !index}>
                <th role="rowheader" scope="row">
                  <span>{title}</span>
                  {direction && (
                    <small>
                      <Mark k={arrow} size={14} />
                      {direction === "higher" ? "Higher is better" : "Lower is better"}
                    </small>
                  )}
                  {hint && <small>{hint}</small>}
                  {setup && (
                    <small className="rb-variation">
                      <Mark k={same ? "tick" : different ? "compare" : "info"} size={14} />
                      {label}
                      {incomplete && different ? " · incomplete" : ""}
                    </small>
                  )}
                </th>
                {rs.map((r, i) => {
                  const leading = leaders.includes(i) && !same;
                  const flagged = warning && Number(values[i]) > 0;
                  return (
                    <td role="cell" key={r.run_id} data-leading={leading} data-flagged={!!flagged}>
                      {values[i] == null ? (
                        <span className="rb-small">{setup ? "Not reported" : "Not measured"}</span>
                      ) : (
                        <>
                          <span className="rb-reading">{text[i]}</span>
                          {leading && (
                            <span className="rb-cell-label">
                              <Mark k="tick" size={15} />
                              {leaders.length > 1 ? "Tied" : direction === "higher" ? "Highest" : "Lowest"}
                            </span>
                          )}
                          {same && direction && <span className="rb-cell-label">Same</span>}
                          {flagged && (
                            <span className="rb-warning rb-cell-label">
                              <Mark k="warn" size={15} />
                              <Link
                                className="rb-warning-link"
                                aria-label={"Review warnings for " + ref(r)}
                                href={detail(r, { ...s, set: "all" }) + "#tasks"}
                              >
                                Review
                              </Link>
                            </span>
                          )}
                          {index === 0 && deltas && <small>{deltas[i]}</small>}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function numberRow(
  title: string,
  values: (number | null)[],
  direction?: Direction,
  unit = "",
  hint?: string,
): Row {
  const text = values.map((x) => (x == null ? "Not measured" : Number(x.toFixed(2)) + unit));
  // If two unequal results round to the same label, show the reported precision.
  const precise = text.map((v, i) =>
    text.some((t, j) => v === t && values[i] !== values[j]) ? values[i] + unit : v,
  );
  return { title, values, text: precise, direction, hint };
}

export function Comparison({ runs, dataset }: { runs: Run[]; dataset: string }) {
  const params = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [diffsOnly, setDiffsOnly] = useState(false);
  const s = parseView(new URLSearchParams(params), runs);
  if (!params.has("hw")) s.hw = "all";
  const keys = ["a", "b", "c"];
  const ids = keys.map((k) => params.get(k) || "");
  const selections = ids.map((id) => runs.find((r) => r.run_id === id));
  const rs = selections.filter((r): r is Run => !!r);
  const [a, b] = rs;
  const duplicate = new Set(rs).size !== rs.length;
  const missing = ids.some((id, i) => id && !selections[i]);
  const ready = !!selections[0] && !!selections[1] && !duplicate && !missing;
  const match = ready ? paired(a, b, s) : null;
  const score = (r: Run) => value(r, s, runs);
  const perf = profile(s) === "shared" || profile(s) === "solo";
  const title = s.m === "timed" ? "On-time pilot" : label(s) + (perf ? " · " + waitScope(s) : "");
  const update = (next: string[], patch: Partial<View> = {}) => {
    const p = new URLSearchParams(query({ ...s, pins: next.filter(Boolean).join(","), ...patch }));
    next.forEach((id, i) => {
      if (id) p.set(keys[i], id);
    });
    window.history.replaceState(null, "", "/compare?" + p);
  };
  const options = runs.map((r) => (
    <option key={r.run_id} value={r.run_id}>
      {r.example && "Example · "}
      {ref(r)} · {name(r)} · {r.quant} · {rig(r)}
    </option>
  ));
  const outside = rs.filter((r) => reasons(r, s).length);
  const parity = fields.slice(0, -2);
  const unknown = parity.filter(([, get]) => rs.some((r) => !get(r))).map(([k]) => k.toLowerCase());
  const differences = parity
    .filter(([, get]) => new Set(rs.map(get).filter(Boolean)).size > 1)
    .map(([k]) => k.toLowerCase());
  const note = [
    differences.length ? "Different · " + differences.join(", ") : "",
    unknown.length ? "Unknown · " + unknown.join(", ") : "",
    !differences.length && !unknown.length ? "Declared setup fields match." : "",
  ]
    .filter(Boolean)
    .join(". ");
  const setupRows: Row[] = fields.map(([title, get]) => {
    const values = rs.map((r) => get(r) || null);
    return { title, values, text: values.map((x) => x ?? "Not reported") };
  });
  const selected = rs.map((r) => outcomes(r, s));
  const all = rs.map((r) => totals(r, s));
  const matches = sharedPasses(selected);
  const mixed = new Set(rs.map(rig)).size > 1;
  const correct = (limit: boolean) =>
    numberRow(
      limit ? "Correct within " + deadline(s) : "Correct with no time limit",
      selected.map((t) => (t ? t.met + (limit ? 0 : t.late) : null)),
      "higher",
      " / " + taskCount(s),
    );
  const primary =
    s.m === "timed"
      ? correct(!!s.limit)
      : numberRow(
          title,
          rs.map(score),
          low(s) ? "lower" : "higher",
          low(s) ? " ms" : profile(s) === "tools" ? "%" : profile(s) === "custom" ? " / 100" : " tok/s",
          profile(s) === "tools"
            ? "All 109 tasks"
            : profile(s) === "custom"
              ? "Uses thinking off"
              : undefined,
        );
  const summary = compareReadings(primary.values, primary.direction);
  const leader = summary.leaders.length === 1 ? rs[summary.leaders[0]] : null;
  const overview = [
    primary,
    ...(s.m === "timed" ? [] : [correct(!!s.limit)]),
    ...(s.limit ? [correct(false)] : []),
    ...(s.set === "hard"
      ? []
      : [
          numberRow(
            "Hard tasks correct",
            rs.map((r) => outcomes(r, { ...s, set: "hard", limit: 0 })?.met ?? null),
            "higher",
            " / 40",
            "Tool use · no time limit",
          ),
        ]),
    ...(s.m === "ttft"
      ? []
      : [
          numberRow(
            "Wait for first output",
            rs.map((r) => r.metrics.ttft_ms_p50 ?? null),
            "lower",
            " ms",
            "Milliseconds · one user",
          ),
        ]),
    {
      ...numberRow(
        "Tool warnings",
        all.map((t) => t?.warnings ?? null),
        undefined,
        "",
        "All 109 tasks",
      ),
      warning: true,
    },
  ];
  const tasks = [
    ...(s.limit
      ? [
          numberRow(
            "Correct but late",
            selected.map((t) => t?.late ?? null),
          ),
        ]
      : []),
    numberRow(
      "No full pass",
      selected.map((t) => (t ? t.total - t.met - t.late : null)),
    ),
    numberRow(
      "Partial credit",
      selected.map((t) => t?.partial ?? null),
    ),
    numberRow(
      "Failed",
      selected.map((t) => t?.failed ?? null),
    ),
    numberRow(
      "Ungraded",
      selected.map((t) => (t ? t.total - t.graded : null)),
    ),
    ...(matches
      ? [
          numberRow(
            "Only this run passed",
            matches.exclusive,
            undefined,
            "",
            s.limit ? "Within " + deadline(s) : "No time limit",
          ),
        ]
      : []),
  ];
  const toolPoints = numberRow(
    "Exact tool score",
    all.map((t) => t?.points ?? null),
    "higher",
    "%",
  );
  toolPoints.text = all.map((t, i) =>
    t ? toolPoints.text[i] + " (" + t.earned + "/" + 2 * t.graded + ")" : "Not measured",
  );
  const grades = [
    numberRow(
      "Tasks graded",
      all.map((t) => t?.graded ?? null),
      undefined,
      " / 109",
    ),
    numberRow(
      "Published tool grade",
      rs.map((r) => r.metrics.tool_eval_hard_score?.[s.mode] ?? null),
      "higher",
      "%",
    ),
    toolPoints,
    numberRow(
      "Full pass rate",
      all.map((t) => t?.passes ?? null),
      "higher",
      "%",
    ),
    ...(["quality", "balanced", "speed"] as const).map((m) =>
      numberRow(
        "ReceiptIndex · " + m[0].toUpperCase() + m.slice(1),
        rs.map((r) => value(r, { ...s, m }, runs)),
        "higher",
        " / 100",
        "Uses thinking off",
      ),
    ),
  ];
  const speed = [
    ...(perf
      ? [
          numberRow(
            "Slowest repeat median",
            rs.map((r) => {
              const w = waits(r, s);
              return w.length ? Math.max(...w) : null;
            }),
            "lower",
            " ms",
            waitScope(s) + (s.wait ? " · limit " + s.wait + " ms" : ""),
          ),
        ]
      : []),
    ...(["c1", "adv", "c4", "c8", "cold", "replay"] as const).map((m) => {
      const view: View = { ...s, m, corpus: "both" };
      return numberRow(
        label(view),
        rs.map((r) => value(r, view, runs)),
        low(view) ? "lower" : "higher",
        low(view) ? " ms" : " tok/s",
        m === "c4" || m === "c8" ? "Estimated · both prompt sets" : undefined,
      );
    }),
    numberRow(
      "Long prompt length",
      rs.map((r) => r.evidence?.prompt_tokens ?? null),
      undefined,
      " tokens",
    ),
    numberRow(
      "Long prompt prefill",
      rs.map((r) => r.metrics.prefill_32k_toks ?? null),
      "higher",
      " tok/s",
    ),
  ];

  const difference = (r: Run) => {
    if (r === a) return "Baseline for differences";
    const current = score(r),
      first = score(a);
    if (current == null || first == null) return "Difference unavailable";
    if (current === first) return "Same result";
    const up = current > first;
    const magnitude = Number(Math.abs(current - first).toFixed(3)) || "<0.001";
    const unit = low(s)
      ? up
        ? "ms slower"
        : "ms faster"
      : s.m === "timed"
        ? up
          ? magnitude === 1
            ? "more task"
            : "more tasks"
          : magnitude === 1
            ? "fewer task"
            : "fewer tasks"
        : (profile(s) === "tools"
            ? "percentage points"
            : profile(s) === "custom"
              ? "index points"
              : "tok/s") + (up ? " higher" : " lower");
    return magnitude + " " + unit + " than " + ref(a);
  };
  const md = [
    "### ReceiptBench · " + title + " · " + deadline(s) + " · " + setName[s.set] + " · " + modeName(s),
    [
      "Measure",
      ...rs.map((r) => (r.example ? "Example " : "") + ref(r) + " " + name(r) + " · " + rig(r)),
    ].join(" | "),
    ["---", ...rs.map(() => "---")].join(" | "),
    ["Difference", ...rs.map(difference)].join(" | "),
    ...[...overview, ...tasks, ...grades, ...speed].map((row) => {
      const scope = grades.includes(row) && !row.title.startsWith("ReceiptIndex") ? "All 109 tasks" : "";
      return [[row.title, scope, row.hint].filter(Boolean).join(" · "), ...row.text].join(" | ");
    }),
    ...rs.map(
      (r) =>
        "https://receiptbench.dev/run/" +
        r.run_id +
        " · @" +
        r.submitter +
        " · " +
        r.model_repo +
        "@" +
        r.model_revision,
    ),
    "",
    note,
    "Derived from " +
      dataset +
      " · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · https://receiptbench.dev/standard#on-time",
  ].join("\n");
  const editRuns = !ready || editing;
  const leadName = leader && name(leader) + " " + ref(leader);
  const result = summary.incomplete
    ? "Some results are missing. Compare the reported values below."
    : summary.same
      ? "All selected runs have the same result."
      : leader
        ? s.m === "timed"
          ? leadName +
            (s.limit
              ? " leads at " + deadline(s) + " per task."
              : s.set === "hard"
                ? " got the most hard tasks right."
                : " got the most tasks right.")
          : leadName + (low(s) ? " had the shortest wait." : " had the highest result.")
        : summary.leaders.map((i) => ref(rs[i])).join(" and ") + " tied for the top result.";
  const explain =
    s.m === "timed"
      ? "/standard#on-time"
      : profile(s) === "custom"
        ? "/standard#ranking"
        : "/standard#workloads";
  return (
    <article className="rb rb-stack rb-home rb-compare">
      <div className="rb-row spread rb-intro">
        <div>
          <h1>Compare runs</h1>
          {ready && <RunSource runs={rs} dataset={dataset} />}
        </div>
        <div className="rb-row rb-compare-tools">
          <Link className="rb-link" href={"/?" + query(s)}>
            Back to results
          </Link>
          {ready && (
            <button
              className="rb-btn"
              aria-expanded={editRuns}
              aria-controls="rb-run-picker"
              onClick={() => setEditing(!editing)}
            >
              <Mark k="compare" />
              {editing ? "Done" : rs.length === 2 ? "Change or add runs" : "Change runs"}
            </button>
          )}
          {ready && (
            <Share
              s={s}
              runs={rs}
              score={score}
              rank={() => null}
              dataset={dataset}
              path={compareHref(rs, { ...s, q: "", ids: "" })}
            />
          )}
        </div>
      </div>
      <div id="rb-run-picker" hidden={!editRuns}>
        <div className="rb-stack">
          <p>Pick two or three runs. Each number links a model to the exact setup tested.</p>
          <div className="rb-selects">
            {keys.map((key, i) => (
              <label key={key}>
                Run {key.toUpperCase()} {i === 2 ? " · optional" : ""}
                <select
                  className="rb-input"
                  value={selections[i]?.run_id ?? ""}
                  onChange={(e) => {
                    setEditing(true);
                    update(ids.map((id, j) => (j === i ? e.target.value : id)));
                  }}
                >
                  <option value="">Choose a run</option>
                  {options}
                </select>
              </label>
            ))}
          </div>
          {ready && (
            <div className="rb-row">
              <button className="rb-btn" onClick={() => update([ids[1], ids[0], ids[2]])}>
                <Mark k="swap" />
                Swap A/B
              </button>
              <small>Differences are relative to run A ({ref(a)}).</small>
            </div>
          )}
        </div>
      </div>
      {runs.length < 2 ? (
        <p>
          Comparisons need at least two ranked runs.{" "}
          <Link href="/submit" className="rb-link">
            Submit a run
          </Link>
        </p>
      ) : !ready ? (
        <div role="status" className="rb-row">
          {missing
            ? "A selected run is unavailable. Choose a replacement."
            : duplicate
              ? "Pick a different run for each column."
              : "Select runs A and B to compare."}
          {selections[0] && selections[1] && selections[0] !== selections[1] && ids[2] ? (
            <button
              className="rb-btn"
              onClick={() => {
                update(ids.slice(0, 2));
                setEditing(false);
              }}
            >
              Compare A and B
            </button>
          ) : (
            <button
              className="rb-btn"
              onClick={() => {
                const left = a ?? runs[0];
                const right =
                  runs.find((r) => r !== left && rig(r) === rig(left)) ?? runs.find((r) => r !== left)!;
                update([left.run_id, right.run_id]);
                setEditing(false);
              }}
            >
              Compare a pair
            </button>
          )}
        </div>
      ) : (
        <>
          {s.m === "timed" ? (
            <Timing s={s} change={(v) => update(ids, v)} />
          ) : (
            <div>
              <h2>{title}</h2>
              <p className="rb-small">
                {low(s) ? "Lower is faster." : "Higher scores lead."} The time limit applies only to the timed
                task count.
              </p>
              {profile(s) === "custom" && (
                <small>Preset scores always use thinking off. Task settings affect the other results.</small>
              )}
              <details>
                <summary>
                  Task settings · {deadline(s)} · {taskCount(s)} tasks · {modeName(s)}
                </summary>
                <Timing s={s} change={(v) => update(ids, v)} />
              </details>
            </div>
          )}
          <section className="rb-stack rb-main-results" aria-labelledby="rb-conclusion">
            <div className="rb-row spread">
              <h2 id="rb-conclusion" aria-live="polite">
                {result}
              </h2>
              <Link className="rb-link" href={explain}>
                {s.m === "timed" ? "How the pilot works" : "How it works"}
              </Link>
            </div>
            {(mixed || outside.length > 0) && (
              <p className="rb-context">
                <Mark k="info" size={16} />
                <span>
                  {mixed && (
                    <>
                      <strong>Different hardware.</strong> Results reflect the whole setup.{" "}
                    </>
                  )}
                  {outside.length > 0 && (
                    <>
                      Outside your leaderboard filters ·{" "}
                      {outside.map((r) => ref(r) + " (" + reasons(r, s).join(", ") + ")").join(" · ")}
                    </>
                  )}
                </span>
              </p>
            )}
            <ResultsTable title="Key results" rs={rs} s={s} rows={overview} deltas={rs.map(difference)} />
            <p className="rb-small rb-comparison-key">
              <span>
                <Mark k="tick" size={16} /> Strongest value in each row
              </span>
              <span>
                <Mark k="warn" size={16} /> Tool warnings flag behavior for review
              </span>
              <span>
                One trial per task. Changing the time limit leaves grades and speed measurements unchanged.
              </span>
            </p>
          </section>
          <div className="rb-row spread">
            <h2>Explore the details</h2>
            <CopyButton label="Copy Markdown" text={md} />
          </div>
          <label className="rb-row rb-difference-filter">
            <input type="checkbox" checked={diffsOnly} onChange={(e) => setDiffsOnly(e.target.checked)} />
            Hide matching rows in the score and setup tables
          </label>
          <div className="rb-folds">
            <details>
              <summary>
                Task results · {taskCount(s)} tasks · {deadline(s)}
              </summary>
              {matches && (
                <p>
                  The runs shared {matches.common} correct results{" "}
                  {s.limit ? "within " + seconds(s) + " each" : "without a time limit"}. “Only this run
                  passed” counts tasks that every other run missed.
                </p>
              )}
              <ResultsTable title="Task outcomes" rs={rs} s={s} rows={tasks} differences={diffsOnly} />
              <small>Tasks without a full pass include partial answers, failures and ungraded tasks.</small>
            </details>
            <CaseList rs={rs} s={s} />
            <details>
              <summary>Tool scores and ReceiptIndex · all 109 tasks</summary>
              <p>
                Two points for a correct answer, one for partial credit. Grades use scored tasks. The full
                pass rate includes all scheduled tasks.
              </p>
              <ResultsTable title="Scores" rs={rs} s={s} rows={grades} differences={diffsOnly} />
              {match && (
                <details>
                  <summary>
                    Matched tool points · {ref(a)} vs. {ref(b)} only
                  </summary>
                  <p>
                    Across {match.n} tasks graded on both runs, {ref(b)} scored higher on {match.higher}, the
                    same on {match.same} and lower on {match.lower}.
                  </p>
                  <p className="rb-small">
                    Across shared cases, {ref(b)} minus {ref(a)} is {match.delta.toFixed(2)} percentage
                    points. The central 95% of paired resamples runs from {match.lo.toFixed(2)} to{" "}
                    {match.hi.toFixed(2)} points. Resampling task pairs with replacement measures sensitivity
                    to the task mix. Related tasks can move together. This cannot establish repeatability.
                  </p>
                </details>
              )}
            </details>
            <details>
              <summary>Generation speed and wait times</summary>
              <p>
                Speed is measured in tokens per second (tok/s). Waits measure time to the first output in
                milliseconds (ms), which may include reasoning. Long prompts have one observed pair per run.
              </p>
              <ResultsTable title="Performance" rs={rs} s={s} rows={speed} differences={diffsOnly} />
            </details>
            <details>
              <summary>Hardware, software and model versions</summary>
              <p>
                Differences describe how each setup was built. A change in the result cannot be attributed to
                any one setting.
              </p>
              <ResultsTable title="Setup" rs={rs} s={s} rows={setupRows} differences={diffsOnly} setup />
            </details>
          </div>
        </>
      )}
    </article>
  );
}
