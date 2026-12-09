import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Command } from "@/components/Command";
import { RunCommand } from "@/components/RunCommand";
import { CopyButton } from "@/components/CopyButton";
import { getSubmissions } from "@/lib/data";
import { CHECKS } from "@/lib/checks";
import { day } from "@/lib/format";
import { DEFAULT_DATASET, datasetId, datasetUrl, UVX } from "@/lib/site";

export const metadata: Metadata = { title: "Submit a run" };

const MAX_LISTED = 20;
export const revalidate = 300;

const AGENT_PROMPT = `Submit my local AI benchmark run to ReceiptBench (receiptbench.dev).
Follow https://receiptbench.dev/agents.md exactly.
1. Ask me for: the server URL, the HF model repo and its 40-character revision, the engine, the quant, and my cooling (and cable if this is a multi-box rig).
2. Run: ${UVX} receiptbench run --submit ...with those values.
3. Show me the validation checklist. If anything fails, tell me how to fix it and do not submit.
4. When the Hugging Face sign-in code appears, stop and let me approve it in my browser. On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes. The sign-in is kept in memory only, so each submit asks for a fresh approval. Never ask for or print tokens.
5. Send me the pull request link.`;

export default async function Submit() {
  const open = await getSubmissions();
  const ds = datasetId();
  const dsFlag = ds === DEFAULT_DATASET ? "" : " --dataset " + ds;
  return (
    <div className="space-y-12">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Submit a run</h1>
        <p className="mt-2 text-xl text-muted">
          One command runs the benchmark and opens your submission. <Link href="/standard" className="prose-link">Read the standard (spec v0.1)</Link>
        </p>
      </header>

      <ol className="grid gap-6 lg:grid-cols-2">
        <li className="card space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold"><Icon name="terminal" size={20} className="text-gold" />Run one command</h2>
          <p className="text-muted">Runs both pinned harnesses, signs one bundle, opens your pull request.</p>
          <details className="disclosure">
            <summary>How it works</summary>
            <p className="mt-2 text-muted">It fetches both harnesses at their pinned commits, runs every test 3 times back to back in one session (no cool-down between repeats, and up to 10% repeat spread is accepted), writes one signed bundle, signs you in to Hugging Face (a browser approval, or a fine-grained token you paste), and opens a pull request on the results dataset. No manual upload.</p>
            <p className="mt-2 text-muted">{"A code appears for the browser sign-in. On the Hugging Face screen, pick \"Do not grant access to any of your organizations\", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes."}</p>
          </details>
          <RunCommand submit extra={dsFlag ? [dsFlag.trim()] : []} />
          <details className="disclosure">
            <summary>What you type by hand</summary>
            <p className="mt-2 text-muted">
              Two things: <strong className="text-ink">cooling</strong>, and on multi-box rigs your <strong className="text-ink">cable</strong>. The CLI detects the rest. Add <code className="font-mono">--dry-run</code> to test the setup without calling a model. Dry runs never rank.
            </p>
          </details>
        </li>
        <li className="card space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold"><Icon name="bot" size={20} className="text-gold" />Or let your agent do it</h2>
          <p className="text-muted">Paste this prompt into Claude Code, Codex or Hermes.</p>
          <details className="disclosure">
            <summary>What the agent does</summary>
            <p className="mt-2 text-muted">Agents follow the same steps in <a href="https://receiptbench.dev/agents.md" className="prose-link">AGENTS.md</a> and get no special path: the validator still checks the signed bundle.</p>
          </details>
          <CopyButton text={AGENT_PROMPT} label="Have your agent do it" primary />
          <details className="disclosure">
            <summary>Prefer to submit a bundle by hand?</summary>
            <p className="mt-2 text-muted">Check a bundle you already made, then open the pull request yourself. The results dataset is published under CC-BY-4.0.</p>
            <div className="mt-3"><Command text={UVX + " receiptbench validate <bundle>.rbz\n" + UVX + " receiptbench submit <bundle>.rbz" + dsFlag} label="Copy commands" /></div>
          </details>
        </li>
      </ol>

      <section aria-labelledby="checks" className="space-y-3">
        <h2 id="checks" className="flex items-center gap-2 text-xl font-semibold"><Icon name="shield-check" size={20} className="text-gold" />The bot checks</h2>
        <p className="text-muted">All checks pass: the bot adds your bundle as Submitted and closes your pull request. Otherwise it comments.</p>
        <p className="text-sm text-muted">The bot runs about every 30 minutes. A run ranks only after a maintainer reviews it and promotes it to Harness-valid.</p>
        <details className="disclosure">
          <summary>Show all {CHECKS.length} checks</summary>
          <ul className="mt-3 space-y-3">
            {CHECKS.map((c) => (
              <li key={c.label} className="flex gap-3">
                <span aria-hidden="true" className="w-5 shrink-0 text-gold"><Icon name="check" className="mt-1" /></span>
                <span>
                  <span className="font-semibold">{c.label}</span>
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
