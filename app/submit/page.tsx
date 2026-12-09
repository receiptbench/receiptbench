import type { Metadata } from "next";
import Link from "next/link";
import { Command } from "@/components/Command";
import { getSubmissions } from "@/lib/data";
import { CHECKS } from "@/lib/checks";
import { day } from "@/lib/format";
import { INSTALL, SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Submit a run" };
export const revalidate = 300;

const RUN = `${INSTALL}
receiptbench keygen
receiptbench run \\
  --base-url http://localhost:8000 \\
  --model-repo ORG/MODEL \\
  --revision FULL_40_CHAR_SHA \\
  --engine vllm --quant FP8 \\
  --cooling "describe your cooling"`;

export default async function Submit() {
  const open = await getSubmissions();
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Submit a run</h1>
        <p className="mt-2 text-lg text-muted">
          Run one command. Upload one bundle. <Link href="/standard" className="prose-link">Read the standard (spec v0.1)</Link>
        </p>
      </header>

      <ol className="grid gap-6 lg:grid-cols-2">
        <li className="card space-y-3">
          <h2 className="text-lg font-semibold"><span aria-hidden="true" className="mr-2 text-amber">1</span>Run one command</h2>
          <p className="text-muted">It fetches both harnesses at their pinned commits, runs every test 3 times, captures the provenance and writes one signed bundle.</p>
          <Command text={RUN} />
          <details className="disclosure">
            <summary>What you type by hand</summary>
            <p className="mt-2 text-muted">
              Two things: <strong className="text-ink">cooling</strong>, and on multi-box rigs your <strong className="text-ink">cable</strong>. The CLI detects the rest. Add <code className="font-mono">--dry-run</code> to test the setup without calling a model. Dry runs never rank.
            </p>
          </details>
        </li>
        <li className="card space-y-3">
          <h2 className="text-lg font-semibold"><span aria-hidden="true" className="mr-2 text-amber">2</span>Check it, then submit it</h2>
          <p className="text-muted">The same checks the bot runs, on your machine first. Submitting opens a pull request on the results dataset, which is published under CC-BY-4.0.</p>
          <Command text={"receiptbench validate receiptbench-XXXX.rbz\nreceiptbench submit receiptbench-XXXX.rbz"} label="Copy commands" />
          <p className="text-sm text-muted">
            Submitting needs a Hugging Face login: <code className="font-mono">pip install &quot;receiptbench[hub]&quot;</code> then <code className="font-mono">hf auth login</code>.
          </p>
        </li>
      </ol>

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="text-xl font-semibold"><span aria-hidden="true" className="mr-2 text-amber">3</span>The bot checks</h2>
        <p className="text-muted">A bundle that passes every check is Harness-valid and ranks. If one fails, the bot comments on your pull request with what to fix.</p>
        <details className="disclosure">
          <summary>Show all {CHECKS.length} checks</summary>
          <ul className="mt-3 space-y-3">
            {CHECKS.map((c) => (
              <li key={c.label} className="flex gap-3">
                <span aria-hidden="true" className="w-5 shrink-0 text-green">✓</span>
                <span>
                  <span className="font-medium">{c.label}</span>
                  <span className="block text-sm text-muted">If it fails: {c.fix}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section aria-labelledby="status" className="space-y-3">
        <h2 id="status" className="text-xl font-semibold">Submission status</h2>
        {open.length === 0 ? (
          <p className="text-muted">
            No submissions are waiting right now. Open pull requests on <a href={SITE.datasetUrl} className="prose-link">{SITE.dataset}</a> show up here.
          </p>
        ) : (
          <ul className="space-y-2">
            {open.map((s) => (
              <li key={s.num} className="card flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <a href={s.url} className="prose-link">#{s.num} {s.title}</a>
                <span className="text-sm text-muted">{s.author} · {day(s.createdAt)} · waiting for checks or review</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
