import type { Metadata } from "next";
import Link from "next/link";
import { Attribution } from "@/components/Methods";
import { PrivacyInspector } from "@/components/AboutInteractive";
import { Icon, type IconName } from "@/components/Icon";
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
            <h3>Choose your hardware</h3>
            <p>Summary starts with the highest overall score beside accuracy and chat speed.
              Choose All metrics for the full table. Filters shows how many runs match before you apply your choices.
              View options contains Group by model and the scoring version. Rig rank compares scored setups on the same hardware.
              Filtering to one model keeps its original place. Mixed hardware has no overall Index rank.</p>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Choose what matters</h3>
            <div className="space-y-2">
              <p>For chat, check single-chat speed and the wait for the first token. For a shared server,
                look at total output across eight chats. For tool use, compare correct answers and hard tasks.
                Set a time limit to count how many tasks finished correctly within your budget.</p>
              <p>A check marks the best value, including ties. In All metrics, yellow shows a gap of one or two tasks.
                Select a warning count to review flagged cases. A dash indicates an unavailable result.</p>
            </div>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Check the receipt</h3>
            <p>Expand a recipe for its score breakdown and, when available, its same-model place.
              Copy setup saves the reported settings to your clipboard. Run locally prepares a command or agent prompt for a compatible server.
              Select the score for the task map, sampler settings, output speeds and cold 32K prefill.
              The latter measures how quickly the server processes a long input. Check the actual token count.
              Open Setup for rerun instructions and Evidence for signed files and validation history.</p>
          </li>
          <li className="grid gap-2 py-4 md:grid-cols-[15rem_1fr]">
            <h3>Compare up to three runs</h3>
            <p>Tick the boxes beside the runs you want. Compare puts their measurements side by side.
              Check model revisions, precision and parallelism before crediting a speed difference to an engine.
              Share a view or export its values to keep a record of the comparison.</p>
          </li>
        </ol>
        <div className="rb-card rb-pad rb-stack">
          <h2>What ReceiptIndex v0.8 measures</h2>
          <p><strong>Quality comes first (70 points).</strong> Smoothness &amp; tail latency (12), speed (10),
            and long context (8) round out the 100-point scale. Both thinking off and thinking on earn 35 points each,
            with 1.5x weight on hard tasks (fixed denominator 129).</p>
          <p><strong>Warnings and crashes cost points.</strong> Each safety warning subtracts 0.50 points per mode,
            each ungraded task subtracts 1.50 points, and 5 or more warnings in either mode cap the total at 75.
            Read-only division pills (Exact, Approximate, Undisclosed) add zero bonus points.</p>
          <p><strong>83 of 100 points are measured on current receipts</strong> and scaled to 100.
            11 tail-latency and verified-context points await CLI 0.4.0, and 6 long-prompt 32K points stay held out
            until all runs record cache-reuse parity. Missing fields are excluded, never scored as zero.
            v0.7 stays saved under View options while our 7-day open feedback window runs through December 24, 2026.</p>
          <div className="rb-row">
            <Link className="rb-btn primary" href="/">Open leaderboard</Link>
            <Link className="rb-link" href="/scoring-preview">Compare v0.7 vs v0.8</Link>
            <Link className="rb-link" href="/standard#ranking">How v0.8 works</Link>
            <Link className="rb-link" href="/standard#ranking-v07">v0.7 scoring</Link>
            <Link className="rb-link" href="/standard#ranking-v06">v0.6 scoring</Link>
            <Link className="rb-link" href="/standard#ranking-v05">v0.5 scoring</Link>
            <Link className="rb-link" href="/standard#ranking-v04">v0.4 scoring</Link>
            <Link className="rb-link" href="/standard#ranking-v03">v0.3 presets</Link>
          </div>
        </div>
      </section>
      <Attribution />

      <section aria-labelledby="cli" className="space-y-4">
        <div>
          <h2 id="cli" className="text-2xl font-bold tracking-tight text-ink">What the CLI does on your machine</h2>
          <p className="mt-1 text-sm text-muted">
            The open-source Python CLI runs through <code className="font-mono text-ink">uvx</code> on Linux, macOS, and Windows. The CLI can record GPU temperature, power and clock speeds as benchmark evidence. CLI 0.4.0 adds <code className="font-mono text-ink">receiptbench-bundle/2</code> with per-GPU provenance (hashed UUIDs) and a structured <code className="font-mono text-ink">disclosure.json</code> that accepts only allowlisted, non-secret serving flags and never reads arbitrary environment variables. The archive stays local until you approve a public submission. Review it before uploading. The site uses cookieless analytics.{" "}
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
