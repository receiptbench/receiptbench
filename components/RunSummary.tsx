import type { Summary } from "@/lib/highlights";
import { INDEX_PARTS } from "@/lib/receipt-index";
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
export function Breakdown({ data }: { data: Summary }) {
  const index = data.index;
  if (!index)
    return <p>Scoring needs validated task times and repeated speed results for 1, 4 and 8 streams.</p>;
  return (
    <dl className="score-lines">
      {INDEX_PARTS.map(({ key, label, max }) => (
        <div key={key} data-key={key}>
          <dt>
            {
              { tools: label, timing: "Timing", solo: "Single chat", shared: "Shared speed", stability: label }[
                key
              ]
            }
          </dt>
          <dd>
            <span className="result-bar" aria-hidden="true">
              <i style={{ width: (index[key] / max) * 100 + "%" }} />
            </span>
            <b>
              {index[key].toFixed(2)} <small>/ {max}</small>
            </b>
          </dd>
        </div>
      ))}
    </dl>
  );
}
