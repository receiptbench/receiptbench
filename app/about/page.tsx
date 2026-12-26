import type { Metadata } from "next";
import Link from "next/link";
import { Attribution } from "@/components/Methods";
import { PrivacyInspector } from "@/components/AboutInteractive";
import { Icon, type IconName } from "@/components/Icon";
import { V08_BASELINE } from "@/lib/receipt-index";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "About" };

const MAKER_LINKS = [
  { href: "https://x.com/Beast_Llama_", label: "X @Beast_Llama_", icon: "x-logo" as const },
  { href: "https://github.com/beastllama", label: "GitHub", icon: "github" as const },
  { href: "https://randomllama.dev", label: "randomllama.dev", icon: "globe" as const },
  { href: SITE.repo, label: "Source repo", icon: "folder-git-2" as const },
];

const CLI_CAPABILITIES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "cpu",
    title: "Finds your inference setup",
    text: "Looks for a local OpenAI-compatible server and detects settings such as the engine, quantization, and context window when available.",
  },
  {
    icon: "file-signature",
    title: "Writes one signed receipt",
    text: "Runs both benchmarks against your server, redacts selected settings and logs, and packs the evidence into a signed .rbz archive.",
  },
  {
    icon: "upload-cloud",
    title: "Lets you review before uploading",
    text: "You can submit a new benchmark or an existing receipt. Either way, the CLI shows a limited preview and asks for approval before opening a Hugging Face pull request.",
  },
];

export default function About() {
  return (
    <article className="space-y-12 pb-6">
      <header className="grid items-start gap-8 lg:grid-cols-12">
        <div className="about-rise space-y-5 lg:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="receipt" size={14} />
            About ReceiptBench
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            Which local AI setup works best for you?
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            ReceiptBench shows how fast a setup writes, how many tasks it gets right and what it takes to run it. Each result links to a receipt with the hardware, model revision, settings and evidence.
          </p>
          <p id="ladder-h" className="anchor max-w-prose text-sm text-muted">
            The validator checks each signed receipt before it joins the leaderboard. Independent reruns provide stronger evidence about the result.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit a run
            </Link>
            <Link id="tamper-proof" href="/standard#ladder" className="anchor btn-secondary">
              How results are checked
            </Link>
          </div>
        </div>

        <aside aria-label="Project and maker receipt" className="about-rise about-delay-1 lg:col-span-5">
          <div className="paper">
            <p className="paper-head">MAKER RECEIPT · RECEIPTBENCH</p>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <div className="leader">
                <dt>Builder</dt>
                <dd>Robert Hattala</dd>
              </div>
              <div className="leader">
                <dt>Studio</dt>
                <dd>Random Llama Software</dd>
              </div>
            </dl>
            <hr className="paper-rule" />
            <ul className="mt-3 flex flex-wrap justify-center gap-2">
              {MAKER_LINKS.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="social-pill">
                    <Icon name={link.icon} size={14} />
                    <span>{link.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </header>
      <section className="rb rb-stack" aria-labelledby="read-board">
        <h2 id="read-board">How to read the leaderboard</h2>
        <ol className="divide-y divide-line">
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Find a build</h3>
            <p>Choose hardware and a model family. <Link className="rb-link" href="/standard#build-history">Latest</Link> ranks one run per build.
              Use All runs for earlier results or search by receipt number.</p>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Choose a time limit</h3>
            <p>Sort by Clean for tasks that passed without warnings in both thinking modes within your limit.
              Full passes counts correct tasks in one mode, at any speed. A dash means unavailable.</p>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Inspect the result</h3>
            <p>Expand a build for its history, score changes and missed tasks. Select the overall score for the signed receipt.
              Choose All metrics to see hard tasks, timed passes, replay and warnings.</p>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Compare up to three runs</h3>
            <p>Check the revision, precision and hardware before attributing a difference to an engine.
              Share the comparison link or export JSON. On DGX Spark,{" "}
              <Link className="rb-link" href="/standard#run-both">use both benchmarks</Link> to check engines and tasks.</p>
          </li>
        </ol>
        <div className="rb-card rb-pad rb-stack">
          <h2>What ReceiptIndex v0.8 measures</h2>
          <p>Quality and safety earn up to 35 points per thinking mode. Speed earns 10 and smoothness currently earns 3.
            Five warnings in either mode cap the score at 75. {V08_BASELINE}</p>
          <div className="rb-row">
            <Link className="rb-btn primary" href="/">Open leaderboard</Link>
            <Link className="rb-link" href="/standard#ranking">Scoring guide</Link>
            <Link className="rb-link" href="/scoring-preview">Compare scoring versions</Link>
          </div>
        </div>
      </section>
      <Attribution />

      <section aria-labelledby="cli" className="space-y-4">
        <div>
          <h2 id="cli" className="text-2xl font-bold tracking-tight text-ink">What the CLI does on your machine</h2>
          <p className="mt-1 text-sm text-muted">
            Run the CLI with <code className="font-mono text-ink">uvx</code> on Linux, macOS or Windows.
            The archive can include GPU readings, hashed GPU identifiers and selected serving flags.
            Review the files before you approve a public upload. The site uses cookieless analytics.{" "}
            <a href={`${SITE.repo}/blob/main/docs/bundle-v2-schema.md`} className="prose-link">Bundle/2 schema</a>
          </p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {CLI_CAPABILITIES.map((capability) => (
            <li key={capability.title} className="about-feature-card card space-y-2.5">
              <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                  <Icon name={capability.icon} size={16} />
                </span>
                {capability.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted">{capability.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Privacy and network audit">
        <PrivacyInspector />
      </section>
    </article>
  );
}
