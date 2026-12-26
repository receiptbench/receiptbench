"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { livePins, outcomes, parseView, publicReceiptPath, query, ref, type View } from "@/lib/board";
import { highlights, type Peer, type Summary } from "@/lib/highlights";
import { indexMax, indexMethod, indexPending, isV08Index, isV08Score, maxDeviationPct } from "@/lib/receipt-index";
import { SITE } from "@/lib/site";
import { isRanked } from "@/lib/levels";
import { useActiveView, useViewFragment } from "./ViewNavigation";
import type { Run } from "@/lib/types";
import { Bundle2Badges } from "./Badge";
import { CopyButton } from "./CopyButton";
import { Breakdown, Tags, Limit, ScoredTasks } from "./RunSummary";
import { TaskEvidence } from "./TaskEvidence";
import { ScoringVersion, Select, type Controls } from "./BoardControls";

type Props = {
  r: Run;
  peers: Peer[];
  options: Record<string, string>;
  bundleUrl: string | null;
  setup: ReactNode;
  evidence: ReactNode;
  legacy: ReactNode;
  validation: ReactNode;
};
const tabs = ["overview", "tasks", "warnings", "setup", "evidence"] as const;
const states = {
  Passed: ["✓", "passed"],
  "Passed later": ["+", "late"],
  Partial: ["½", "partial"],
  Failed: ["×", "failed"],
  Ungraded: ["–", "ungraded"],
};
function useReceiptFragment() {
  const fragment = useViewFragment();
  // Older unranked links pointed directly to the form inside the Setup section.
  return fragment === "run-setup" ? "setup" : fragment;
}

export function ReceiptNav({ r, options }: { r: Run; options: Props["options"] }) {
  const params = useSearchParams(),
    router = useRouter();
  const s = parseView(new URLSearchParams(params), [r]);
  if (r.latest_run_id) s.history = true;
  s.pins = livePins(s.pins, Object.keys(options)).join(",");
  useActiveView(isRanked(r.cert_level) ? "/run/" + r.run_id : null, query(s));
  const section = useReceiptFragment();
  const safeSection =
    /^(overview|evidence|setup|warnings|tasks(-(all|failed|passed|partial|late|ungraded|missed|warnings))?)$/.test(
      section,
    )
      ? "#" + section
      : "";

  return (
    <nav className="rb rb-row spread" aria-label="Receipt navigation">
      <span>
        <Link className="rb-link" href={"/?" + query({ ...s, sel: r.run_id })}>
          ← Leaderboard
        </Link>{" "}
        / Receipt {ref(r)}
      </span>
      <div className="rb-row">
        <Select
          title="Switch runs"
          value=""
          options={{ "": "Switch runs", ...options }}
          onChange={(id) => {
            if (id)
              router.push("/run/" + encodeURIComponent(id) + "?" + query({ ...s, sel: id }) + location.hash);
          }}
        />
        <CopyButton text={SITE.url + publicReceiptPath(r,s) + safeSection} label="Copy link" />
      </div>
    </nav>
  );
}

function TaskMap({ r, s, change }: { r: Run } & Controls) {
  const t = outcomes(r, { ...s, set: "all" });
  const groups = t ? [t.items.slice(0, 69), t.items.slice(69)] : [];
  const taskLink = (s.set === "all" ? "" : "?" + query({ ...s, set: "all" })) + "#tasks-";
  return (
    <section className="run-panel task-panel">
      <div className="rb-row spread">
        <h2>Tool tasks</h2>
        <Limit {...{ s, change }} />
      </div>
      {t ? (
        <>
          <p className="rb-small">
            <strong className="result-best">
              {t.met} {s.limit ? "on time" : "passed"}
            </strong>{" "}
            · {t.met + t.late} correct overall · Thinking {s.mode === "think" ? "on" : "off"}
          </p>
          {groups.map((group, i) => {
            const passed = group.filter(x => x.score === 2).length;
            return (
              <div className="task-total" key={i}>
                <div className="rb-row spread">
                  <strong>{i ? "Hard" : "Core"} tasks</strong>
                  <b>{passed} / {group.length} passed</b>
                </div>
                <span className="result-bar" aria-hidden="true">
                  <i style={{ width: 100 * passed / group.length + "%" }} />
                </span>
              </div>
            );
          })}
          <details>
            <summary>Task map · {t.total} results</summary>
            {groups.map((group, i) => (
              <div key={i}>
                <small>{i ? "Hard" : "Core"} tasks</small>
                <div className="task-map" data-hard={!!i} aria-hidden="true">
                  {group.map((x) => {
                    const [symbol, key] = states[x.status as keyof typeof states];
                    return (
                      <span
                        key={x.id}
                        data-state={key}
                        title={x.id + " · " + x.status + " · " + (x.time / 100).toFixed(2) + " s"}
                      >
                        {symbol}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </details>
          <div className="task-legend">
            {Object.entries(states).map(([status, [icon, key]]) => {
              const n = t.items.filter((x) => x.status === status).length;
              if ((!s.limit && key === "late") || (!n && key === "ungraded")) return null;
              return (
                <a href={taskLink + key} key={key} data-state={key}>
                  {icon} {n} {key === "passed" && s.limit ? "On time" : status}
                </a>
              );
            })}
          </div>
          <div className="rb-row spread task-footer">
            <a className={t.warnings ? "rb-warning" : ""} href="#warnings">
              {!!t.warnings && "⚠ "}
              {t.warnings} Tool-Eval {t.warnings === 1 ? "warning" : "warnings"}
            </a>
            <a href={taskLink + "all"} className="rb-link">
              All {t.total} tasks →
            </a>
          </div>
        </>
      ) : (
        <p>No task evidence recorded for this mode.</p>
      )}
    </section>
  );
}

function Measurements({ r }: { r: Run }) {
  const deviation = maxDeviationPct(r.evidence?.grid);
  const m = r.metrics,
    tokens = r.evidence?.prompt_tokens;
  const measured = m.prefill_32k_toks != null,
    cold = m.cold_32k_ttft_ms;
  const rates = [
    ["Single chat decode", "One draftable stream", m.c1_draftable_toks],
    ["8 chats decode", "Total across eight streams", m.c8_agg_toks],
    [
      "Cold 32K prefill",
      measured
        ? [
            tokens ? tokens.toLocaleString("en-US") + " input tokens" : "Token count unavailable",
            cold != null ? (cold / 1000).toFixed(2) + " s to first token" : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "No cold prompt measurement",
      m.prefill_32k_toks,
    ],
  ] as const;
  const params = [
    [
      "Decode",
      [
        ["Temperature", "1.0"],
        ["Top p", "0.95"],
        ["Max tokens", "512"],
      ],
    ],
    [
      "Tool-Eval",
      [
        ["Temperature", "0"],
        ["Seed", "42"],
        ["Max turns", "8"],
      ],
    ],
    [
      "Cold prefill & replay",
      measured
        ? [
            ["Temperature", "0"],
            ["Max tokens", "12"],
            ["Streaming", "On"],
          ]
        : null,
    ],
  ] as const;
  return (
    <>
      <section className="run-panel speed-panel">
        <h2>Decode &amp; prefill</h2>
        {rates.map(([label, hint, n]) => (
          <div className="rb-row spread rate" key={label}>
            <div>
              <strong>{label}</strong>
              <small>{hint}</small>
            </div>
            {n != null ? (
              <b>
                {n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}{" "}
                <small>tok/s</small>
              </b>
            ) : (
              <small>Not recorded</small>
            )}
          </div>
        ))}
        <div className="rb-row spread">
          <span>Median first token · {m.ttft_ms_p50 != null ? m.ttft_ms_p50 + " ms" : "—"}</span>
          <span>Max deviation from mean · {deviation == null ? "—" : deviation.toFixed(1) + "%"}</span>
        </div>
      </section>
      <section className="run-panel sampler-panel">
        <h2>Sampler settings</h2>
        {params.map(([title, fields]) => (
          <div key={title}>
            <strong>{title}</strong>
            {fields ? (
              <dl>
                {fields.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <small> Not recorded</small>
            )}
          </div>
        ))}
        <small>Benchmark settings · ReceiptIndex v0.8 uses both thinking modes; earlier versions use thinking off.</small>
      </section>
    </>
  );
}
function Strip({ s, data }: { s: View; data: Summary }) {
  const v08Cap = data.index && isV08Score(data.index) && data.index.capApplied ? data.index : null;
  const labels = [
    ["rank", "Overall", "/ " + indexMax(s.indexVersion)],
    ["correct", "Accuracy", "/ 109"],
    ["solo", "Chat speed", "tok/s"],
    ["hard", "Hard", "/ 40"],
    ["met", s.limit ? "≤ " + s.limit + " s" : "Any time", "/ 109"],
  ] as const;
  return (
    <dl className="run-strip">
      {labels.map(([k, l, u]) => {
        const value = data.metrics[k];
        return (
          <div key={k} data-key={k}>
            <dt>
              {l} <small>{u}</small>
            </dt>
            <dd>
              {data.marks[k] === 0 && <span className="result-best">✓ </span>}
              {value == null ? "—" : value.toFixed(k === "rank" ? 2 : k === "solo" ? 1 : 0)}
              {k === "rank" && v08Cap && (
                <span
                  className="result-cap run-strip-cap"
                  title={`Capped at 75.00 from ${v08Cap.uncappedTotal.toFixed(2)} (5+ warnings in one mode)`}
                >
                  Cap 75
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function ReceiptView({
  r,
  peers,
  bundleUrl,
  setup,
  evidence,
  legacy,
  validation,
}: Omit<Props, "options">) {
  const params = useSearchParams();
  const s = parseView(new URLSearchParams(params), [r]);
  const data = highlights(peers, s)(r);
  const fragment = useReceiptFragment();
  const filter = /^tasks-(all|failed|passed|partial|late|ungraded|missed|warnings)$/.test(fragment)
    ? fragment.slice(6)
    : "";
  const view = filter
    ? "tasks"
    : (tabs.find((k) => k === fragment) ??
      (["metrics", "more", "history", "variance", "heat-soak", "proof-h"].includes(fragment)
        ? "evidence"
        : "overview"));
  useEffect(() => {
    if ((view === "overview" && fragment !== "overview" && fragment !== "index-breakdown") ||
        (view === "tasks" && document.activeElement?.getAttribute("aria-label") === "Show tasks"))
      return;
    const target = document.getElementById("receipt-sections");
    target?.focus({ preventScroll: true });
    (tabs.some((tab) => tab === fragment)
      ? target
      : (document.getElementById(fragment) ?? target)
    )?.scrollIntoView({ block: "start" });
  }, [fragment, view]);
  const change = (patch: Partial<View>) => {
    window.history.replaceState(null, "", "?" + query({ ...s, ...patch }) + location.hash);
    window.dispatchEvent(new Event("receiptchange"));
  };
  const { index, metrics, marks, place, tied, rigCount: count } = data;
  const pending = indexPending(s.indexVersion);
  const v08Index = isV08Index(s.indexVersion);
  const v08Score = index && isV08Score(index) ? index : null;
  return (
    <div className="receipt-view space-y-4">
      <div className="rb rb-stack">
        {r.latest_run_id && (
          <div className="rb-row build-notice">
            Earlier run · outside the current ranking
            <Link className="rb-link" href={"/run/" + r.latest_run_id + "?" + query({
              ...s, sel: r.latest_run_id, history: false, q: "", ids: "",
            })}>View latest run →</Link>
          </div>
        )}
        <div className="rb-row spread run-context">
          <div className="rb-row">
            <span className="rb-small">
              ReceiptIndex v{s.indexVersion} · {v08Index
                ? `${v08Score ? (v08Score.mode === "dual" ? "Both thinking modes" : "Thinking off only") : "Both thinking modes required"}${v08Score ? ` · ${v08Score.raw.toFixed(2)}/${v08Score.measuredMax} measured` : ""}`
                : s.mode === "think"
                  ? "Overall uses thinking off · Task counts use thinking on"
                  : "Thinking off"}
            </span>
            <Tags data={data} />
            <Bundle2Badges run={r} />
          </div>
          <div className="rb-row">
            {place != null && (
              <strong>
                {tied ? "Tied at" : "Rig rank"} #{place} of {count}
              </strong>
            )}
            {data.position != null && (
              <span>
                Same model · #{data.position} of {data.count}
              </span>
            )}
            {marks.met != null && marks.met > 0 && <span>{marks.met} behind the on-time leader</span>}
          </div>
        </div>
        <Strip s={s} data={data} />
        <nav className="run-tabs" id="receipt-sections" tabIndex={-1} aria-label="Receipt sections">
          {tabs.map((key) => (
            <a key={key} aria-current={view === key ? "location" : undefined} href={"#" + key}>
              {key[0].toUpperCase() + key.slice(1)}
              {key === "warnings" && (
                <b className={metrics.warnings == null ? "result-unknown" : metrics.warnings ? "rb-warning" : "result-best"}>
                  {metrics.warnings == null ? <> ?<span className="sr-only"> Unknown</span></> :
                    metrics.warnings ? " " + metrics.warnings : " ✓ 0"}
                </b>
              )}
            </a>
          ))}
        </nav>
      </div>
      {view === "overview" && (
        <>
          <div className="rb run-panels">
            <section className="run-panel index-panel">
              <div className="rb-row spread">
                <div>
                  <h2>ReceiptIndex</h2>
                  <small>
                    v{s.indexVersion}
                    {pending > 0 && " · Provisional"}
                    {v08Score && ` · ${v08Score.measuredMax}/100 measured`}
                  </small>
                </div>
                <strong>
                  {index ? (
                    <>
                      {index.total.toFixed(2)}
                      <small> /{indexMax(s.indexVersion)}</small>
                    </>
                  ) : (
                    "Unscored"
                  )}
                </strong>
              </div>
              {(v08Index || s.mode === "think") && <ScoredTasks index={index} />}
              <Breakdown data={data} run={r} />
              <p className="rb-small">
                {v08Index
                  ? "Missing fields are excluded from the denominator, never scored as zero. "
                  : pending > 0 && `${pending} long-prompt points pending for everyone. `}
                The time filter changes the task count only. Scores use unrounded values.
              </p>
              <div className="rb-row spread">
                <div className="rb-row">
                  <Link href={indexMethod(s.indexVersion)} className="rb-link">How scoring works →</Link>
                  {v08Index && <Link href="/scoring-preview" className="rb-link">Compare v0.7 vs v0.8</Link>}
                </div>
                <ScoringVersion version={s.indexVersion} onChange={indexVersion => change({ indexVersion })} />
              </div>
            </section>
            <TaskMap {...{ r, s, change }} />
            <Measurements r={r} />
          </div>
          {validation}
          {legacy}
        </>
      )}
      {view === "tasks" && <TaskEvidence r={r} bundleUrl={bundleUrl} initial={filter || "all"} />}
      {view === "warnings" && <TaskEvidence r={r} bundleUrl={bundleUrl} warnings />}
      <div id="setup" tabIndex={-1} hidden={view !== "setup"}>{setup}</div>
      <div hidden={view !== "evidence"} className="space-y-4">
        {evidence}
      </div>
    </div>
  );
}
