import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SubmitFlow } from "@/components/SubmitFlow";
import { SubmissionStatus } from "@/components/SubmissionStatus";
import { CHECK_GROUPS, CHECKS } from "@/lib/checks";
import { DEFAULT_DATASET, datasetId } from "@/lib/site";

export const metadata: Metadata = { title: "Submit a run" };

export default async function Submit({ searchParams }: { searchParams: Promise<{ pr?: string | string[] }> }) {
  const { pr } = await searchParams;
  const ds = datasetId();
  const dsFlag = ds === DEFAULT_DATASET ? "" : " --dataset " + ds;
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Submit a run</h1>
        <p className="mt-2 max-w-prose text-lg text-muted">
          Run a local check first or submit a full benchmark. The CLI previews the upload and asks for approval. Large files may be truncated in the preview. Review the full archive, including raw reports and local identifiers, before approving. <Link href="/standard" className="prose-link inline-block">Read the standard (spec v0.1)</Link>
        </p>
        <a href="#status" className="prose-link mt-3 inline-block text-sm">Track an existing submission</a>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-muted">Requires:</span>
          <span className="req-pill">uv</span>
          <span className="req-pill">git</span>
          <span className="req-pill">Hugging Face account to publish</span>
          <span className="req-pill">OpenAI-compatible API</span>
        </div>
        <p className="flex items-start gap-2 font-medium text-good">
          <Icon name="shield-check" size={16} className="mt-0.5 shrink-0" />
          <span>
            Certified preflight checks sign-in, <code className="font-mono">/v1/models</code> &amp; 1-token chat before benchmarking
          </span>
        </p>
      </div>

      <SubmitFlow dsFlag={dsFlag} />

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="flex items-center gap-2 text-xl font-semibold"><Icon name="shield-check" size={20} className="text-gold" />The bot checks</h2>
        <p className="text-muted">The bot is scheduled twice an hour. When all checks pass, it publishes your receipt as Harness-valid, posts the link on your PR, and closes it. The leaderboard refreshes as it picks up the new receipt.</p>
        <p className="text-sm text-muted">The number of checks depends on the hardware and optional measurements. If a check fails, open the pull request for details.</p>
        <details className="disclosure">
          <summary>Show {CHECKS.length} check categories</summary>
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

      <SubmissionStatus query={pr} />
    </div>
  );
}
