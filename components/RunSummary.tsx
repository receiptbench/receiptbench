import type { Summary } from "@/lib/highlights";
import { isBundle2Run, isTaskIndex, isV08Score, scoreV8, scoredParts } from "@/lib/receipt-index";
import type { Run } from "@/lib/types";
import { Pop, Select, type Controls } from "./BoardControls";

export function Limit({ s, change }: Controls) {
  const limits = [...new Set([5, 10, 15, 30, 0, s.limit])];
  return (
    <div className="rb-row rb-limit">
      <Select
        title="Time per task"
        value={String(s.limit)}
        options={Object.fromEntries(limits.map((n) => [n, n ? n + " s per task" : "No time limit"]))}
        onChange={(n) => change({ limit: Number(n) })}
      />
      <Pop title="Custom time per task" button="Custom">
        <form
          method="dialog"
          className="rb-stack"
          onSubmit={(e) => change({ limit: Number(new FormData(e.currentTarget).get("seconds")) })}
        >
          <label>
            Seconds per task
            <input
              type="number"
              name="seconds"
              min="0.01"
              max="86400"
              step="0.01"
              className="rb-input"
              defaultValue={s.limit || 10}
              required
            />
          </label>
          <button className="rb-btn primary">Apply time limit</button>
        </form>
      </Pop>
    </div>
  );
}
export function Tags({ data, summary = false }: { data: Summary; summary?: boolean }) {
  return (
    <span className="result-tags">
      {(summary ? data.summaryTags : data.tags).map((t) => (
        <span data-tone={t.tone} data-key={t.key} key={t.label}>
          {t.tone === "best" && "✓ "}
          {t.label}
        </span>
      ))}
    </span>
  );
}
export function ScoredTasks({ index }: { index: Summary["index"] }) {
  if (!index) return null;
  if (isV08Score(index)) {
    return (
      <p className="rb-small">
        {index.on
          ? `Scored with both thinking modes · ${index.off.passes}/109 off, ${index.on.passes}/109 on`
          : `Scored with thinking off only (35/70 quality measured) · ${index.off.passes}/109 off`}
      </p>
    );
  }
  return <p className="rb-small">Scored with thinking off · {index.corePasses + index.hardPasses} of 109 correct</p>;
}

export function Breakdown({ data, run }: { data: Summary; run?: Run }) {
  const index = data.index;
  if (!index)
    return <p>Scoring needs validated task times (both thinking modes for v0.8) and repeated speed results for 1, 4 and 8 streams.</p>;
  if (isV08Score(index)) {
    const parts = scoredParts(index);
    const totalWarnings = index.off.warnings + (index.on?.warnings ?? 0);
    const ungradedTotal = index.off.ungraded + (index.on?.ungraded ?? 0);
    return (
      <>
        <dl className="score-lines" data-version={index.version}>
          {parts.map((part) => {
            const measured = "measuredMax" in part ? part.measuredMax : part.max;
            const pending = part.max - measured;
            const pct = measured > 0 ? Math.max(0, Math.min(100, (part.value / measured) * 100)) : 0;
            return (
              <div key={part.key} data-key={part.key} data-pending={measured === 0 || undefined}>
                <dt>
                  {part.label}
                  {pending > 0 && <small className="score-pending"> · {pending} pending</small>}
                </dt>
                <dd>
                  <span className="result-bar" aria-hidden="true">
                    <i style={{ width: pct + "%" }} />
                  </span>
                  <b>
                    {measured > 0 ? (
                      <>
                        {part.value.toFixed(2)} <small>/ {measured}</small>
                      </>
                    ) : (
                      <small>Pending / {part.max}</small>
                    )}
                  </b>
                </dd>
              </div>
            );
          })}
        </dl>
        <p className="rb-small score-v08-note">
          Measured subtotal <strong>{index.raw.toFixed(2)} / {index.measuredMax}</strong> scales to{" "}
          <strong>{(index.capApplied ? index.uncappedTotal : index.total).toFixed(2)} / 100</strong>
          {index.capApplied ? <>, capped at <strong className="rb-warning">75.00</strong> (5+ warnings in one mode).</> : "."}
          {index.pendingLongContext > 0 && ` ${index.pendingLongContext} long-prompt 32K pts held out for parity.`}
          {index.pendingBundle2 > 0 && ` ${index.pendingBundle2} bundle/2 pts held out.`}
          {index.pendingThink > 0 && ` ${index.pendingThink} thinking-on pts unmeasured.`}
          {index.longContextObserved && ` Observed 32K preview: ${index.longContextObserved.earned.toFixed(2)} / ${index.longContextObserved.max}.`}
          {(index.warnPenalty > 0 || index.ungradedPenalty > 0 || index.errorPenalty > 0) && (
            <>
              {" "}Deductions (included in Quality):{" "}
              {[
                index.warnPenalty > 0 ? `-${index.warnPenalty.toFixed(2)} warnings (${totalWarnings})` : "",
                index.ungradedPenalty > 0 ? `-${index.ungradedPenalty.toFixed(2)} ungraded (${ungradedTotal})` : "",
                index.errorPenalty > 0 ? `-${index.errorPenalty.toFixed(2)} stream/HTTP errors` : "",
              ].filter(Boolean).join(", ")}.
            </>
          )}
          {index.safetyCapped && !index.capApplied && (
            <>
              {" "}
              <strong className="rb-warning">Safety cap (max 75)</strong> (5+ warnings in one mode).
            </>
          )}
          {run && isBundle2Run(run) && (() => {
            const full = scoreV8(run, { includeBundle2: true });
            if (!full || full.measuredMax <= index.measuredMax) return null;
            return (
              <>
                {" "}Full bundle/2 preview: <strong>{full.total.toFixed(2)} / 100</strong>{" "}
                ({full.raw.toFixed(2)}/{full.measuredMax} measured; held at {index.measuredMax}/100 on the shared board until the 3-submitter / 5-run cutover).
              </>
            );
          })()}
        </p>
      </>
    );
  }
  return (
    <dl className="score-lines" data-version={index.version}>
      {scoredParts(index).map(({ key, label, max, value }) => (
        <div key={key} data-key={key}>
          <dt>
            {isTaskIndex(index.version) ? label :
              ({ tools: label, timing: "Timing", solo: "Single chat", shared: "Shared speed", stability: label } as Record<string, string>)[key] ?? label}
          </dt>
          <dd>
            <span className="result-bar" aria-hidden="true">
              <i style={{ width: (value / max) * 100 + "%" }} />
            </span>
            <b>
              {value.toFixed(2)} <small>/ {max}</small>
            </b>
          </dd>
        </div>
      ))}
    </dl>
  );
}
