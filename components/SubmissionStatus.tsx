import Link from "next/link";
import { getRuns, getSubmissions } from "@/lib/data";
import { day } from "@/lib/format";
import { isRanked } from "@/lib/levels";
import { datasetUrl } from "@/lib/site";
import type { Run, Submission } from "@/lib/types";

const MAX_LISTED = 20;

function SubmissionItem({ submission, receipts }: { submission: Submission; receipts: Run[] | null }) {
  const { num, title, author, status, createdAt, url } = submission;
  const accepted = receipts?.filter((receipt) => receipt.pr === num) ?? [];
  const [label, icon, color] = accepted.some(receipt => isRanked(receipt.cert_level))
    ? ["Listed on leaderboard", "✓", "var(--rb-pass)"]
    : accepted.length ? ["Accepted · unranked", "✓", "var(--rb-accent)"]
    : receipts === null ? [`PR ${status} · ranking status unavailable`, "?", "var(--rb-caution)"]
    : status === "open" ? ["Open · waiting for validation", "◷", "var(--rb-caution)"]
    : status === "draft" ? ["Draft · waiting for submission", "✎", "var(--muted)"]
    : status === "merged" ? ["Merged · no public receipt yet", "◷", "var(--rb-caution)"]
    : ["Closed · no public receipt", "–", "var(--muted)"];

  return (
    <li className="card space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <h3 className="min-w-0 break-words text-sm font-semibold"><a href={url} className="prose-link">{`#${num} ${title}`}</a></h3>
        <span className="w-fit max-w-full rounded-md px-2 py-1 text-xs font-semibold"
          style={{ color, background: "color-mix(in srgb, currentColor 7%, var(--panel))" }}>
          <span aria-hidden="true">{icon} </span>{label}
        </span>
      </div>
      <p className="text-sm text-muted">
        {author}{createdAt && ` · ${day(createdAt)}`} · <a href={url} className="prose-link">Open PR and bot checks</a>
      </p>
      {accepted.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {accepted.map((receipt) => (
            <li key={receipt.run_id}>
              <Link href={`/run/${encodeURIComponent(receipt.run_id)}`} className="prose-link">
                {accepted.length === 1 ? "View receipt" : `View receipt ${receipt.run_id.slice(0, 8)}`}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export async function SubmissionStatus({ query }: { query?: string | string[] }) {
  const pr = typeof query === "string" && /^[1-9]\d{0,14}$/.test(query) ? Number(query) : undefined;
  const invalid = query !== undefined && pr === undefined;
  const [submissions, runs] = invalid ? [null, null] : await Promise.all([
    getSubmissions(pr).catch(() => null),
    getRuns().then((rows) => rows.filter((row) => !row.example && row.pr !== undefined), () => null),
  ]);
  const discussionUrl = datasetUrl() + "/discussions";

  return (
    <section aria-labelledby="status" className="space-y-3">
      <h2 id="status" className="text-xl font-semibold">Submission status</h2>
      <p className="text-sm text-muted">Look up the Hugging Face PR number printed by the CLI, or browse recent submissions below.</p>
      <form action="/submit#status" method="get" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor="submission-pr">
          Pull request number
          <input id="submission-pr" name="pr" type="text" inputMode="numeric" pattern="[1-9][0-9]*" maxLength={15} defaultValue={pr} required className="min-h-11 w-44 rounded-md border border-line-strong bg-panel px-3 text-ink" />
        </label>
        <button type="submit" className="btn-secondary min-h-11">Check status</button>
        {query !== undefined && <Link href="/submit#status" className="btn-ghost min-h-11">Recent submissions</Link>}
      </form>
      {invalid ? <p className="text-sm text-muted">Enter a positive pull request number.</p>
        : submissions === null ? <p className="text-muted">Submission status is temporarily unavailable. <a href={pr === undefined ? discussionUrl : `${discussionUrl}/${pr}`} className="prose-link">Check on Hugging Face</a>.</p>
        : submissions.length === 0 ? <p className="text-muted">{pr === undefined ? "No submissions yet." : `No pull request #${pr} was found.`} <a href={discussionUrl} className="prose-link">Browse on Hugging Face</a>.</p>
        : (
          <ul className="space-y-2">
            {submissions.slice(0, MAX_LISTED).map((s) => <SubmissionItem key={s.num} submission={s} receipts={runs} />)}
          </ul>
        )}
      {submissions && submissions.length >= MAX_LISTED && <p className="text-sm text-muted"><a href={discussionUrl} className="prose-link">See all pull requests on Hugging Face</a></p>}
    </section>
  );
}
