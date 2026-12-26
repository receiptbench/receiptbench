"use client";
import {
  buildLabel,
  deadline,
  display,
  label,
  measures,
  methodHref,
  modeName,
  runTitle,
  outcomes,
  profile,
  publicReceiptPath,
  query,
  ref,
  rig,
  setName,
  totals,
  waitScope,
  waits,
  type View,
} from "@/lib/board";
import { resolveDivision } from "@/lib/divisions";
import { indexMax, indexParts, indexPending, isTaskIndex, isV08Index, isV08Score, provisionalIndex, type V08Score, V08_BASELINE, V08_BUNDLE1_MAX, V08_PENDING_BUNDLE2, V08_PENDING_LONG_CONTEXT, V08_SAFETY_CAP, V08_WARNING_CAP_THRESHOLD } from "@/lib/receipt-index";
import type { Run } from "@/lib/types";
import { CopyButton } from "./CopyButton";
import { Mark, Pop } from "./BoardControls";

function download(data: string, ext: "json" | "svg") {
  const a = document.createElement("a");
  a.download = "receiptbench." + ext;
  a.href = URL.createObjectURL(new Blob([data], { type: ext === "svg" ? "image/svg+xml" : "application/json" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const xml = (v: string) =>
  v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
type Props = {
  s: View;
  runs: Run[];
  matches?: Run[];
  score: (r: Run) => number | null;
  rank: (r: Run) => number | null;
  dataset: string;
  path?: string;
};
function Export({ s, runs, matches = runs, score, rank, dataset, path }: Props) {
  // A redacted search link needs the full ranking pool. Downloads use the displayed rows.
  const locked = !!s.q;
  // A locked selection must survive a future revision of any chosen build.
  const view = { ...s, q: "", history: locked || s.history, ids: locked ? matches.map((r) => r.run_id).join(",") : s.ids };
  const url = window.location.origin + (path ?? "/?" + query(view));
  const blocked = locked && (!runs.length || view.ids.length > 4000);
  const method = "https://receiptbench.dev" + methodHref(s);
  const index = profile(s) === "custom";
  const maximum = indexMax(s.indexVersion);
  const pending = indexPending(s.indexVersion);
  const v08 = isV08Index(s.indexVersion);
  const breakdowns = s.m === "index" ? runs.map(r => provisionalIndex(r, s.indexVersion)) : runs.map(() => null);
  const v08Scores = breakdowns.filter((b): b is V08Score => b !== null && isV08Score(b));
  const v08ModeSet = new Set(v08Scores.map(b => b.mode));
  const v08Mode: "dual" | "no_think" | "mixed" = v08ModeSet.size > 1
    ? "mixed"
    : v08ModeSet.has("no_think") && !v08ModeSet.has("dual")
      ? "no_think"
      : "dual";
  const v08ModeText = v08Mode === "mixed"
    ? "Mixed thinking modes"
    : v08Mode === "no_think"
      ? "Thinking off only"
      : "Both thinking modes";
  const receiptIndex = s.m === "index"
    ? v08
      ? {
          version: "0.8" as const,
          provisional: v08Scores.length === 0 || v08Scores.some((b) => b.pending > 0),
          mode: v08Mode,
          tasks: 109,
          taskWeights: { core: 1.0, hard: 1.5, denominator: 129 },
          timing: { mode: "no_think", fullPassesOnly: true, graceSeconds: 2, halfCreditSeconds: 17 },
          safetyCap: { thresholdPerMode: V08_WARNING_CAP_THRESHOLD, ceiling: V08_SAFETY_CAP },
          maxPoints: maximum,
          measuredBaseline: V08_BUNDLE1_MAX,
          pending: { total: pending, bundle2Cli040: V08_PENDING_BUNDLE2, longContextParity: V08_PENDING_LONG_CONTEXT },
          parts: indexParts("0.8"),
        }
      : {
          version: s.indexVersion,
          ...(isTaskIndex(s.indexVersion)
            ? { tasks: 109, taskWeights: "equal", timing: { fullPassesOnly: true, graceSeconds: 2, halfCreditSeconds: 17 } }
            : { throughputCurve: s.indexVersion === "0.4" ? "log1p" : "square-root" }),
          provisional: pending > 0,
          mode: "no_think",
          maxPoints: maximum,
          pending: { longPrompts: pending },
          parts: indexParts(s.indexVersion),
        }
    : index
      ? { version: "0.3", preset: s.m, mode: "no_think", maxPoints: 100 }
      : undefined;
  const mixedModes = index && !v08 && s.mode === "think";
  const title = [
    label(s),
    s.m === "timed"
      ? "Pilot · " + setName[s.set] + " · " + deadline(s)
      : profile(s) === "shared"
        ? waitScope(s)
        : "",
    s.m === "index" ? `Out of ${maximum}` : "",
    s.m === "index" && pending > 0
      ? v08 ? V08_BASELINE : `${pending} long-prompt points pending`
      : "",
    v08 && s.m === "index"
      ? v08ModeText
      : mixedModes
        ? "Thinking off for the score · Thinking on for tasks"
        : index
          ? "Thinking off"
          : modeName(s),
  ]
    .filter(Boolean)
    .join(" · ");
  const data = runs.map((r, i) => {
    const t = outcomes(r, s),
      all = totals(r, s);
    const reading = measures(r,s);
    const div = resolveDivision(r);
    return {
      source: "https://receiptbench.dev" + publicReceiptPath(r,s),
      id: r.run_id,
      receipt: ref(r),
      latestRunId: r.latest_run_id ?? r.run_id,
      sha256: r.bundle_sha256,
      submitter: r.submitter,
      hardware: rig(r),
      model: r.model_repo,
      revision: r.model_revision,
      quant: r.quant,
      build: buildLabel(r),
      division: div.meta.label,
      divisionReason: div.reason,
      repeatWaitsMs: profile(s) === "shared" || profile(s) === "solo" ? waits(r, s) : undefined,
      rank: rank(r),
      value: score(r),
      result: display(score(r), s),
      indexBreakdown: s.m === "index" ? breakdowns[i] : undefined,
      overview: s.m === "index" && (s.table || path) ? {
        cleanPassesBothModes: reading.cleanBoth,
        timeLimitSecondsPerMode: s.limit || null,
        correct: reading.correct, hardPasses: reading.hard, withinLimit: reading.met,
        singleChatTokensPerSecond: reading.solo, eightChatsTokensPerSecond: reading.eight,
        firstTokenMs: reading.first, replaySeconds: reading.replay,
      } : undefined,
      warnings: all?.warnings ?? null,
      toolPointsPct: all?.points ?? null,
      tasks: t && {
        met: t.met,
        late: t.late,
        total: t.total,
        graded: t.graded,
        partial: t.partial,
        failed: t.failed,
      },
    };
  });
  function svg() {
    const twoLine = v08 && s.m === "index";
    const offset = twoLine ? 18 : 0;
    const lines = runs
      .map((r, i) => {
        const url = "https://receiptbench.dev" + publicReceiptPath(r,s);
        const row = [
          "Receipt " + ref(r),
          runTitle(r).slice(0, 40),
          rig(r).slice(0, 32),
          display(score(r), s),
          (totals(r, s)?.warnings ?? "?") + " warnings",
        ].join(" · ");
        const overview = data[i].overview;
        const detail = [
          "@" + r.submitter,
          buildLabel(r).slice(0, 55),
          overview && `Clean · both modes · ${deadline(s)} · ${overview.cleanPassesBothModes ?? "—"}/109`,
        ].filter(Boolean).join(" · ");
        return `<a href="${xml(url)}"><text x="25" y="${109 + offset + i * 80}">${xml(row)}</text><text x="25" y="${130 + offset + i * 80}" font-size="14">${xml(detail)}</text><text x="25" y="${149 + offset + i * 80}" font-size="12">${xml(url)}</text></a>`;
      })
      .join("");
    const header = twoLine
      ? `<text x="25" y="34" font-size="20" fill="#91b1ff">${xml(`ReceiptBench · ${label(s)} · Out of ${maximum}`)}</text><text x="25" y="55" font-size="14" fill="#adbbd0">${xml(`${V08_BASELINE} · ${v08ModeText}`)}</text>`
      : `<text x="25" y="38" font-size="${title.length > 90 ? 15 : mixedModes ? 18 : 23}" fill="#91b1ff">ReceiptBench · ${xml(title)}</text>`;
    download(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${178 + offset + runs.length * 80}"><rect width="100%" height="100%" fill="#151c29"/><g font-family="sans-serif" font-size="16" fill="white">${header}<text x="25" y="${72 + offset}" font-size="14">Selected receipts · one trial per task · reported times · full-suite warnings${index ? " (" + xml(modeName(s)) + ")" : ""} · independent replication not implied</text>${lines}<text x="25" y="${138 + offset + runs.length * 80}" font-size="13">Derived results · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/ · ${xml(dataset)} · ${xml(method)}</text></g></svg>`,
      "svg",
    );
  }
  return (
    <>
      <p>{title}</p>
      <p className="rb-small">
        Links use the current public listings. Download JSON to keep the values shown here.{" "}
        {locked && "The link uses matching IDs and omits your search text."}
      </p>
      {blocked ? (
        <p role="alert">Clear the search or narrow it to a smaller selection to share.</p>
      ) : (
        <>
          <input
            className="rb-input"
            aria-label="Share URL"
            value={url}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <CopyButton label="Copy link" text={url} />
        </>
      )}
      <div className="rb-row">
        <button
          className="rb-btn"
          onClick={() =>
            download(
              JSON.stringify(
                {
                  title,
                  dataset,
                  license: "https://creativecommons.org/licenses/by/4.0/",
                  method,
                  receiptIndex,
                  view,
                  derivedResults: data,
                },
                null,
                2,
              ),
              "json",
            )
          }
        >
          <Mark k="save" />
          JSON
        </button>
        <button className="rb-btn" onClick={svg}>
          <Mark k="save" />
          SVG image
        </button>
      </div>
    </>
  );
}
export function Share(props: Props) {
  return (
    <Pop
      title="Share or export"
      button={
        <>
          <Mark k="share" />
          <span className="rb-hide-small">Share</span>
        </>
      }
    >
      <Export {...props} />
    </Pop>
  );
}
