import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SubmitFlow } from "@/components/SubmitFlow";
import { getSubmissions } from "@/lib/data";
import { CHECK_GROUPS, CHECKS } from "@/lib/checks";
import { day } from "@/lib/format";
import { DEFAULT_DATASET, datasetId, datasetUrl } from "@/lib/site";

export const metadata: Metadata = { title: "Submit a run" };

const MAX_LISTED = 20;
export const revalidate = 300;

export default async function Submit() {
  const open = await getSubmissions();
  const ds = datasetId();
  const dsFlag = ds === DEFAULT_DATASET ? "" : " --dataset " + ds;
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Submit a run</h1>
        <p className="mt-2 text-lg text-muted">
          One command detects your local server, runs both pinned harnesses, signs one bundle, and opens your PR. <Link href="/standard" className="prose-link">Read the standard (spec v0.1)</Link>
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-muted">Requires:</span>
          <span className="req-pill">uv</span>
          <span className="req-pill">git</span>
          <span className="req-pill">Hugging Face account</span>
          <span className="req-pill">OpenAI-compatible API</span>
        </div>
        <p className="flex items-start gap-2 font-medium text-good">
          <Icon name="shield-check" size={16} className="mt-0.5 shrink-0" />
          <span>
            Fast preflight checks auth, <code className="font-mono">/v1/models</code> &amp; 1-token chat before benchmarking
          </span>
        </p>
      </div>

      <SubmitFlow dsFlag={dsFlag} />

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="flex items-center gap-2 text-xl font-semibold"><Icon name="shield-check" size={20} className="text-gold" />The bot checks</h2>
        <p className="text-muted">All checks pass: the bot commits your bundle to the Submitted queue and closes the PR (normal, not a rejection). Otherwise it comments.</p>
        <p className="text-sm text-muted">The bot runs about every 30 minutes. A run ranks only after a maintainer reviews it and promotes it to Harness-valid.</p>
        <details className="disclosure">
          <summary>Show all {CHECKS.length} checks</summary>
          <div className="mt-4 grid gap-6 lg:grid-cols-3">
            {CHECK_GROUPS.map((group) => {
              const items = CHECKS.filter((c) => c.group === group);
              return (
                <div key={group} className="card space-y-3">
                  <h3 className="text-sm font-semibold text-gold">{group} ({items.length})</h3>
                  <ul className="space-y-3">
                    {items.map((c) => (
                      <li key={c.label} className="flex gap-2.5 text-sm">
                        <span aria-hidden="true" className="w-4 shrink-0 text-gold"><Icon name="check" size={14} className="mt-1" /></span>
                        <span>
                          <span className="font-semibold text-ink">{c.label}</span>
                          <span className="block text-xs text-muted">If it fails: {c.fix}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </details>
      </section>

      <section aria-labelledby="status" className="space-y-3">
        <h2 id="status" className="text-xl font-semibold">Submission status</h2>
        {open.length === 0 ? (
          <p className="text-muted">
            No submissions are waiting right now. Open pull requests on <a href={datasetUrl()} className="prose-link">{datasetId()}</a> show up here.
          </p>
        ) : (
          <ul className="space-y-2">
            {open.slice(0, MAX_LISTED).map((s) => (
              <li key={s.num} className="card flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <a href={s.url} className="prose-link">#{s.num} {s.title}</a>
                <span className="text-sm text-muted">{s.author} · {day(s.createdAt)} · waiting for checks or review</span>
              </li>
            ))}
            {open.length > MAX_LISTED && (
              <li className="text-sm text-muted">
                And {open.length - MAX_LISTED} more on <a href={datasetUrl() + "/discussions"} className="prose-link">the dataset discussions</a>.
              </li>
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
