import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { SubmitFlow } from "@/components/SubmitFlow";
import { SubmissionStatus } from "@/components/SubmissionStatus";
import { CHECK_GROUPS, CHECKS } from "@/lib/checks";
import { CLI_VERSION, DEFAULT_DATASET, datasetId, SITE } from "@/lib/site";
import { CURRENT_INDEX } from "@/lib/receipt-index";

export const metadata: Metadata = { title: "Submit a run" };

export default async function Submit({ searchParams }: { searchParams: Promise<{ pr?: string | string[] }> }) {
  const { pr } = await searchParams;
  const ds = datasetId();
  const dsFlag = ds === DEFAULT_DATASET ? "" : " --dataset " + ds;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Submit a run</h1>
        <p className="mt-2 max-w-prose text-base text-muted">
          Try a short local test or run the full benchmark. Review the entire archive before publishing. The CLI preview can shorten large files.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>CLI {CLI_VERSION}</span>
          <Link href="/standard" className="prose-link">Spec v0.1 · ReceiptIndex v{CURRENT_INDEX}</Link>
          <a href="#status" className="prose-link">Track an existing submission</a>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-muted">Requirements</span>
          <span className="req-pill">uv</span>
          <span className="req-pill">git</span>
          <span className="req-pill">Python 3.11+ for Certified</span>
          <span className="req-pill">Hugging Face account to publish</span>
          <span className="req-pill">OpenAI-compatible API</span>
        </div>
      </div>

      <SubmitFlow dsFlag={dsFlag} />

      <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-muted">
        <strong className="text-ink">CLI {CLI_VERSION} (bundle/2):</strong>{" "}
        The copy-paste commands above use CLI {CLI_VERSION} from PyPI and automatically run the bundle/2 probes (smoothness observer, staggered 4x16K, 32K replay parity, C8-vs-C1 batch parity, vision sanity, and context boundary), plus optional disclosure flags such as{" "}
        <code className="font-mono text-xs text-ink">--routing-exact</code>,{" "}
        <code className="font-mono text-xs text-ink">--weights-dir</code>,{" "}
        <code className="font-mono text-xs text-ink">--setup-completeness</code>, and{" "}
        <code className="font-mono text-xs text-ink">--probe-native-ctx</code>.{" "}
        All earlier CLI 0.3.2 flags stay valid.{" "}
        <a href={`${SITE.repo}/blob/main/docs/bundle-v2-schema.md`} className="prose-link">Read the bundle/2 schema</a>
      </div>

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="flex items-center gap-2 text-xl font-semibold"><Icon name="shield-check" size={20} className="text-gold" />The bot checks</h2>
        <p className="text-muted">The bot checks submissions twice an hour. When all checks pass, it publishes your receipt as Harness-valid, posts the link and closes the pull request. A qualifying revision can become the <Link className="prose-link" href="/standard#build-history">latest run of your build</Link>. Earlier receipts remain available.</p>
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
