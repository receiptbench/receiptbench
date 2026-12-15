import { connection } from "next/server";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { getRuns } from "@/lib/data";
import { modelLabel, ref, rig, runTitle } from "@/lib/board";
import { scoringPreview } from "@/lib/scoring-preview";
import s from "./preview.module.css";

export const metadata = {
  title: "Scoring comparison · ReceiptIndex v0.7",
  description: "Compare v0.6, normalized v0.6 and v0.7 scores for each published run. See how accuracy and task speed affect the order on matching hardware.",
  alternates: { canonical: "/scoring-preview" },
};

const signed = (v: number) => v > 0 && v < 0.005 ? "<0.01" : (v > 0 ? "+" : "") + v.toFixed(2);
type Row = ReturnType<typeof scoringPreview>["sections"][number]["rows"][number];

function PreviewRow({ row, limit }: { row: Row; limit: number }) {
  const { run, correct, previous, rank, prior, normalized, proposed, delta } = row;
  const model = modelLabel(run);
  const path = "/run/" + encodeURIComponent(run.run_id) + "?indexVersion=";
  return (
    <details className={s.entry} data-receipt={run.pr}>
      <summary className={s.grid}>
        <span className={s.order}>
          <span className="sr-only">Position </span>
          {previous !== rank && <span>{previous} → </span>}{rank ?? "—"}
        </span>
        <span className={s.name}>
          <Icon name="chevron-right" size={16} />
          <span>
            <b>{model.title}{model.release && <> <span className={s.release}>{model.release}</span></>}</b>
            <small>{ref(run)} · {run.quant} · {rig(run)}</small>
          </span>
        </span>
        <span className={s.accuracy}><span className="sr-only">Correct </span>{correct}<span className="sr-only"> of 109</span><small aria-hidden="true">/109</small></span>
        <span className={s.score}><small>v0.6 /90</small>{prior.total.toFixed(2)}</span>
        <span className={s.score}><small>Normalized /100</small>{normalized.toFixed(2)}</span>
        <span className={s.proposed}><small>v0.7 /100</small>{proposed.total.toFixed(2)}</span>
        <span className={s.change}>
          <small>vs. normalized</small>
          {signed(delta)}
          <span aria-hidden="true"><i style={{ width: (limit ? Math.abs(delta) / limit * 100 : 0) + "%" }} /></span>
        </span>
      </summary>
      <div className={s.detail}>
        <div>
          <strong>{ref(run)} · {runTitle(run)}</strong>
          <p className="rb-small">{run.quant} · @{run.submitter} · {rig(run)}</p>
          <p>{rank == null ? "Only scored run on this hardware." : "Position " + previous + " → " + rank + ". Normalization preserves the v0.6 order."}</p>
          <div className={s.links}>
            <Link className="rb-btn" href={path + "0.6"}>v0.6 receipt</Link>
            <Link className="rb-btn" href={path + "0.7"}>v0.7 receipt</Link>
          </div>
        </div>
        <table>
          <caption className="sr-only">Points by scoring method for {ref(run)}</caption>
          <thead><tr><th>Points</th><th>v0.6</th><th>Normalized</th><th>v0.7</th></tr></thead>
          <tbody>
            <tr><th>Accuracy</th><td>{prior.tools.toFixed(3)}</td><td>{(prior.tools * 100 / 90).toFixed(3)}</td><td>{proposed.tools.toFixed(3)}</td></tr>
            <tr><th>Task speed</th><td>{prior.timing.toFixed(3)}</td><td>{(prior.timing * 100 / 90).toFixed(3)}</td><td>{proposed.timing.toFixed(3)}</td></tr>
            <tr><th>Overall</th><td>{prior.total.toFixed(3)}</td><td>{normalized.toFixed(3)}</td><td>{proposed.total.toFixed(3)}</td></tr>
          </tbody>
        </table>
      </div>
    </details>
  );
}

export default async function ScoringPreview({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  await connection();
  const byHardware = (await searchParams).by === "hardware";
  const { sections, count, omitted, changes } = scoringPreview(await getRuns(), byHardware);
  const rows = sections.flatMap(group => group.rows);
  const biggest = rows.reduce<Row | undefined>((best, r) => !best || r.delta > best.delta ? r : best, undefined);
  const limit = Math.ceil(Math.max(0, ...rows.map(row => Math.abs(row.delta))) * 10) / 10;
  return (
    <section className={"rb rb-detail " + s.page}>
      <div className="rb-row spread">
        <div>
          <p className={s.kicker}>ReceiptIndex · Scoring comparison</p>
          <h1>What changed in v0.7?</h1>
        </div>
        <div className="rb-row">
          <Link href="/standard#ranking" className="rb-btn">Scoring guide</Link>
          <Link href="/?m=index&indexVersion=0.7&hw=all" className="rb-btn primary">Open leaderboard <Icon name="arrow-right" /></Link>
        </div>
      </div>
      {count > 0 ? <>
        <div className={s.takeaway}>
          <strong>{changes ? changes + (changes === 1 ? " position changed" : " positions changed") : "Order unchanged"}</strong>
          <span>On a 100-point scale, accuracy goes from 88.89 to 90 points. Task speed goes from 11.11 to 10.</span>
        </div>
        <div className="rb-row spread">
          <nav aria-label="Rank comparison" className={s.scope}>
            <Link aria-current={!byHardware ? "page" : undefined} href="/scoring-preview">All {count} runs</Link>
            <Link aria-current={byHardware ? "page" : undefined} href="/scoring-preview?by=hardware">By hardware</Link>
          </nav>
          <p className="rb-small">{byHardware ? "Rig ranks need at least two scored runs." : "Mixed hardware · This order is for comparison only."} Choose a run for details.</p>
        </div>
        {sections.map(({ key, rows: group }) => (
          <section key={key}>
            {byHardware && <h2 className={s.group}>{rig(group[0].run)} <small>· {group.length} {group.length === 1 ? "run" : "runs"}</small></h2>}
            <div className={s.board}>
              <div className={s.grid + " " + s.head} aria-hidden="true">
                <span>{byHardware ? "Rank" : "Order"}</span>
                <span>Model &amp; setup<small>Receipt · Quant · Hardware</small></span>
                <span className={s.accuracy}>Correct<small>of 109</small></span>
                <span>v0.6 <small>80 + 10 · out of 90</small></span>
                <span>Normalized<small>v0.6 out of 100</small></span>
                <span className={s.proposed}>v0.7<small>90 + 10 · out of 100</small></span>
                <span>Change<small>v0.7 − normalized</small></span>
              </div>
              {group.map(row => <PreviewRow key={row.run.run_id} row={row} limit={limit} />)}
            </div>
          </section>
        ))}
        <div className={s.foot}>
          {biggest && biggest.delta > 0 && <p><strong>{ref(biggest.run)} gains the most</strong> at {signed(biggest.delta)} points over normalized v0.6. Changes use unrounded scores.</p>}
          <details>
            <summary>How the three scores work</summary>
            <p><strong>v0.6</strong> awards up to 80 accuracy points and 10 task speed points. Its maximum is 90.</p>
            <p><strong>Normalized</strong> multiplies that score by 100/90. Accuracy is worth 88.89 points and speed 11.11, rounded. Normalization alone cannot change the order.</p>
            <p><strong>v0.7</strong> awards up to 90 points for accuracy and 10 for task speed. Only fully correct answers earn either kind of credit. All 109 tasks count equally, with thinking off.</p>
            <p>Order and differences use unrounded scores. Displayed values can differ by 0.01 when subtracted. Change bars run from zero to {limit.toFixed(1)} points.</p>
          </details>
          {omitted > 0 && <p>{omitted} listed {omitted === 1 ? "run lacks" : "runs lack"} the evidence needed for both scores.</p>}
        </div>
      </> : <p>No published runs currently have the evidence required for this comparison.</p>}
    </section>
  );
}
