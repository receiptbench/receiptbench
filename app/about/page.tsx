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
            Built so local AI benchmarks stop moving the goalposts.
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            A screenshot that says 200 tok/s leaves out the settings and raw output you need to compare it with your own rig. ReceiptBench gives each score a receipt you can inspect and a recipe you can rerun.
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
      <Attribution />

      <section aria-labelledby="cli" className="space-y-4">
        <div>
          <h2 id="cli" className="text-2xl font-bold tracking-tight text-ink">What the CLI does on your machine</h2>
          <p className="mt-1 text-sm text-muted">
            The open-source Python CLI runs through <code className="font-mono text-ink">uvx</code> on Linux, macOS, and Windows. It collects no telemetry. The site uses cookieless analytics.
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
