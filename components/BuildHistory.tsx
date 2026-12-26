import Link from "next/link";
import { buildLabel, compareHref, query, ref, type Result, type View } from "@/lib/board";
import { day } from "@/lib/format";
import { provisionalIndex } from "@/lib/receipt-index";
import type { Run } from "@/lib/types";
import { Toggle, type Controls } from "./BoardControls";

export function BuildScope({ c, s, change }: Controls & { c: Result }) {
  if (!c.histories.size && !s.history) return null;
  return (
    <div className="build-scope">
      <Toggle
        title="Build versions"
        value={s.history ? "all" : "latest"}
        options={[
          ["latest", <>Latest <span>{c.latestCount}</span></>],
          ["all", <>All runs <span>{c.matchCount}</span></>],
        ]}
        onChange={k => change({ history: k === "all", sel: "" })}
      />
    </div>
  );
}

export function BuildHistory({ runs, s, selected }: { runs: Run[]; s: View; selected: Run }) {
  const latest = runs[0];
  const scores = runs.map(r => provisionalIndex(r, s.indexVersion)?.total);
  return (
    <section className="build-history" aria-label={"Build history for " + ref(latest)}>
      <div className="result-caption">
        Build history <span title="Changes use unrounded scores.">ReceiptIndex v{s.indexVersion} · Change vs previous</span>
      </div>
      <ol>
        {runs.map((r, i) => {
          const score = scores[i], previous = scores[i + 1];
          const delta = score == null || previous == null ? null : Number((score - previous).toFixed(2));
          const target = { ...s, history: true, sel: r.run_id };
          return (
            <li key={r.run_id} aria-current={selected === r ? "true" : undefined}>
              <Link className="rb-link build-revision" href={"/run/" + r.run_id + "?" + query(target)}>
                <span>{ref(r)} · {buildLabel(r)}</span>
                <time dateTime={r.submitted_at}>{day(r.submitted_at)} · {r.model_revision.slice(0, 8)}</time>
              </Link>
              <div className="build-score">
                <strong>{score == null ? "Unscored" : score.toFixed(2)}</strong>
                {delta != null && <span data-change={Math.sign(delta)}>
                  {delta > 0 ? "+" : ""}{delta.toFixed(2)}
                </span>}
              </div>
              <span className="build-speed">{r.metrics.c1_draftable_toks?.toFixed(1) ?? "—"} tok/s</span>
              {r === latest ? <span className="build-current">Latest</span> : (
                <Link className="rb-link build-compare" aria-label={"Compare " + ref(r) + " with latest " + ref(latest)}
                  href={compareHref([latest, r], { ...s, history: true, sel: latest.run_id })}>Compare</Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
