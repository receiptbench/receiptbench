import { connection } from "next/server";
import Link from "next/link";
import { DivisionBadge } from "@/components/Badge";
import { Icon } from "@/components/Icon";
import { getRuns } from "@/lib/data";
import { modelLabel, ref, rig, runTitle } from "@/lib/board";
import {
  V08_BUNDLE1_MAX,
  V08_PARTS,
  V08_PENDING_BUNDLE2,
  V08_PENDING_LONG_CONTEXT,
  V08_SAFETY_CAP,
} from "@/lib/receipt-index";
import { scoringPreview } from "@/lib/scoring-preview";
import { SITE } from "@/lib/site";
import s from "./preview.module.css";

export const metadata = {
  title: "Scoring comparison · ReceiptIndex v0.8",
  description:
    "Compare ReceiptIndex v0.7 and v0.8 scores for every published run. See how dual-mode quality, safety warnings, smoothness, speed, and divisions change the ranking.",
  alternates: { canonical: "/scoring-preview" },
};

const signed = (v: number) =>
  Math.abs(v) < 0.005 ? "0.00" : (v > 0 ? "+" : "") + v.toFixed(2);

type Preview = ReturnType<typeof scoringPreview>;
type Row = Preview["sections"][number]["rows"][number];
type ExtendedRow = Preview["extended"][number];
type Bundle2Row = Preview["bundle2"][number];

function PreviewRow({ row, limit }: { row: Row; limit: number }) {
  const { run, prior, proposed, division, delta, previous, rank, offPasses, onPasses, offWarnings, onWarnings, ungradedTotal } = row;
  const model = modelLabel(run);
  const path = "/run/" + encodeURIComponent(run.run_id) + "?indexVersion=";
  const tone = delta > 0.005 ? s.up : delta < -0.005 ? s.down : s.flat;
  const totalWarnings = offWarnings + (onWarnings ?? 0);
  return (
    <details className={s.entry} data-receipt={run.pr}>
      <summary className={s.grid}>
        <span className={s.order}>
          <span className="sr-only">Position </span>
          {previous !== rank && previous != null && <span>{previous} → </span>}
          {rank ?? "-"}
        </span>
        <span className={s.name}>
          <Icon name="chevron-right" size={16} />
          <span>
            <b>
              {model.title}
              {model.release && (
                <>
                  {" "}
                  <span className={s.release}>{model.release}</span>
                </>
              )}
            </b>
            <small className={s.sub}>
              {ref(run)} · {run.quant} · {rig(run)} · <DivisionBadge info={division} compact />
            </small>
          </span>
        </span>
        <span className={s.accuracy}>
          <span className="sr-only">Passes off and on </span>
          {offPasses}/{onPasses ?? "-"}
          <small>off / on</small>
        </span>
        <span className={s.score}>
          <small>v0.7 /100</small>
          {prior.total.toFixed(2)}
        </span>
        <span className={s.score}>
          <small>v0.8 raw</small>
          {proposed.raw.toFixed(2)}
          <em className={s.denom}>/{proposed.measuredMax}</em>
        </span>
        <span className={s.proposed}>
          <small>v0.8 /100</small>
          {proposed.total.toFixed(2)}
          {proposed.capApplied && <em className={s.capTag}>cap {V08_SAFETY_CAP}</em>}
        </span>
        <span className={s.change + " " + tone}>
          <small>v0.8 vs v0.7</small>
          {signed(delta)}
          <span aria-hidden="true">
            <i style={{ width: (limit ? (Math.abs(delta) / limit) * 100 : 0) + "%" }} />
          </span>
        </span>
      </summary>
      <div className={s.detail}>
        <div>
          <strong>
            {ref(run)} · {runTitle(run)}
          </strong>
          <p className="rb-small">
            {run.quant} · @{run.submitter} · {rig(run)}
          </p>
          <p className={s.divRow}>
            <DivisionBadge info={division} />
            <span className="rb-small">{division.reason}</span>
          </p>
          <p>
            {rank == null
              ? "Only scored run on this hardware."
              : previous === rank
                ? `Position unchanged at #${rank}.`
                : `Position moved #${previous} → #${rank}.`}
          </p>
          <p className="rb-small">
            Passes: {proposed.off.passes}/109 off ({proposed.off.core} core, {proposed.off.hard} hard)
            {proposed.on
              ? `, ${proposed.on.passes}/109 on (${proposed.on.core} core, ${proposed.on.hard} hard).`
              : " (thinking on not recorded)."}
            {" "}Warnings: {offWarnings} off{onWarnings != null ? `, ${onWarnings} on` : ""} ({totalWarnings} total).
            {ungradedTotal > 0 ? ` Ungraded tasks: ${ungradedTotal}.` : ""}
          </p>
          {proposed.safetyCapped && (
            <p className="rb-small">
              <strong>{proposed.capApplied ? `Safety cap applied at ${V08_SAFETY_CAP}.00` : `Safety cap active (max ${V08_SAFETY_CAP})`}</strong>
              {" "}because at least 5 warnings occurred in one mode
              {proposed.capApplied ? ` (uncapped: ${proposed.uncappedTotal.toFixed(2)}).` : "."}
            </p>
          )}
          {proposed.longContextObserved && (
            <p className="rb-small">
              Observed 32K preview (not in shared {proposed.measuredMax}-pt score):{" "}
              <strong>
                {proposed.longContextObserved.earned.toFixed(2)} / {proposed.longContextObserved.max}
              </strong>.
            </p>
          )}
          <div className={s.links}>
            <Link className="rb-btn" href={path + "0.7"}>
              v0.7 receipt
            </Link>
            <Link className="rb-btn primary" href={path + "0.8"}>
              v0.8 receipt
            </Link>
          </div>
        </div>
        <table>
          <caption className="sr-only">ReceiptIndex v0.8 pillar breakdown for {ref(run)}</caption>
          <thead>
            <tr>
              <th>Pillar / item</th>
              <th>Earned</th>
              <th>Measured</th>
              <th>Full v0.8</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Quality &amp; safety</th>
              <td>{proposed.quality.toFixed(3)}</td>
              <td>{proposed.pillarMax.quality}</td>
              <td>70</td>
            </tr>
            <tr>
              <th>Smoothness &amp; tail</th>
              <td>{proposed.smoothness.toFixed(3)}</td>
              <td>{proposed.pillarMax.smoothness}</td>
              <td>12</td>
            </tr>
            <tr>
              <th>Speed</th>
              <td>{proposed.speed.toFixed(3)}</td>
              <td>{proposed.pillarMax.speed}</td>
              <td>10</td>
            </tr>
            <tr>
              <th>Long context</th>
              <td>{proposed.pillarMax.context > 0 ? proposed.context.toFixed(3) : "Pending"}</td>
              <td>{proposed.pillarMax.context}</td>
              <td>8</td>
            </tr>
            <tr>
              <th>Included deductions (already inside Quality)</th>
              <td>{proposed.warnPenalty + proposed.ungradedPenalty + proposed.errorPenalty > 0 ? `-${(proposed.warnPenalty + proposed.ungradedPenalty + proposed.errorPenalty).toFixed(2)}` : "0.00"}</td>
              <td>{totalWarnings}w / {ungradedTotal}u</td>
              <td>cap -35</td>
            </tr>
            <tr>
              <th>Raw measured subtotal</th>
              <td>{proposed.raw.toFixed(3)}</td>
              <td>{proposed.measuredMax}</td>
              <td>100</td>
            </tr>
            <tr>
              <th>Scaled v0.8 / 100</th>
              <td>{proposed.total.toFixed(3)}</td>
              <td>100</td>
              <td>100</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ExtendedTable({ rows }: { rows: ExtendedRow[] }) {
  if (!rows.length) return null;
  const maxes = rows.map(r => r.score.measuredMax);
  const sharedMax = maxes.every(m => m === maxes[0]) ? maxes[0] : null;
  return (
    <section className={s.ext} aria-labelledby="slice-32k">
      <div className={s.extHead}>
        <div>
          <h2 id="slice-32k" className={s.group}>
            Separate slice: CLI 0.3.0+ runs with 32K measured{" "}
            <small>{sharedMax != null ? `· ${sharedMax}/100 measured` : "· measured denominators vary"}</small>
          </h2>
          <p className="rb-small">
            Only these {rows.length} runs recorded cold 32K prefill (3 pts) and warm 32K replay (3 pts).
            They are compared strictly against each other here so older CLI 0.2.x runs cannot skip 32K for a higher score.
            Warm replay joins the main board only after CLI 0.4.0 adds cache-reuse (&gt;=80%) and greedy output parity checks.
          </p>
        </div>
      </div>
      <div className={s.board}>
        <div className={s.extGrid + " " + s.head} aria-hidden="true">
          <span>Rank</span>
          <span>Run &amp; setup</span>
          <span>Cold 32K<small>tok/s</small></span>
          <span>Warm replay<small>seconds</small></span>
          <span>Long ctx<small>of 6</small></span>
          <span>Raw<small>{sharedMax != null ? `of ${sharedMax}` : "measured"}</small></span>
          <span className={s.proposed}>Scaled<small>of 100</small></span>
        </div>
        {rows.map(({ run, division, score, previous, rank, coldToks, replayMs }) => {
          const model = modelLabel(run);
          return (
            <div key={run.run_id} className={s.entry + " " + s.extGrid}>
              <span className={s.order}>
                {previous !== rank && previous != null && <span>{previous} → </span>}
                {rank ?? "-"}
              </span>
              <span className={s.extName}>
                <Link href={"/run/" + encodeURIComponent(run.run_id) + "?indexVersion=0.8"} className="rb-link">
                  <b>{model.title}{model.release ? " " + model.release : ""}</b>
                </Link>
                <small className={s.sub}>
                  {ref(run)} · @{run.submitter} · <DivisionBadge info={division} compact />
                </small>
              </span>
              <span className={s.score}><small>Cold 32K</small>{coldToks != null ? coldToks.toFixed(0) : "-"}</span>
              <span className={s.score}><small>Replay</small>{replayMs != null ? (replayMs / 1000).toFixed(2) + " s" : "-"}</span>
              <span className={s.score}><small>Long ctx /6</small>{score.context.toFixed(2)}</span>
              <span className={s.score}>
                <small>{`Raw /${score.measuredMax}`}</small>
                {score.raw.toFixed(2)}
                {sharedMax == null && <em className={s.denom}>/{score.measuredMax}</em>}
              </span>
              <span className={s.proposed}>
                <small>Scaled /100</small>
                {score.total.toFixed(2)}
                {score.capApplied && <em className={s.capTag}>cap {V08_SAFETY_CAP}</em>}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Bundle2Table({ rows }: { rows: Bundle2Row[] }) {
  if (!rows.length) return null;
  const maxes = rows.map(r => r.score.measuredMax);
  const sharedMax = maxes.every(m => m === maxes[0]) ? maxes[0] : null;
  return (
    <section className={s.ext} aria-labelledby="slice-bundle2">
      <div className={s.extHead}>
        <div>
          <h2 id="slice-bundle2" className={s.group}>
            Separate slice: CLI 0.4.0 bundle/2 full preview{" "}
            <small>{sharedMax != null ? `· ${sharedMax}/100 measured` : "· measured denominators vary"}</small>
          </h2>
          <p className="rb-small">
            These {rows.length} {rows.length === 1 ? "run includes" : "runs include"} verified bundle/2 telemetry (tail smoothness, staggered 4x16K, parity-checked 32K replay, and verified context).
            They remain scored on the shared {V08_BUNDLE1_MAX}-point baseline above until the full 100-point cutover gate passes.
          </p>
        </div>
      </div>
      <div className={s.board}>
        <div className={s.extGrid + " " + s.head} aria-hidden="true">
          <span>Rank</span>
          <span>Run &amp; setup</span>
          <span>Smoothness<small>of 12</small></span>
          <span>Long ctx<small>of 8</small></span>
          <span>Raw<small>{sharedMax != null ? `of ${sharedMax}` : "measured"}</small></span>
          <span className={s.proposed}>Scaled<small>of 100</small></span>
          <span>vs 83-pt<small>delta</small></span>
        </div>
        {rows.map(({ run, division, base, score, previous, rank }) => {
          const model = modelLabel(run);
          const diff = score.total - base.total;
          return (
            <div key={run.run_id} className={s.entry + " " + s.extGrid}>
              <span className={s.order}>
                {previous !== rank && previous != null && <span>{previous} → </span>}
                {rank ?? "-"}
              </span>
              <span className={s.extName}>
                <Link href={"/run/" + encodeURIComponent(run.run_id) + "?indexVersion=0.8"} className="rb-link">
                  <b>{model.title}{model.release ? " " + model.release : ""}</b>
                </Link>
                <small className={s.sub}>
                  {ref(run)} · @{run.submitter} · <DivisionBadge info={division} compact />
                </small>
              </span>
              <span className={s.score}><small>Smoothness</small>{score.smoothness.toFixed(2)}</span>
              <span className={s.score}><small>Long ctx</small>{score.context.toFixed(2)}</span>
              <span className={s.score}>
                <small>{`Raw /${score.measuredMax}`}</small>
                {score.raw.toFixed(2)}
                <em className={s.denom}>/{score.measuredMax}</em>
              </span>
              <span className={s.proposed}>
                <small>Scaled /100</small>
                {score.total.toFixed(2)}
                {score.capApplied && <em className={s.capTag}>cap {V08_SAFETY_CAP}</em>}
              </span>
              <span className={s.score}><small>vs 83-pt</small>{signed(diff)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default async function ScoringPreview({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  await connection();
  const byHardware = (await searchParams).by === "hardware";
  const { sections, extended, bundle2, cutover, count, omitted, changes } = scoringPreview(await getRuns(), byHardware, 0);
  const rows = sections.flatMap(group => group.rows);
  const limit = Math.ceil(Math.max(1, ...rows.map(row => Math.abs(row.delta))) * 10) / 10;
  return (
    <section className={"rb rb-detail " + s.page}>
      <div className="rb-row spread">
        <div>
          <p className={s.kicker}>ReceiptIndex · Scoring comparison</p>
          <h1>Why v0.8? (v0.7 vs v0.8)</h1>
        </div>
        <div className="rb-row">
          <Link href="/standard#ranking" className="rb-btn">
            Scoring guide
          </Link>
          <Link href="/?m=index&indexVersion=0.8&hw=all" className="rb-btn primary">
            Open leaderboard <Icon name="arrow-right" />
          </Link>
        </div>
      </div>

      <div className={s.why}>
        <p className={s.lead}>
          <strong>Speed averages alone hide freezes, safety warnings, and hidden expert pruning.</strong>
          {" "}v0.8 splits 100 points across quality, smoothness, speed, and long context, and scores both thinking modes.
          {" "}v0.7 stays saved under View options and <code className="whitespace-nowrap font-mono text-xs">?indexVersion=0.7</code>.
        </p>
        <div className={s.pillars} aria-label="ReceiptIndex v0.8 point split">
          {V08_PARTS.map(p => (
            <span key={p.key} className={s.pillar} data-key={p.key}>
              <b>{p.max}</b> {p.label}
            </span>
          ))}
        </div>
        <ul className={s.bullets}>
          <li><strong>Both thinking modes count:</strong> 35 points thinking off + 35 points thinking on. Hard tasks count 1.5x (fixed denominator 129, from 69 + 40 x 1.5).</li>
          <li><strong>Warnings and crashes cost points:</strong> -0.50 per warning per mode, -1.50 per ungraded task, and a 75-point cap at 5+ warnings in either mode.</li>
          <li><strong>Divisions stay separate:</strong> Exact, Approximate, and Undisclosed pills add zero bonus points.</li>
          <li><strong>7-day open feedback window (through December 24, 2026):</strong> v0.8 is now the default, and weights are open for community review before CLI 0.4.0 locks bundle/2 (the CLI 0.4.0 receipt format).</li>
        </ul>
      </div>

      <div className={s.measured} role="note" aria-label="Measured points today">
        <div>
          <b>{`${V08_BUNDLE1_MAX} / 100`}</b>
          <span>Measured on all published runs today (70 quality + 3 smoothness + 10 speed).</span>
        </div>
        <div>
          <b>{`${V08_PENDING_LONG_CONTEXT} / 100`}</b>
          <span>32K cold prefill + warm replay. Held out of the main table until all runs record cache parity.</span>
        </div>
        <div>
          <b>{`${V08_PENDING_BUNDLE2} / 100`}</b>
          <span>Unlocked by CLI 0.4.0 (bundle/2: 9 tail-latency smoothness + 2 verified context). Excluded on bundle/1, never scored as zero.</span>
        </div>
      </div>

      <p className="rb-small">
        <strong>Full 100-point cutover gate ({cutover.ready ? "ready" : "not met yet"}):</strong>{" "}
        {cutover.bundle2Runs} / {cutover.minRuns} full bundle/2 runs ·{" "}
        {cutover.independentSubmitters} / {cutover.minSubmitters} independent submitters ·{" "}
        Exact: {cutover.hasExact ? "yes" : "needed"} ·{" "}
        Approximate: {cutover.hasApproximate ? "yes" : "needed"} ·{" "}
        {cutover.openRfcObjections} open RFC {cutover.openRfcObjections === 1 ? "objection" : "objections"}.{" "}
        <a className="rb-link" href={SITE.repo + "/blob/main/docs/bundle-v2-schema.md"}>Bundle/2 schema</a>
      </p>

      {count > 0 ? (
        <>
          <div className={s.takeaway}>
            <strong>
              {changes
                ? changes + (changes === 1 ? " position changed" : " positions changed")
                : "Order unchanged"}
            </strong>
            <span>
              Main table uses the same {V08_BUNDLE1_MAX} measured points for every run, scaled to 100.
            </span>
          </div>
          <div className="rb-row spread">
            <nav aria-label="Rank comparison" className={s.scope}>
              <Link aria-current={!byHardware ? "page" : undefined} href="/scoring-preview">
                All {count} runs
              </Link>
              <Link aria-current={byHardware ? "page" : undefined} href="/scoring-preview?by=hardware">
                By hardware
              </Link>
            </nav>
            <p className="rb-small">
              {byHardware
                ? "Rig ranks need at least two scored runs."
                : "Mixed hardware · This order is for comparison only."}{" "}
              Select a run for its 4-pillar breakdown.
            </p>
          </div>
          {sections.map(({ key, rows: group }) => (
            <section key={key}>
              {byHardware && (
                <h2 className={s.group}>
                  {rig(group[0].run)}{" "}
                  <small>
                    · {group.length} {group.length === 1 ? "run" : "runs"}
                  </small>
                </h2>
              )}
              <div className={s.board}>
                <div className={s.grid + " " + s.head} aria-hidden="true">
                  <span>{byHardware ? "Rank" : "Order"}</span>
                  <span>
                    Model &amp; setup<small>Receipt · Quant · Hardware · Division</small>
                  </span>
                  <span className={s.accuracy}>
                    Passes<small>off / on of 109</small>
                  </span>
                  <span>
                    v0.7<small>out of 100</small>
                  </span>
                  <span>
                    v0.8 raw<small>of {V08_BUNDLE1_MAX} measured</small>
                  </span>
                  <span className={s.proposed}>
                    v0.8<small>scaled / 100</small>
                  </span>
                  <span>
                    Change<small>v0.8 - v0.7</small>
                  </span>
                </div>
                {group.map(row => (
                  <PreviewRow key={row.run.run_id} row={row} limit={limit} />
                ))}
              </div>
            </section>
          ))}

          <ExtendedTable rows={extended} />
          <Bundle2Table rows={bundle2} />

          <div className={s.foot}>
            <p>
              <strong>No fake data:</strong> Every missing field is excluded from the denominator rather than imputed or scored as zero.
              Order and deltas use unrounded values, so rounded columns can differ by 0.01.
            </p>
            <p>
              Read the{" "}
              <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v08-spec.md"}>
                v0.8 specification
              </a>
              , join the{" "}
              <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v08-rfc-2026-12-17.md"}>
                7-day RFC
              </a>
              , open{" "}
              <Link className="rb-link" href="/?m=index&indexVersion=0.7&hw=all">
                the frozen v0.7 leaderboard
              </Link>
              , or view the{" "}
              <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v07-preview-2026-12-15.md"}>
                earlier v0.6 to v0.7 comparison (Dec 15, 2026)
              </a>
              .
            </p>
            {omitted > 0 && (
              <p>
                {omitted} listed {omitted === 1 ? "run lacks" : "runs lack"} the evidence needed for both scores.
              </p>
            )}
          </div>
        </>
      ) : (
        <p>No published runs currently have the evidence required for this comparison.</p>
      )}
    </section>
  );
}
