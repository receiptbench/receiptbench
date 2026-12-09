import type { Metadata } from "next";
import Link from "next/link";
import { PrivacyInspector, TrustLadderInteractive } from "@/components/AboutInteractive";
import { Icon, type IconName } from "@/components/Icon";
import { HARNESSES } from "@/lib/harnesses";
import { HARDWARE } from "@/lib/hardware";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "About" };

const MAKER_LINKS = [
  { href: "https://x.com/Beast_Llama_", label: "X @Beast_Llama_", icon: "x-logo" as const },
  { href: "https://github.com/beastllama", label: "GitHub", icon: "github" as const },
  { href: "https://randomllama.dev", label: "randomllama.dev", icon: "globe" as const },
  { href: SITE.repo, label: "Source repo", icon: "folder-git-2" as const },
];

const CLI_CAPABILITIES: { icon: IconName; tag: string; title: string; text: string }[] = [
  {
    icon: "download",
    tag: "01 · PINNED",
    title: "Unmodified harnesses by commit",
    text: "Fetches sparklab and tool-eval-bench at exact commits, verifies clean git trees, and hashes every file.",
  },
  {
    icon: "cpu",
    tag: "02 · AUTO-DETECT",
    title: "Reads your rig and server automatically",
    text: "Probes local OpenAI-compatible ports, extracts engine, quant, context window, spec decoding, and safe flags across Linux, macOS, and Windows.",
  },
  {
    icon: "eye-off",
    tag: "03 · SCRUBBED",
    title: "Leaves out host-identifying data",
    text: "Drops file paths, API keys, hostnames, MACs, GUIDs, and IPs before signing. Only listening port numbers and allowlisted flags remain.",
  },
  {
    icon: "file-signature",
    tag: "04 · SIGNED",
    title: "One tamper-evident .rbz bundle",
    text: "Packs result.json, raw harness CSVs, tool-eval JSON, and provenance into one archive signed with your local ed25519 key.",
  },
  {
    icon: "upload-cloud",
    tag: "05 · CONSENT",
    title: "Uploads only when you approve",
    text: "Only --submit uploads. Prints the full bundle preview, requires explicit confirmation, and opens a least-privilege Hugging Face PR.",
  },
  {
    icon: "shield-check",
    tag: "06 · ZERO TRACKING",
    title: "No CLI telemetry, cookieless web stats",
    text: "The CLI never phones home. Only GitHub, PyPI, Hugging Face, and your own inference server are ever contacted.",
  },
];

function ReceiptRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="leader">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

export default function About() {
  const hwCount = Object.keys(HARDWARE).length;

  return (
    <article className="space-y-12 pb-6">
      {/* Asymmetric Split Hero: Manifesto + Jagged Maker Receipt */}
      <header className="grid items-start gap-8 lg:grid-cols-12">
        <div className="about-rise space-y-5 lg:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="receipt" size={14} />
            About ReceiptBench · Spec v0.1
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            Built so local AI benchmarks stop moving the goalposts.
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            Every week a new screenshot claimed 200 tok/s with no harness version, no quant, and no raw output. ReceiptBench pins the exact tools by commit, bundles the raw CSVs, and signs every run so anyone can recompute or reproduce it.
          </p>

          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-2.5">
                <Icon name="check" size={16} className="mt-0.5 text-good" />
                <p className="text-sm text-ink">
                  <strong className="font-semibold">What validates a run:</strong> reproducible raw logs, 14 automated bot checks, maintainer review to <span className="font-mono text-xs">Harness-valid</span>, and independent re-runs.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <Icon name="info" size={16} className="mt-0.5 text-gold" />
                <p className="text-sm text-muted">
                  <strong className="font-semibold text-ink">Candid limit:</strong> the ed25519 signature proves zero edits after signing, not that a self-reported server could not be spoofed.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit a run
            </Link>
            <Link href="/standard" className="btn-secondary">
              Read the standard
            </Link>
            <Link href="/credits" className="btn-ghost">
              Credits &amp; licenses
              <Icon name="arrow-right" size={14} />
            </Link>
          </div>
        </div>

        {/* Signature Thermal Receipt: Maker & Project Spec Plate */}
        <aside aria-label="Project and maker receipt" className="about-rise about-delay-1 lg:col-span-5">
          <div className="paper">
            <p className="paper-head">MAKER RECEIPT · RECEIPTBENCH</p>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <ReceiptRow k="Builder" v="Robert Hattala" />
              <ReceiptRow k="Studio" v="Random Llama Software" />
              <ReceiptRow k="Code license" v="Apache-2.0" />
              <ReceiptRow k="Results license" v="CC-BY-4.0" />
            </dl>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              {HARNESSES.map((h) => (
                <ReceiptRow key={h.name} k={h.name} v={h.commit.slice(0, 7)} />
              ))}
              <ReceiptRow k="Hardware tiers" v={`${hwCount - 1} classes + custom`} />
              <ReceiptRow k="CLI telemetry" v="None (0 trackers)" />
            </dl>
            <hr className="paper-rule" />
            <ul className="mt-3 flex flex-wrap justify-center gap-2">
              {MAKER_LINKS.map((l) => (
                <li key={l.href}>
                  <a href={l.href} className="social-pill">
                    <Icon name={l.icon} size={14} />
                    <span>{l.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </header>

      {/* Interactive 4-Stage Certification Pipeline */}
      <section aria-labelledby="ladder-h" className="about-rise about-delay-2 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="ladder-h" className="text-2xl font-bold tracking-tight text-ink">How trust is earned</h2>
            <p className="mt-1 text-sm text-muted">Click any stage to inspect what it proves and where its boundary stops.</p>
          </div>
          <Link href="/standard" className="prose-link inline-flex min-h-[44px] items-center text-sm sm:min-h-0">Full verification tolerances &rarr;</Link>
        </div>
        <TrustLadderInteractive />
      </section>

      {/* Tamper-Proof Architecture: Why Not Even the Founder Can Fudge a Run */}
      <section aria-labelledby="tamper-proof" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">Tamper-evident by design</p>
            <h2 id="tamper-proof" className="mt-1 text-2xl font-bold tracking-tight text-ink">Why not even the founder can fudge a run</h2>
            <p className="mt-1 max-w-prose text-sm text-muted">
              The same cryptographic checks and least-privilege gates apply to every submitter, including the project maintainer.
            </p>
          </div>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          <li className="about-feature-card card space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-gold">01 · PR-ONLY WRITES</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                <Icon name="shield-check" size={16} />
              </span>
            </div>
            <h3 className="text-base font-semibold text-ink">No direct pushes to main</h3>
            <p className="text-sm leading-relaxed text-muted">
              Submitter tokens are PR-only (HTTP 403 on direct commits). Only the hash-pinned <code className="font-mono text-xs text-ink">Check submissions</code> CI bot can write a passing run into <code className="font-mono text-xs text-ink">runs.jsonl</code>.
            </p>
          </li>
          <li className="about-feature-card card space-y-2.5" style={{ animationDelay: "60ms" }}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-gold">02 · IMMUTABLE .RBZ</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                <Icon name="file-signature" size={16} />
              </span>
            </div>
            <h3 className="text-base font-semibold text-ink">1 byte edited breaks validation</h3>
            <p className="text-sm leading-relaxed text-muted">
              Every raw CSV, tool-eval JSON, provenance log, and <code className="font-mono text-xs text-ink">result.json</code> is SHA-256 hashed into <code className="font-mono text-xs text-ink">manifest.json</code> and ed25519-signed. Anyone can download any <code className="font-mono text-xs text-ink">.rbz</code> and verify it locally.
            </p>
          </li>
          <li className="about-feature-card card space-y-2.5" style={{ animationDelay: "120ms" }}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-gold">03 · PUBLIC AUDIT LOG</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                <Icon name="history" size={16} />
              </span>
            </div>
            <h3 className="text-base font-semibold text-ink">Pinned keys &amp; permanent trail</h3>
            <p className="text-sm leading-relaxed text-muted">
              Signing keys pin per account on first use (<code className="font-mono text-xs text-ink">keys.json</code>), and every maintainer promotion, hide, or deletion writes a permanent public reason line to <code className="font-mono text-xs text-ink">audit.jsonl</code>.
            </p>
          </li>
        </ul>
      </section>

      {/* Staggered 6-Card Bento Grid: What the CLI Does */}
      <section aria-labelledby="cli" className="space-y-4">
        <div>
          <h2 id="cli" className="text-2xl font-bold tracking-tight text-ink">What the CLI does on your machine</h2>
          <p className="mt-1 text-sm text-muted">
            Open-source Python, runs via <code className="font-mono text-ink">uvx</code>, inspects locally, and never uploads without your sign-off.
          </p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CLI_CAPABILITIES.map((c, idx) => (
            <li
              key={c.title}
              className="about-feature-card card space-y-2.5"
              style={{ animationDelay: `${idx * 65}ms` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-gold">{c.tag}</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                  <Icon name={c.icon} size={16} />
                </span>
              </div>
              <h3 className="text-base font-semibold text-ink">{c.title}</h3>
              <p className="text-sm leading-relaxed text-muted">{c.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Interactive Live Redaction & Network Audit */}
      <section aria-label="Privacy and network audit">
        <PrivacyInspector />
      </section>
    </article>
  );
}
