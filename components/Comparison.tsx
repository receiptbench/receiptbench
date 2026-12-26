"use client";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  buildLabel,
  cleanPasses,
  compareHref,
  corpusName,
  deadline,
  label,
  methodHref,
  modeName,
  low,
  modelFamily,
  name,
  runTitle,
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
  publicReceiptPath,
  type View,
} from "@/lib/board";
import { hardwareKey } from "@/lib/hardware";
import { day } from "@/lib/format";
import { formatV08Pending, markdownCell } from "@/lib/share";
import { resolveFidelity } from "@/lib/fidelity";
import { LEVELS } from "@/lib/levels";
import { resolveDivision } from "@/lib/divisions";
import { indexMax, indexParts, indexPending, isV08Index, isV08Score, partScore, provisionalIndex, type V08Score, V08_BASELINE } from "@/lib/receipt-index";
import type { Run } from "@/lib/types";
import { CopyButton } from "./CopyButton";
import { compareReadings, sharedPasses, type Direction, type Reading } from "@/lib/comparison";
import { Mark, Timing, RunSource, ScoringVersion, taskCount, seconds } from "./BoardControls";
import { RunPicker, column } from "./RunPicker";
import { detail } from "./BoardCharts";
import { Share } from "./BoardShare";
import { CaseList } from "./TaskEvidence";
import { useViewFragment } from "./ViewNavigation";

const inventory = (r: Run) => {
  const key = hardwareKey(r);
  return key.startsWith("unknown:") ? null : key;
};
const fields: [string, (r: Run) => string | null | undefined][] = [
  ["Model", name],
  ["Hardware", inventory],
  ["Topology", (r) => [r.hardware.parallelism, r.hardware.interconnect].filter(Boolean).join(" ")],
  ["Cable", (r) => r.hardware.cable],
  ["Driver / CUDA", (r) => r.hardware.driver_cuda],
  ["Start state", (r) => r.hardware.start_state],
  ["Repository", (r) => r.model_repo],
  ["Revision", (r) => r.model_revision],
  ["Quantization", (r) => r.quant],
  [
    "Fidelity",
    (r) => {
      const { tier, inferred } = resolveFidelity(r);
      return tier + (inferred ? " (inferred)" : "");
    },
  ],
  ["Engine", buildLabel],
  ["Context", (r) => r.context_window?.toLocaleString("en-US")],
  ["Speculative decoding", (r) => r.software.spec_decoding],
  ["Stack digest", (r) => r.software.stack_hash],
  ["ReceiptBench CLI", (r) => r.cli_version],
  ["SparkLab revision", (r) => r.harnesses?.sparklab?.head],
  ["Tool-Eval revision", (r) => r.harnesses?.["tool-eval-bench"]?.head],
];
const provenance: typeof fields = [
  ["Contributor", (r) => "@" + r.submitter],
  ["Submitted", (r) => day(r.submitted_at)],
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

type Group = {
  id: string;
  title: string;
  hint?: string;
  rows: Row[];
  setup?: boolean;
};

function ResultsGroup({
  group: { id, title, hint, rows, setup },
  rs,
  s,
  primary,
  differences,
  deltas,
}: {
  group: Group;
  rs: Run[];
  s: View;
  primary: Row;
  differences: boolean;
  deltas: string[];
}) {
  const visible = rows.filter(
    (row) => !differences || row === primary || row.warning || !compareReadings(row.values).same,
  );
  return (
    <tbody role="rowgroup" id={id} aria-label={title}>
      {id !== "results" && (
        <tr role="row" className="rb-group-title">
          <th role="rowheader" scope="rowgroup" colSpan={rs.length + 1}>
            {title}
            <small>{visible.length ? hint : "All values match"}</small>
          </th>
        </tr>
      )}
      {visible.map((row) => {
        const { title, values, text, direction, hint, warning } = row;
        const { same, different, leaders, incomplete } = compareReadings(values, direction);
        const label = same ? "Same" : different ? "Different" : "Incomplete";
        const arrow = direction === "higher" ? "up" : "desc";
        return (
          <tr role="row" key={title} data-setup={setup ? label : undefined} data-key={row === primary}>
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
              const leading = !incomplete && !same && leaders.includes(i);
              const flagged = warning && Number(values[i]) > 0;
              return (
                <td role="cell" key={r.run_id} data-leading={leading} data-flagged={!!flagged}>
                  {values[i] == null ? (
                    <span className="rb-small">{text[i]}</span>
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
                            aria-label={"Review warnings for " + column(i) + " · " + runTitle(r)}
                            href={detail(r, s) + "#warnings"}
                          >
                            Review
                          </Link>
                        </span>
                      )}
                      {row === primary && <small>{deltas[i]}</small>}
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        );
      })}
    </tbody>
  );
}

function numberRow(
  title: string,
  values: (number | null)[],
  direction?: Direction,
  unit = "",
  hint?: string,
  format = (x: number) => String(Number(x.toFixed(2))),
): Row {
  const text = values.map((x) => (x == null ? "Not measured" : format(x) + unit));
  // If two unequal results round to the same label, show the reported precision.
  const precise = text.map((v, i) =>
    text.some((t, j) => v === t && values[i] !== values[j]) ? values[i] + unit : v,
  );
  return { title, values, text: precise, direction, hint };
}

export function Comparison({ runs, dataset }: { runs: Run[]; dataset: string }) {
  const params = useSearchParams();
  const [slot, setSlot] = useState<number | null>(null);
  const [diffsOnly, setDiffsOnly] = useState(false);
  const s = parseView(new URLSearchParams(params), runs);
  if (!params.has("hw")) s.hw = "all";
  const keys = ["a", "b", "c"];
  const ids = keys.map((k) => params.get(k) || "");
  const selections = ids.map((id) => runs.find((r) => r.run_id === id));
  const rs = selections.filter((r): r is Run => !!r);
  // A direct comparison URL may contain columns without a corresponding pin list.
  s.pins = [...new Set(rs.map((r) => r.run_id))].join(",");
  const [a, b] = rs;
  const duplicate = new Set(rs).size !== rs.length;
  const missing = ids.some((id, i) => id && !selections[i]);
  const ready = !!selections[0] && !!selections[1] && !duplicate && !missing;
  const fragment = useViewFragment();
  const section = ["index", "tasks", "scores", "performance", "setup", "evidence"].includes(fragment) ? fragment : "";
  if (section) s.full = true;
  useLayoutEffect(() => {
    if (ready && section) document.getElementById(section)?.scrollIntoView({ block: "start" });
  }, [ready, section]);
  const headers = useRef<HTMLTableSectionElement>(null);
  const changedSlot = useRef<number | null>(null);
  useLayoutEffect(() => {
    // The second choice replaces the initial picker. Its original trigger no longer exists.
    if (changedSlot.current === null) return;
    headers.current?.querySelectorAll<HTMLButtonElement>(".rb-change-run")[changedSlot.current]?.focus();
    changedSlot.current = null;
  }, [params]);
  const match = ready ? paired(a, b, s) : null;
  const score = (r: Run) => value(r, s, runs);
  const perf = profile(s) === "shared" || profile(s) === "solo";
  const scope = profile(s) === "shared" ? " · " + corpusName[s.corpus] : perf ? " · One user" : "";
  const title = s.m === "timed" ? "On-time pilot" : label(s) + scope;
  const update = (next: string[], patch: Partial<View> = {}) => {
    const p = new URLSearchParams(query({ ...s, pins: next.filter(Boolean).join(","), ...patch }));
    next.forEach((id, i) => {
      if (id) p.set(keys[i], id);
    });
    window.history.replaceState(null, "", "/compare?" + p);
    window.dispatchEvent(new Event("receiptchange"));
  };
  // Label the selected recipes consistently, independent of unselected runs.
  const recipe = (r: Run) => {
    const similar = rs.filter(other => other !== r && name(other) === name(r) && other.quant === r.quant);
    if (!similar.length) return r.quant;
    if (similar.every(other => buildLabel(other) !== buildLabel(r))) return buildLabel(r);
    const revision = r.model_revision.slice(0, 8);
    return r.quant + " · " + (similar.some(other => other.model_revision.startsWith(revision)) ? ref(r) : "rev " + revision);
  };
  const changeRun = (id: string) => {
    if (slot === null) return;
    changedSlot.current = slot;
    update(ids.map((current, i) => (i === slot ? id : current === id ? ids[slot] : current)));
  };
  const identify = (r: Run) => column(rs.indexOf(r)) + " · " + runTitle(r);
  const outside = rs.filter((r) => reasons(r, s).length);
  const parity = fields.filter(([, get]) => get === inventory || rs.some(get));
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
  const setupRows: Row[] = [
    ...[...parity, ...provenance].map(([title, get]) => {
      const values = rs.map((r) => get(r) || null);
      const text = get === inventory
        ? rs.map((r, i) => values[i] ? rig(r) : rig(r) + " · Incomplete inventory")
        : values.map((x) => x ?? "Not reported");
      return { title, values, text };
    }),
    {
      title: "Routing division",
      values: rs.map((r) => resolveDivision(r).meta.label),
      text: rs.map((r) => resolveDivision(r).meta.label),
      hint: "Label only; adds no score bonus or penalty",
    },
  ];
  const selected = rs.map((r) => outcomes(r, s));
  const all = rs.map((r) => totals(r, s));
  const matches = sharedPasses(selected);
  const hardware = compareReadings(rs.map(inventory));
  const indexes = rs.map(r => provisionalIndex(r, s.indexVersion));
  const maximum = indexMax(s.indexVersion);
  const pending = indexPending(s.indexVersion);
  const v08 = isV08Index(s.indexVersion);
  const v08Scores = indexes.filter((idx): idx is V08Score => idx !== null && isV08Score(idx));
  const v08Modes = new Set(v08Scores.map(sc => sc.mode));
  const v08ModeLabel = v08Modes.size === 0
    ? "Both thinking modes required"
    : v08Modes.size > 1
      ? "Mixed thinking modes"
      : v08Modes.has("dual") ? "Both thinking modes" : "Thinking off only";
  const v08Maxes = v08Scores.map(sc => sc.measuredMax);
  const v08SharedMax = v08Maxes.length > 0 && v08Maxes.every(m => m === v08Maxes[0]) ? v08Maxes[0] : null;
  const v08PendingList = v08SharedMax == null ? [] : formatV08Pending(v08Scores[0]);
  const v08MeasuredLabel = v08Scores.length === 0
    ? V08_BASELINE
    : v08SharedMax != null
      ? `${v08SharedMax}/100 measured${v08PendingList.length ? ` (${v08PendingList.join(", ")})` : ""}`
      : "Measured denominators differ across runs";
  const anyCapped = v08Scores.some(sc => sc.capApplied);
  const baseIndexTotal = numberRow(
    label({ ...s, m: "index" }),
    indexes.map((index) => index?.total ?? null),
    "higher",
    " / " + maximum,
    v08
      ? `${v08ModeLabel} · ${v08MeasuredLabel}${anyCapped ? " · cap 75 applied (5+ warnings in one mode)" : ""}`
      : pending ? `Thinking off · ${pending} long-prompt points pending` : "Thinking off",
    (x) => x.toFixed(2),
  );
  const indexTotal: Row = anyCapped
    ? {
        ...baseIndexTotal,
        text: baseIndexTotal.text.map((t, i) => {
          const idx = indexes[i];
          return idx && isV08Score(idx) && idx.capApplied ? `${t} (cap 75, from ${idx.uncappedTotal.toFixed(2)})` : t;
        }),
      }
    : baseIndexTotal;
  const indexRows: Row[] =
    s.m === "index"
      ? [
          ...indexParts(s.indexVersion).map(({ key, label, max }) => {
            if (v08 && (key === "quality" || key === "smoothness" || key === "speed" || key === "context")) {
              const caps = indexes.map(idx => (idx && isV08Score(idx) ? idx.pillarMax[key] : null));
              const activeCaps = caps.filter((c): c is number => c !== null);
              const sharedCap = activeCaps.length > 0 && activeCaps.every(c => c === activeCaps[0]) ? activeCaps[0] : null;
              if (activeCaps.length > 0 && sharedCap == null) {
                return {
                  ...numberRow(
                    label,
                    indexes.map(() => null),
                    "higher",
                    "",
                    "Measured denominators differ across runs",
                  ),
                  text: indexes.map((idx) => {
                    if (!idx || !isV08Score(idx)) return "Not measured";
                    const cap = idx.pillarMax[key];
                    return cap > 0 ? `${idx[key].toFixed(2)} / ${cap}` : `Pending / ${max}`;
                  }),
                };
              }
              const cap = sharedCap ?? max;
              return numberRow(
                label,
                indexes.map((index) => partScore(index, key)),
                "higher",
                cap > 0 ? " / " + cap : "",
                cap === 0 ? `${max} pts held out of the shared score` : cap < max ? `${max - cap} of ${max} pts pending` : undefined,
              );
            }
            return numberRow(
              label,
              indexes.map((index) => partScore(index, key)),
              "higher",
              " / " + max,
              key === "timing" ? "Faster full passes earn more. No cutoff." : undefined,
            );
          }),
          ...(v08 ? [{
            ...numberRow(
              "Measured subtotal",
              v08SharedMax != null ? indexes.map(idx => (idx && isV08Score(idx) ? idx.raw : null)) : indexes.map(() => null),
              "higher",
              v08SharedMax != null ? ` / ${v08SharedMax}` : "",
              anyCapped ? "Raw observed points before scaling to 100 and safety cap" : "Raw observed points before scaling to 100",
            ),
            ...(v08SharedMax == null ? {
              text: indexes.map(idx => (idx && isV08Score(idx) ? `${idx.raw.toFixed(2)} / ${idx.measuredMax}` : "Not measured")),
            } : {}),
          }] : []),
        ]
      : [];
  const correct = (limit: boolean) =>
    numberRow(
      limit ? "Correct within " + deadline(s) : "Correct with no time limit",
      selected.map((t) => (t ? t.met + (limit ? 0 : t.late) : null)),
      "higher",
      " / " + taskCount(s),
    );
  const primary =
    s.m === "index"
      ? indexTotal
      : s.m === "timed"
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
    ...(s.m === "index" ? [
      numberRow(
        s.limit ? "Clean within " + deadline(s) : "Clean passes",
        rs.map(r => cleanPasses(r, s.limit)?.passed ?? null),
        "higher", " / 109",
        "Full credit without warnings in both thinking modes" + (s.limit ? ", each within the limit." : ".") + " Unscored.",
      ),
    ] : []),
    ...(s.m !== "timed" || s.limit ? [correct(false)] : []),
    ...(s.m === "index" ? [
      numberRow("Chat speed", rs.map(r => r.metrics.c1_draftable_toks ?? null), "higher", " tok/s", "One draftable stream"),
    ] : []),
    ...(s.m !== "timed" && s.limit ? [correct(true)] : []),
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
    ...(s.m === "points" ? [] : [toolPoints]),
    ...(s.m === "passes"
      ? []
      : [
          numberRow(
            "Full pass rate",
            all.map((t) => t?.passes ?? null),
            "higher",
            "%",
          ),
        ]),
    ...(s.m === "index" ? [] : [indexTotal]),
    ...(["quality", "balanced", "speed"] as const)
      .filter((m) => s.m !== m)
      .map((m) =>
        numberRow(
          label({ ...s, m }),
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
    ...(["c1", "adv", "c4", "c8"] as const)
      .filter((m) => !(s.m === "index" && m === "c1") &&
        (m !== s.m || ((m === "c4" || m === "c8") && s.corpus !== "both")))
      .map((m) => {
        const view: View = { ...s, m, corpus: "both" };
        return numberRow(
          label(view),
          rs.map((r) => value(r, view, runs)),
          "higher",
          " tok/s",
          m === "c4" || m === "c8" ? "Estimated · both prompt sets" : undefined,
        );
      }),
  ];
  const longPrompts = [
    ...(["cold", "replay"] as const)
      .filter((m) => m !== s.m)
      .map((m) =>
        numberRow(
          m === "cold" ? "Long prompt first wait" : "Long prompt replay wait",
          rs.map((r) => value(r, { ...s, m }, runs)),
          "lower",
          " ms",
        ),
      ),
    numberRow(
      "Long prompt length",
      rs.map((r) => r.evidence?.prompt_tokens ?? null),
      undefined,
      " tokens",
    ),
    ...(s.m === "prefill" ? [] : [numberRow(
      "Long prompt prefill",
      rs.map((r) => r.metrics.prefill_32k_toks ?? null),
      "higher",
      " tok/s",
    )]),
    numberRow(
      "Replay speedup",
      rs.map((r) => r.metrics.replay_32k_speedup_x ?? null),
      "higher",
      "×",
    ),
  ];
  const hasLong = longPrompts.some((row) => row.values.some((x) => x != null));
  if (hasLong) speed.push(...longPrompts);

  if (s.m === "points") primary.text = toolPoints.text;
  const groups: Group[] = [
    { id: "results", title: "Key results", rows: overview },
    ...(indexRows.length
      ? [{
          id: "index",
          title: "Index points",
          hint: "v" + s.indexVersion + (v08 ? " · " + v08ModeLabel : s.mode === "think" || s.set !== "all" ? " · All 109 tasks · Thinking off" : "") + " · Totals use unrounded points",
          rows: indexRows,
        }]
      : []),
    { id: "tasks", title: "Task totals", hint: setName[s.set] + " · " + deadline(s), rows: tasks },
    { id: "scores", title: "Scores", hint: v08 ? "All 109 tasks · ReceiptIndex v0.8: " + v08ModeLabel : "All 109 tasks · ReceiptIndex uses thinking off", rows: grades },
    {
      id: "performance",
      title: "Speed and wait times",
      hint:
        "tok/s = tokens per second · ms = milliseconds" +
        (hasLong ? "" : " · No additional long-prompt data"),
      rows: speed,
    },
    {
      id: "setup",
      title: "Setup",
      hint: "Hardware, software and submission details",
      rows: setupRows,
      setup: true,
    },
  ];
  const difference = (r: Run) => {
    if (r === a) return "Baseline";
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
    return magnitude + " " + unit + " than A";
  };
  const deltas = rs.map(difference);
  const explain = methodHref(s);
  const md = [
    "### ReceiptBench · " + title,
    "Task settings · " + deadline(s) + " · " + setName[s.set] + " · " + modeName(s),
    "",
    [
      "Measure",
      ...rs.map(
        (r) =>
          (r.example ? "Example " : "") + identify(r) + " · " + r.quant + " · " + rig(r) + " · " + ref(r),
      ),
    ].map(markdownCell).join(" | "),
    ["---", ...rs.map(() => "---")].join(" | "),
    ["Difference", ...deltas].join(" | "),
    ...[...overview, ...indexRows, ...tasks, ...grades, ...speed].map((row) => {
      const scope = indexRows.includes(row)
        ? "ReceiptIndex v" + s.indexVersion + " points"
        : grades.includes(row) && !row.title.startsWith("ReceiptIndex") ? "All 109 tasks" : "";
      return [[row.title, scope, row.hint].filter(Boolean).join(" · "), ...row.text].map(markdownCell).join(" | ");
    }),
    "",
    ...rs.map(
      (r) =>
        "https://receiptbench.dev" + publicReceiptPath(r,s) +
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
      " · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · https://receiptbench.dev" + explain,
  ].join("\n");
  const leadName = leader && identify(leader) +
    (rs.some(r => r !== leader && name(r) === name(leader)) ? " · " + recipe(leader) : "");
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
          : s.m === "index"
            ? column(rs.indexOf(leader)) + " leads overall · " + primary.text[rs.indexOf(leader)]
            : leadName + (low(s) ? " had the shortest wait." : " had the highest result.")
        : summary.leaders.map((i) => identify(rs[i])).join(" and ") + " tied for the top result.";
  return (
    <article className="rb rb-stack rb-home rb-compare">
      <div className="rb-row spread rb-intro">
        <div>
          <h1>Compare runs</h1>
          {ready && <RunSource runs={rs} dataset={dataset} />}
        </div>
        <div className="rb-row rb-compare-tools">
          <Link className="rb-link" href={"/?" + query(s)}>
            <span className="rb-back-label">Back to results</span><span className="rb-back-short">Results</span>
          </Link>
          {ready && (
            <>
              <button className="rb-btn" onClick={() => update([ids[1], ids[0], ids[2]])}>
                <Mark k="swap" /> Swap A/B
              </button>
              {rs.length === 3 ? (
                <button className="rb-btn" onClick={() => update(ids.slice(0, 2))}>
                  <Mark k="close" /> Remove C
                </button>
              ) : (
                runs.length > 2 && (
                  <button className="rb-btn" aria-haspopup="dialog" onClick={() => setSlot(2)}>
                    <Mark k="plus" /> Add run
                  </button>
                )
              )}
            </>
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
      {slot !== null && (
        <RunPicker
          slot={slot}
          runs={runs}
          selections={selections}
          choose={changeRun}
          close={() => setSlot(null)}
        />
      )}
      {!ready && runs.length >= 2 && (
        <div className="rb-selects">
          {keys.map((key, i) => {
            const r = selections[i];
            if (i === 2 && runs.length < 3 && !ids[2]) return null;
            return (
              <button
                className="rb-card rb-pad rb-pick-slot"
                key={key}
                aria-haspopup="dialog"
                onClick={() => setSlot(i)}
              >
                <span>
                  <strong>
                    Run {column(i)} · {r ? runTitle(r) : i === 2 ? "Add a third run" : "Choose a run"}
                  </strong>
                  <small>
                    {r
                      ? [buildLabel(r), r.quant, rig(r), "@" + r.submitter, ref(r)].join(" · ")
                      : i === 2
                        ? "Optional"
                        : "Search by model or setup"}
                  </small>
                </span>
                <Mark k={r ? "down" : "plus"} />
              </button>
            );
          })}
        </div>
      )}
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
                  runs.find((r) => r !== left && hardwareKey(r) === hardwareKey(left)) ?? runs.find((r) => r !== left)!;
                update([left.run_id, right.run_id]);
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
            <div className="rb-compare-settings">
              {s.m !== "index" && <>
                <h2>{title}</h2>
                <p className="rb-small">
                  {profile(s) === "custom"
                    ? "The previous scoring method uses a 100-point scale."
                    : (low(s) ? "Lower is faster." : "Higher scores lead.") + " The time limit applies only to the timed task count."}
                </p>
              </>}
              {s.m === "index" && (
                <div className="rb-row spread rb-small">
                  <span>{label(s)}</span>
                  <ScoringVersion version={s.indexVersion} onChange={indexVersion => update(ids, { indexVersion })} />
                </div>
              )}
              <details>
                <summary>
                  Task settings · {deadline(s)} · {taskCount(s)} tasks · Thinking {s.mode === "think" ? "on" : "off"}
                </summary>
                {profile(s) === "custom" && (
                  <p className="rb-small">
                    {v08 ? `ReceiptIndex v0.8: ${v08ModeLabel}.` : "This ReceiptIndex version uses thinking off."} Task settings affect the task results only.
                    {s.m === "index" && (v08
                      ? ` ${v08MeasuredLabel}.`
                      : ` Scores are out of ${maximum}${pending ? " with " + pending + " long-prompt points pending" : ""}.`)}
                  </p>
                )}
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
            {(!hardware.same || outside.length > 0) && (
              <p className="rb-context">
                <Mark k="info" size={16} />
                <span>
                  {!hardware.same && (
                    <>
                      <strong>{hardware.different ? "Different hardware." : "GPU inventory incomplete."}</strong> Results reflect the whole setup.{" "}
                    </>
                  )}
                  {outside.length > 0 && (
                    <>
                      Outside your leaderboard filters ·{" "}
                      {outside.map((r) => identify(r) + " (" + reasons(r, s).join(", ") + ")").join(" · ")}
                    </>
                  )}
                </span>
              </p>
            )}
            <div className="rb-row spread">
              <button className="rb-btn" aria-expanded={s.full}
                aria-label={s.full ? "Key results only" : "All metrics, setup and tasks"}
                onClick={() => update(ids, { full: !s.full })}>
                <Mark k={s.full ? "down" : "right"} />
                {s.full ? "Key results only" : "All metrics"}
              </button>
              {s.full && <nav className="rb-row rb-skip" aria-label="Comparison sections">
                {groups.slice(1).map((group) => (
                  <a key={group.id} href={"#" + group.id} className="rb-link">
                    {group.id === "performance" ? "Speed" : group.title}
                  </a>
                ))}
                <a href="#evidence" className="rb-link">
                  Task list
                </a>
              </nav>}
              <label className="rb-row rb-difference-filter">
                <input type="checkbox" checked={diffsOnly} onChange={(e) => setDiffsOnly(e.target.checked)} />
                Hide matches
              </label>
            </div>
            <div className="rb-card rb-matrix">
              <table aria-label="Run comparison" role="table" data-runs={rs.length}>
                <thead role="rowgroup" ref={headers}>
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Key results
                      <small>Select a model to change it</small>
                    </th>
                    {rs.map((r, i) => (
                      <th role="columnheader" scope="col" key={i}>
                        <button
                          className="rb-change-run"
                          aria-haspopup="dialog"
                          title={"Change " + identify(r) + " · " + r.quant + " · " + rig(r)}
                          onClick={() => setSlot(i)}
                        >
                          <span>
                            <span className="sr-only">Change run </span>
                            <b>{column(i)}</b>
                            <span className="rb-full-name">{runTitle(r)}</span>
                            <span className="rb-short-name">{
                              rs.some(other => modelFamily(other) === modelFamily(r) && name(other) !== name(r))
                                ? runTitle(r) : runTitle(r, modelFamily(r))
                            }</span>
                            <Mark k="down" size={15} />
                          </span>
                          <small className="rb-full-name">
                            {recipe(r)}
                            <span className="rb-header-rig"> · {rig(r)}</span>
                          </small>
                          <small className="rb-short-name">
                            {recipe(r)}
                            {!hardware.same && " · " + rig(r)}
                          </small>
                        </button>
                        <Link className="rb-link" href={detail(r, s)}>
                          {r.example && "Example · "}{r.latest_run_id ? "Earlier · " : "View "}{ref(r)}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                {(s.full ? groups : groups.slice(0, 1)).map((group) => (
                  <ResultsGroup
                    key={group.id}
                    {...{ group, rs, s, primary }}
                    differences={diffsOnly}
                    deltas={deltas}
                  />
                ))}
              </table>
            </div>
            <div className="rb-row spread">
              <p className="rb-small rb-comparison-key">
                <span>
                  <Mark k="tick" size={16} /> Best reported value in a row
                </span>
                <span>
                  <Mark k="warn" size={16} /> Tool warnings need review
                </span>
              </p>
              <CopyButton label="Copy all metrics as Markdown" text={md} />
              <a href="#rb-conclusion" className="rb-link">
                Back to key results
              </a>
            </div>
          </section>
          {s.full && <section className="rb-stack" id="evidence" aria-label="Task evidence">
            {matches && (
              <p>
                All selected runs passed {matches.common} of {taskCount(s)} tasks in common{" "}
                {s.limit ? "within " + seconds(s) + " each" : "without a time limit"}. “Only this run passed”
                counts tasks that every other run missed.
              </p>
            )}
            <CaseList rs={rs} s={s} />
            {match && (
              <div className="rb-card rb-pad rb-stack">
                <h2>Matched tool points · A and B only</h2>
                <p>
                  Across the full suite, both runs received a grade on {match.n} tasks. Without a time limit,
                  B scored higher than A on {match.higher}, the same on {match.same} and lower on{" "}
                  {match.lower}.
                </p>
                <p className="rb-small">
                  B minus A is {match.delta.toFixed(2)} percentage points. The central 95% of paired resamples
                  runs from {match.lo.toFixed(2)} to {match.hi.toFixed(2)} points. Resampling task pairs with
                  replacement measures sensitivity to the task mix. Related tasks can move together. This
                  cannot establish repeatability.
                </p>
              </div>
            )}
            <p className="rb-small">
              Each task has one trial. Two points for a correct answer, one for partial credit. Tool grades
              use scored tasks. The full pass rate counts every scheduled task. Changing the time limit leaves
              grades and speed measurements unchanged. First output can include reasoning. Some runs report
              a single pair of long-prompt waits. These waits cannot establish comprehension.
              Setup differences can affect the entire result.
            </p>
          </section>}
        </>
      )}
    </article>
  );
}
