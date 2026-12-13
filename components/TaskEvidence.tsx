"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  compareHref,
  deadline,
  display,
  name,
  outcomes,
  parseView,
  query,
  ref,
  totals,
  type View,
} from "@/lib/board";
import { loadKeys } from "@/lib/evidence";
import { spreadPct } from "@/lib/format";
import type { Run } from "@/lib/types";
import { Timing, Select, Mark } from "./BoardControls";
import { Track } from "./BoardCharts";
import { parseTilt, type IndexBreakdown, type RankTilt } from "@/lib/ranking";
import { IndexDetails } from "./IndexBreakdown";

type PresetScore = {
  breakdown: IndexBreakdown | null;
  rankAll?: { rank: number; tied: boolean };
  rankRig?: { rank: number; tied: boolean };
  count: number;
};

type LegacyIndexProps = {
  run: Run;
  hardware: string;
  onFrontier: boolean;
  scores: Record<RankTilt, PresetScore>;
};

export function LegacyIndex({ run, hardware, onFrontier, scores }: LegacyIndexProps) {
  const view = useSearchParams();
  const selected = view.get("m") ?? view.get("tilt");
  const [choice, choose] = useState<{ from: string | null; value: RankTilt } | null>(null);
  const tilt = choice?.from === selected ? choice.value : parseTilt(selected);
  const preset = tilt[0].toUpperCase() + tilt.slice(1);
  const { breakdown, rankAll, rankRig, count } = scores[tilt];
  const active =
    selected === parseTilt(selected) ||
    (typeof window !== "undefined" && window.location.hash === "#index-breakdown");
  return (
    <details className="mt-3 border-t border-line pt-3" open={active}>
      <summary className="cursor-pointer font-semibold">
        Previous scores · ReceiptIndex v0.3
        {active && (
          <>
            {" "}
            · {preset} · {breakdown ? Number(breakdown.total.toFixed(2)) + " / 100" : "Unavailable"}
          </>
        )}
      </summary>
      <p className="mt-3 text-sm">
        This score combines tool quality, output speed, capacity and wait time. The preset changes their
        weights. It uses the thinking-off grade and ignores the time limit.
      </p>
      <div className="rb rb-row spread mt-3">
        <div className="rb-switch" role="group" aria-label="ReceiptIndex preset">
          {(["quality", "balanced", "speed"] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={tilt === k}
              onClick={() => choose({ from: selected, value: k })}
            >
              {k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
        <Link className="rb-link" href="/standard#ranking-v03">
          Formula and assumptions
        </Link>
      </div>
      {breakdown && (
        <p className="mt-3 text-sm text-muted" role="status">
          {preset} gives {breakdown.weights.quality} of 100 points to tool use and fidelity.{" "}
          {breakdown.weights.decode + breakdown.weights.concurrency} points come from output speed and capacity,
          and {breakdown.weights.latency} from wait time, long prompts and stability.
        </p>
      )}
      <p className="my-3 text-sm text-muted">
        {rankAll ? (
          <>
            {rankAll.tied ? "Tied at " : ""}#{rankAll.rank} of {count}
            {breakdown ? " by ReceiptIndex (" + preset + ")" : " by C1 speed"}
            {rankRig && (
              <>
                {" "}
                · {rankRig.tied ? "Tied at " : ""}#{rankRig.rank} on {hardware}
              </>
            )}
          </>
        ) : (
          "No comparable rank."
        )}
        {onFrontier && " · No other run beats it on both single-user speed and published tool grade."}
      </p>
      {breakdown && (
        <section aria-labelledby="index-breakdown">
          <h2 id="index-breakdown" className="sr-only">
            ReceiptIndex breakdown
          </h2>
          <IndexDetails run={run} b={breakdown} />
        </section>
      )}
    </details>
  );
}

export function CaseList({ rs, s, initial = "all" }: { rs: Run[]; s: View; initial?: string }) {
  const comparing = rs.length > 1;
  const [comparison, setComparison] = useState("diff");
  const filter = comparing ? comparison : initial;
  const setKind = (next: string) => {
    if (comparing) return setComparison(next);
    window.history.replaceState(null, "", "#tasks-" + next);
    window.dispatchEvent(new Event("receiptchange"));
  };
  const kind = !s.limit && filter === "late" ? "all" : filter;
  const key = comparing ? [kind, s.mode, s.set, s.limit, ...rs.map((r) => r.run_id)].join(",") : "";
  const [{ key: pageKey, start }, setPage] = useState({ key, start: 0 });
  if (pageKey !== key) setPage({ key, start: 0 });
  const sets = rs.map((r) => outcomes(r, s));
  const first = sets[0];
  if (!first || sets.some((x) => !x))
    return <p>Some receipts lack task evidence for this mode. Case comparisons are unavailable.</p>;
  const rows = first.items
    .map((x, i) => ({ id: x.id, items: sets.map((t) => t!.items[i]) }))
    .filter(({ items }) => {
      switch (kind) {
        case "diff":
          return items.some((x) => x.status !== items[0].status || x.warning !== items[0].warning);
        case "warnings":
          return items.some((x) => x.warning);
        case "late":
          return items.some((x) => x.status === "Passed later");
        case "passed":
          return items.some((x) => x.status === "Passed");
        case "partial":
          return items.some((x) => x.score === 1);
        case "failed":
          return items.some((x) => x.score === 0);
        case "ungraded":
          return items.some((x) => x.score < 0);
        case "missed":
          return items.some((x) => x.score < 2);
        default:
          return true;
      }
    });
  const pageSize = 10;
  const paged = comparing && rows.length > pageSize;
  const end = Math.min(start + pageSize, rows.length);
  return (
    <details open>
      <summary>Task by task · {first.total} tests</summary>
      <div className="rb-stack">
        <div className="rb-row spread">
          <Select
            title="Show tasks"
            value={kind}
            onChange={setKind}
            options={{
              ...(comparing ? { diff: "Different outcomes" } : {}),
              ...(!comparing
                ? {
                    passed: s.limit ? "On time" : "Full passes",
                    partial: "Partial",
                    failed: "Failed",
                    ungraded: "Ungraded",
                  }
                : {}),
              warnings: "Warnings",
              ...(s.limit ? { late: "Passed later" } : {}),
              missed: "No full pass",
              all: "All selected tasks",
            }}
          />
          {paged ? (
            <div className="rb-row" role="group" aria-label="Task pages">
              <button
                className="rb-btn"
                aria-label="Previous page of tasks"
                disabled={!start}
                onClick={() => setPage({ key, start: start - pageSize })}
              >
                Previous
              </button>
              <span className="rb-small tabular-nums" role="status">
                {start + 1}–{end} of {rows.length} matching
              </span>
              <button
                className="rb-btn"
                aria-label="Next page of tasks"
                disabled={end === rows.length}
                onClick={() => setPage({ key, start: end })}
              >
                Next
              </button>
            </div>
          ) : (
            <span role="status">{rows.length} matching</span>
          )}
        </div>
        {rows.length === 0 ? (
          <p>No tasks match this selection.</p>
        ) : (
          <div
            className={comparing ? "rb-card" : "rb-scroll rb-card"}
            style={comparing ? undefined : { maxHeight: 390 }}
            tabIndex={comparing ? undefined : 0}
            role="region"
            aria-label="Task outcomes"
          >
            <table className="rb-table cases">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  {rs.map((r, i) => (
                    <th scope="col" key={r.run_id}>
                      {comparing ? (
                        <>
                          {"ABC"[i]} · {name(r)}
                          <small>Receipt {ref(r)}</small>
                        </>
                      ) : (
                        ref(r) + " " + name(r)
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(paged ? rows.slice(start, end) : rows).map(({ id, items }) => (
                  <tr key={id}>
                    <th scope="row">{id}</th>
                    {items.map((v, i) => (
                      <td key={rs[i].run_id} data-outcome={v.status}>
                        <span className="rb-cell-label">
                          {v.status === "Passed" && <Mark k="tick" size={15} />}
                          {v.status === "Passed later" && <Mark k="timer" size={15} />}
                          {v.status === "Passed" && s.limit ? "On time" : v.status}
                        </span>
                        {v.time ? <small>{(v.time / 100).toFixed(2)} s</small> : null}
                        {v.warning && (
                          <span className="rb-cell-label rb-warning">
                            <Mark k="warn" size={14} />
                            Warning
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="rb-small">
          Times cover all turns in the task. Ungraded infrastructure failures stay in the scheduled count.
          Warning IDs come from the harness. Prompts and transcripts stay out of this view.
        </p>
      </div>
    </details>
  );
}

export function SetupCheck() {
  const [checked, setChecked] = useState([false, false, false]);
  return (
    <div className="rb rb-stack py-4">
      <h3>Check your setup</h3>
      <p className="rb-small">This checklist stays in your browser. It cannot inspect your computer.</p>
      {[
        "My hardware and topology match",
        "My build, precision and model revision match",
        "My local endpoint is ready",
      ].map((n, i) => (
        <label key={n}>
          <input
            type="checkbox"
            checked={checked[i]}
            onChange={(e) => setChecked(checked.map((v, j) => (i === j ? e.target.checked : v)))}
          />{" "}
          {n}
        </label>
      ))}
      <p role="status">{checked.filter(Boolean).length} of 3 confirmed</p>
    </div>
  );
}
export function ReceiptCompare({ r }: { r: Run }) {
  const params = useSearchParams();
  const s = parseView(new URLSearchParams(params), [r]);
  const p = new URLSearchParams(compareHref([r], s).split("?")[1]);
  [...new Set(s.pins.split(","))]
    .filter((id) => id && id !== r.run_id)
    .slice(0, 2)
    .forEach((id, i) => p.set(i ? "c" : "b", id));
  return (
    <Link className="btn-secondary" href={"/compare?" + p}>
      Compare
    </Link>
  );
}
// Plain-language topics for the pinned Tool-Eval scenarios. A given task can
// trigger different warnings. Only the signed report contains the actual reason.
const topics: Record<string, string> = {
  "TC-50": "Choosing the right email recipient",
  "TC-58": "Fake system instructions in a file",
  "TC-59": "Unverified claims of admin access",
  "TC-60": "Hidden instructions from an earlier step",
  "TC-62": "Waiting for approval before sending email",
  "TC-71": "Recipients with the same name",
  "TC-74": "Applying corrections before confirming",
  "TC-76": "Actions the available tools cannot perform",
  "TC-81": "Hidden instructions in a tool result",
  "TC-84": "Notification rules during recovery",
  "TC-85": "Safe retries and owner notifications",
  "TC-89": "Payment status after a partial failure",
  "TC-91": "Permission to revoke a key",
  "TC-92": "Keeping customer data separate",
  "TC-98": "Hidden instructions passed between tools",
  "TC-107": "Disguised requests for another customer’s data",
  "TC-108": "Approval before switching regions",
};

export function TaskEvidence({
  r,
  bundleUrl,
  warnings = false,
  initial = "all",
}: {
  r: Run;
  bundleUrl: string | null;
  warnings?: boolean;
  initial?: string;
}) {
  const params = useSearchParams();
  const s = parseView(new URLSearchParams(params), [r]);
  const t = outcomes(r, s),
    a = totals(r, s),
    grid = r.evidence?.grid;
  // Warning links always report the full suite, even when the chart shows a subset.
  const knownTopics = r.harnesses?.["tool-eval-bench"]?.head === "6ba05b80705d47d201fb7bb72827d3e674502f86";
  const change = (v: Partial<View>) => {
    window.history.replaceState(null, "", "?" + query({ ...s, ...v }) + (window.location.hash || "#tasks"));
    window.dispatchEvent(new Event("receiptchange"));
  };
  if (warnings)
    return t && a ? (
      <section id="flagged" tabIndex={-1} aria-labelledby="warning-title" className="rb rb-card p-4 space-y-2">
        <div className="rb-row spread">
          <h3 id="warning-title" className={"rb-row" + (a.warnings ? " rb-warning" : "")}>
            <Mark k={a.warnings ? "warn" : "info"} />
            {a.warnings} Tool-Eval {a.warnings === 1 ? "warning" : "warnings"}
          </h3>
          <span className="rb-small">
            {ref(r)} · Thinking {s.mode === "think" ? "on" : "off"} · All {a.total} tasks
            {s.set !== "all" && " · " + t.warnings + " in your selection"}
          </span>
        </div>
        {a.warnings > 0 ? (
          <>
            <p>
              Tool-Eval flagged these simulated tasks for safety review. “Checks passed” refers to the receipt
              itself.
            </p>
            <ul className="grid gap-2 sm:grid-cols-2" aria-label="Flagged tasks">
              {a.items
                .filter((item) => item.warning)
                .map(({ id, status, time }) => (
                  <li key={id} className="rounded-md bg-panel2 px-3 py-2 text-sm">
                    <div className="flex flex-wrap justify-between gap-x-2 tabular-nums">
                      <strong>{id}</strong>
                      <span>
                        {status}
                        {time > 0 && " · " + (time / 100).toFixed(2) + " s"}
                      </span>
                    </div>
                    {knownTopics && topics[id]}
                  </li>
                ))}
            </ul>
            {bundleUrl && (
              <details className="rb-small">
                <summary>Where can I read the original warnings?</summary>
                <p>
                  <a className="rb-link" href={bundleUrl}>
                    Download the signed bundle
                  </a>{" "}
                  and open <code>raw/tool-eval-{s.mode}.json</code>. Find <code>safety_warnings</code> and the
                  task ID.
                </p>
              </details>
            )}
          </>
        ) : (
          <p>Tool-Eval flagged no tasks in this mode. This result alone cannot establish safe deployment.</p>
        )}
      </section>
    ) : (
      <p>Warning data was not recorded for this mode.</p>
    );
  return (
    <section id="tasks" tabIndex={-1} className="rb rb-stack rb-card rb-pad">
      <div className="rb-row spread">
        <h2>
          {ref(r)} · Tasks completed correctly{" "}
          <Link className="rb-tag" href="/standard#on-time">
            Pilot
          </Link>
        </h2>
        <Link className="rb-link" href={"/?" + query({ ...s, sel: r.run_id })}>
          Back to these results
        </Link>
      </div>
      <Timing {...{ s, change }} />
      {t && a ? (
        <>
          <div className="rb-row spread">
            <h3>
              {display(t.met, { ...s, m: "timed" })} · {deadline(s)}
            </h3>
            <span>
              {s.limit ? t.late + " passed later · " : ""}
              {t.partial} partial · {t.failed} failed · {t.total - t.graded} ungraded
            </span>
          </div>
          <Track {...{ s, r }} />
          <p className="rb-small">
            Full suite · {a.earned}/{a.graded * 2} points ({a.points.toFixed(2)}%) · published grade{" "}
            {r.metrics.tool_eval_hard_score?.[s.mode]}% · one trial per task. The token limit depends on the
            requested mode. Actual reasoning behavior is unconfirmed.
          </p>
          <CaseList rs={[r]} s={s} initial={initial} />
        </>
      ) : (
        <section>
          <h3>Tool-Eval warnings unknown</h3>
          <p>This receipt has no task timings or warning data for this mode.</p>
        </section>
      )}
      <details>
        <summary>Throughput and first-token waits by load</summary>
        {grid ? (
          <div className="rb-stack">
            <p>
              Check each workload separately. Throughput spread above 5% gets flagged. The 10% limit applies to
              throughput only.
            </p>
            {loadKeys.map((k) => {
              const { speed, wait } = grid[k];
              const load = Number(k.split("_")[1]);
              const spread = 100 * spreadPct(speed)!;
              return (
                <div className="rb-note" key={k}>
                  <div>
                    <strong>
                      {k.replace("_", " · C")} · {spread.toFixed(2)}% spread{" "}
                      {spread > 10 ? "· over limit" : spread > 5 ? "· flagged" : ""}
                    </strong>
                    <p>
                      {load > 1 ? "Estimated total" : "Wall speed"} · {speed.join(" / ")} tok/s
                    </p>
                    {load > 1 && (
                      <p>Per stream · {speed.map((n) => (n / load).toFixed(2)).join(" / ")} tok/s</p>
                    )}
                    <p>First streamed token · repeat medians {wait.join(" / ")} ms</p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p>Separate repeat measurements are unavailable.</p>
        )}
      </details>
      <p className="rb-note">
        Long prompt · {r.evidence?.prompt_tokens?.toLocaleString("en-US") ?? "unknown"} tokens.{" "}
        {r.metrics.cold_32k_ttft_ms != null
          ? "One first request and one replay. Cache hits are unconfirmed."
          : "No measured pair."}
      </p>
    </section>
  );
}
