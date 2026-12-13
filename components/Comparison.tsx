"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  compareHref,
  deadline,
  display,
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
import { Glyph, Mark, Timing } from "./BoardControls";
import { detail, Track } from "./BoardCharts";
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
export function Comparison({ runs, dataset }: { runs: Run[]; dataset: string }) {
  const params = useSearchParams();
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
  const ready = a && b && !duplicate && !missing;
  const match = ready ? paired(a, b, s) : null;
  const timed: View = { ...s, m: "timed" };
  const score = (r: Run) => value(r, s, runs);
  const perf = profile(s) === "shared" || profile(s) === "solo";
  const title = s.m === "timed" ? "On-time pilot" : label(s) + (perf ? " · " + waitScope(s) : "");
  const wait = (r: Run) => (waits(r, s).length ? Math.max(...waits(r, s)) + " ms" : "Unknown");
  const update = (next: string[], patch: Partial<View> = {}) => {
    const p = new URLSearchParams(query({ ...s, pins: next.filter(Boolean).join(","), ...patch }));
    next.forEach((id, i) => {
      if (id) p.set(keys[i], id);
    });
    window.history.replaceState(null, "", "/compare?" + p);
  };
  const options = runs.map((r) => (
    <option key={r.run_id} value={r.run_id}>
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
  const metrics: [string, (r: Run) => string][] = [
    [label(timed), (r) => display(value(r, timed, runs), timed)],
    ["Passed later", (r) => String(outcomes(r, s)?.late ?? "—")],
    [
      "No full pass",
      (r) => {
        const t = outcomes(r, s);
        return t ? String(t.total - t.met - t.late) : "—";
      },
    ],
    ["Partial", (r) => String(outcomes(r, s)?.partial ?? "—")],
    ["Failed", (r) => String(outcomes(r, s)?.failed ?? "—")],
    [
      "Ungraded",
      (r) => {
        const t = outcomes(r, s);
        return t ? String(t.total - t.graded) : "—";
      },
    ],
    ["Graded · all tasks", (r) => (totals(r, s)?.graded ?? "—") + " / 109"],
    ["Warnings · all tasks", (r) => String(totals(r, s)?.warnings ?? "—")],
    ["Tool grade · published", (r) => (r.metrics.tool_eval_hard_score?.[s.mode] ?? "—") + "%"],
    [
      "Tool points · exact",
      (r) => {
        const t = totals(r, s);
        return t ? t.earned + "/" + 2 * t.graded + " · " + t.points.toFixed(2) + "%" : "—";
      },
    ],
    ...(["c1", "adv", "ttft", "c4", "c8", "passes", "balanced", "cold", "replay"] as const).map((m) => {
      const view: View = { ...s, m, corpus: "both" };
      return [
        label(view) + (m === "c4" || m === "c8" ? " · est. both" : ""),
        (r: Run) => display(value(r, view, runs), view),
      ] as [string, (r: Run) => string];
    }),
    ["Prompt tokens", (r) => String(r.evidence?.prompt_tokens ?? "—")],
    [
      "Long prompt prefill",
      (r) => (r.metrics.prefill_32k_toks == null ? "—" : r.metrics.prefill_32k_toks + " tok/s"),
    ],
  ];
  if (s.m !== "timed") metrics.unshift(["Selected · " + title, (r) => display(score(r), s)]);
  if (perf) metrics.unshift(["Max repeat p50 · " + waitScope(s), wait]);
  const table = (rows: typeof fields) => {
    const visible = rows.filter(
      ([, get]) => !diffsOnly || new Set(rs.map(get)).size > 1 || rs.some((r) => !get(r)),
    );
    if (!visible.length) return <p>No differences in these fields.</p>;
    return (
      <div className="rb-card rb-scroll" role="region" tabIndex={0} aria-label={rows[0][0] + " comparison"}>
        <table className="rb-table cases">
          <thead>
            <tr>
              <th>Measure</th>
              {rs.map((r) => (
                <th key={r.run_id}>
                  <Link className="rb-link" href={detail(r, s)}>
                    {ref(r)} {name(r)}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(([title, get]) => (
              <tr key={title}>
                <th scope="row">
                  {title}
                  {rows === fields && (
                    <small>
                      {rs.some((r) => !get(r))
                        ? "Unknown"
                        : new Set(rs.map(get)).size === 1
                          ? "Match"
                          : "Different"}
                    </small>
                  )}
                </th>
                {rs.map((r) => (
                  <td key={r.run_id}>{get(r) || "Unknown"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  const difference = (r: Run) => {
    if (r === a) return "Baseline";
    const current = score(r),
      first = score(a);
    if (current == null || first == null) return "Difference unavailable";
    if (current === first) return "Same result";
    const up = current > first;
    const magnitude = Number(Math.abs(current - first).toFixed(3));
    const unit = low(s)
      ? up
        ? "ms slower"
        : "ms faster"
      : s.m === "timed"
        ? up
          ? "more tasks"
          : "fewer tasks"
        : (profile(s) === "tools" ? "percentage points" : profile(s) === "custom" ? "index points" : "tok/s") +
          (up ? " higher" : " lower");
    return magnitude + " " + unit + " than " + ref(a);
  };
  const md = [
    "### ReceiptBench · " + title + " · " + deadline(s) + " · " + setName[s.set] + " · " + modeName(s),
    ["Measure", ...rs.map((r) => ref(r) + " " + name(r))].join(" | "),
    ["---", ...rs.map(() => "---")].join(" | "),
    ["Difference", ...rs.map(difference)].join(" | "),
    ...metrics.map(([n, get]) => [n, ...rs.map(get)].join(" | ")),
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
  return (
    <article className="rb rb-stack rb-home">
      <div className="rb-row spread">
        <h1>Compare receipts</h1>
        <Link className="rb-link" href={"/?" + query(s)}>
          Back to results
        </Link>
      </div>
      <p>Choose two or three setups. Each column follows the same deadline and task set.</p>
      <div className="rb-selects">
        {keys.map((key, i) => (
          <label key={key}>
            Receipt {key.toUpperCase()} {i === 2 ? " · optional" : ""}
            <select
              className="rb-input"
              value={selections[i]?.run_id ?? ""}
              onChange={(e) => update(ids.map((id, j) => (j === i ? e.target.value : id)))}
            >
              <option value="">Choose a receipt</option>
              {options}
            </select>
          </label>
        ))}
      </div>
      {runs.length < 2 ? (
        <p>
          There are fewer than two ranked runs.{" "}
          <Link href="/submit" className="rb-link">
            Submit a run
          </Link>
        </p>
      ) : !ready ? (
        <div role="status" className="rb-row">
          {missing
            ? "A selected receipt is unavailable. Choose a replacement."
            : duplicate
              ? "Choose distinct receipts."
              : "Pick another receipt or start with a pair."}
          <button
            className="rb-btn"
            onClick={() => update([a ?? runs[0], runs.find((r) => r !== (a ?? runs[0]))!].map((r) => r.run_id))}
          >
            Compare a pair
          </button>
        </div>
      ) : (
        <>
          <Timing s={s} change={(v) => update(ids, v)} />
          <div className="rb-row spread">
            <div className="rb-row">
              <h2>{title}</h2>
              <Link className="rb-link" href="/standard#on-time">
                How it works
              </Link>
            </div>
            <div className="rb-row">
              <button
                className="rb-btn"
                disabled={!selections[0] || !selections[1]}
                onClick={() => update([ids[1], ids[0], ids[2]])}
              >
                <Mark k="swap" />
                Swap A/B
              </button>
              <Share
                s={s}
                runs={rs}
                score={score}
                rank={() => null}
                dataset={dataset}
                path={compareHref(rs, { ...s, q: "", ids: "" })}
              />
              <CopyButton label="Copy Markdown" text={md} />
            </div>
          </div>
          {outside.length > 0 && (
            <p className="rb-small">
              Outside the leaderboard filters ·{" "}
              {outside.map((r) => ref(r) + " (" + reasons(r, s).join(", ") + ")").join(" · ")}
            </p>
          )}
          <div className="rb-selects">
            {rs.map((r) => {
              const t = outcomes(r, s),
                n = score(r);
              return (
                <section key={r.run_id} className="rb-card rb-pad rb-stack">
                  <h3 className="rb-row">
                    <Glyph r={r} />
                    <Link className="rb-link" href={detail(r, s)}>
                      {ref(r)} {name(r)}
                    </Link>
                  </h3>
                  <small>
                    {rig(r)} · {r.quant} · {r.model_revision.slice(0, 9)}
                  </small>
                  <h2>
                    {display(n, s)}
                    {s.m === "timed" ? " · " + deadline(s) : ""}
                  </h2>
                  {perf && (
                    <div>
                      Max repeat p50 · {wait(r)} {s.wait ? " · limit " + s.wait + " ms" : ""}
                    </div>
                  )}
                  {s.m !== "timed" && (
                    <small>
                      On-time pilot · {display(value(r, timed, runs), timed)} · {deadline(s)}
                    </small>
                  )}
                  <Track {...{ r, s }} />
                  <div>{t ? t.warnings + " warnings · " + t.graded + " graded" : "No timing evidence"}</div>
                  <strong>{difference(r)}</strong>
                </section>
              );
            })}
          </div>
          <p className="rb-note">
            {note} · One trial per task. These differences cannot isolate the effect of any one change.
          </p>
          {match && (
            <section className="rb-card rb-pad rb-stack">
              <h2>Which tasks made the difference?</h2>
              <p>
                Only {ref(a)} passed {match.onlyA} by the deadline. Both passed {match.both}. Only {ref(b)} passed{" "}
                {match.onlyB}.
              </p>
              <details>
                <summary>
                  Matched tool points · {ref(a)} vs. {ref(b)}
                </summary>
                <p>
                  Across {match.n} tasks graded on both receipts, {ref(b)} scored higher on {match.higher}, the
                  same on {match.same} and lower on {match.lower}.
                </p>
                <p className="rb-small">
                  Difference across the full suite on shared cases · {match.delta.toFixed(2)} percentage points.
                  The central 95% of paired resamples runs from {match.lo.toFixed(2)} to {match.hi.toFixed(2)}{" "}
                  points. We resample case pairs with replacement. This measures sensitivity to the task mix.
                  Related tasks may move together. It cannot establish repeatability.
                </p>
              </details>
            </section>
          )}
          <div className="rb-card rb-pad">
            <CaseList rs={rs} s={s} />
          </div>
          <label>
            <input type="checkbox" checked={diffsOnly} onChange={(e) => setDiffsOnly(e.target.checked)} /> Show
            only differences and unknowns in the tables
          </label>
          {table(metrics)}
          <details>
            <summary>Compare hardware, revisions and software</summary>
            {table(fields)}
          </details>
        </>
      )}
    </article>
  );
}
