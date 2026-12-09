import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Command } from "@/components/Command";
import { RunCommand } from "@/components/RunCommand";
import { CopyButton } from "@/components/CopyButton";
import { getSubmissions } from "@/lib/data";
import { CHECKS } from "@/lib/checks";
import { day } from "@/lib/format";
import { SITE, UVX } from "@/lib/site";

export const metadata: Metadata = { title: "Submit a run" };
export const revalidate = 300;

const AGENT_PROMPT = `Submit my local AI benchmark run to ReceiptBench (receiptbench.dev).
Follow https://github.com/receiptbench/receiptbench/blob/main/AGENTS.md exactly.
1. Ask me for: the server URL, the HF model repo and its 40-character revision, the engine, the quant, and my cooling (and cable if this is a multi-box rig).
2. Run: uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench#subdirectory=cli" receiptbench run --submit ...with those values.
3. Show me the validation checklist. If anything fails, tell me how to fix it and do not submit.
4. When the Hugging Face sign-in code appears, stop and let me approve it in my browser. Never ask for or print tokens.
5. Send me the pull request link.`;

export default async function Submit() {
  const open = await getSubmissions();
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Submit a run</h1>
        <p className="mt-2 text-lg text-muted">
          One command runs the benchmark and opens your submission. <Link href="/standard" className="prose-link">Read the standard (spec v0.1)</Link>
        </p>
      </header>

      <ol className="grid gap-6 lg:grid-cols-2">
        <li className="card space-y-3">
          <h2 className="text-lg font-semibold"><span aria-hidden="true" className="mr-2 text-gold">1</span>Run one command</h2>
          <p className="text-muted">It fetches both harnesses at their pinned commits, runs every test 3 times, writes one signed bundle, asks you to approve a Hugging Face sign-in in your browser, and opens a pull request on the results dataset. No manual upload.</p>
          <RunCommand submit />
          <details className="disclosure">
            <summary>What you type by hand</summary>
            <p className="mt-2 text-muted">
              Two things: <strong className="text-ink">cooling</strong>, and on multi-box rigs your <strong className="text-ink">cable</strong>. The CLI detects the rest. Add <code className="font-mono">--dry-run</code> to test the setup without calling a model. Dry runs never rank.
            </p>
          </details>
        </li>
        <li className="card space-y-3">
          <h2 className="text-lg font-semibold"><span aria-hidden="true" className="mr-2 text-gold">2</span>Or let your agent do it</h2>
          <p className="text-muted">Copy this prompt into Claude Code, Codex or Hermes. Agents follow the same steps in <a href="https://github.com/receiptbench/receiptbench/blob/main/AGENTS.md" className="prose-link">AGENTS.md</a> and get no special path: the validator still checks the signed bundle.</p>
          <CopyButton text={AGENT_PROMPT} label="Have your agent do it" primary />
          <details className="disclosure">
            <summary>Prefer to submit a bundle by hand?</summary>
            <p className="mt-2 text-muted">Check a bundle you already made, then open the pull request yourself. The results dataset is published under CC-BY-4.0.</p>
            <div className="mt-3"><Command text={UVX + " receiptbench validate <bundle>.rbz\n" + UVX + " receiptbench submit <bundle>.rbz"} label="Copy commands" /></div>
          </details>
        </li>
      </ol>

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="text-xl font-semibold"><span aria-hidden="true" className="mr-2 text-gold">3</span>The bot checks</h2>
        <p className="text-muted">A bundle that passes every check is Harness-valid and ranks. If one fails, the bot comments on your pull request with what to fix.</p>
        <details className="disclosure">
          <summary>Show all {CHECKS.length} checks</summary>
          <ul className="mt-3 space-y-3">
            {CHECKS.map((c) => (
              <li key={c.label} className="flex gap-3">
                <span aria-hidden="true" className="w-5 shrink-0 text-gold"><Icon name="check" className="mt-1" /></span>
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
