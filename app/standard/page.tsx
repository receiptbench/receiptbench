import type { Metadata } from "next";
import Link from "next/link";
import { TrustLadderInteractive } from "@/components/AboutInteractive";
import { Icon, type IconName } from "@/components/Icon";
import { SchemaExplorer, ToleranceChecker } from "@/components/StandardInteractive";
import { HARNESSES } from "@/lib/harnesses";
import { HARDWARE } from "@/lib/hardware";
import { PLANNED_V02, SCHEMA } from "@/lib/schema";

export const metadata: Metadata = { title: "The standard" };

const SECTION_JUMPS = [
  { href: "#ladder", label: "Trust ladder" },
  { href: "#run", label: "Run pipeline" },
  { href: "#tol", label: "Tolerances" },
  { href: "#cheats", label: "Threat model" },
  { href: "#schema", label: "Result schema" },
  { href: "#gov", label: "Governance" },
];

const PIPELINE_TIERS: {
  tag: string;
  title: string;
  ranked: boolean;
  icon: IconName;
  summary: string;
  details: string;
}[] = [
  {
    tag: "TIER 2A · THROUGHPUT",
    title: "sparklab",
    ranked: true,
    icon: "trending-up",
    summary: "Unmodified agent_bench.py throughput across C1, C4, and C8 (~16 min).",
    details: "Uses API usage tokens, requires both draftable and adversarial corpora, runs 3 repeats with 10s warmup + >= 45s measurement window per point, and bundles raw CSVs.",
  },
  {
    tag: "TIER 2B · ACCURACY",
    title: "tool-eval-bench",
    ranked: true,
    icon: "check-check",
    summary: "Hard Mode tool-calling accuracy at fixed seed 42.",
    details: "Evaluates both thinking modes against the same served model. At least 95% of the 109 scenarios must be gradable in each mode. The bot recomputes the scores from the reports.",
  },
  {
    tag: "TIER 2C · PROVENANCE",
    title: "Environment & integrity proof",
    ranked: true,
    icon: "file-signature",
    summary: "Hashes, clocks, tokenizer re-count, and idle-port proof.",
    details: "Records harness commits and tree SHA-256s, weight hashes for the declared revision, container digest, GPU clocks before/after, kernel error log, and ed25519 signature.",
  },
  {
    tag: "TIER 1 · OPTIONAL",
    title: "Dev smoke checks (--quick)",
    ranked: false,
    icon: "terminal",
    summary: "Fast ~2-minute local check while tuning your engine.",
    details: "Runs C1 + C4 for 1 repeat (15s window) and prints a local Markdown receipt. Never submitted or ranked on the leaderboard.",
  },
];

const THREAT_MODEL: {
  attack: string;
  defense: string;
  status: "caught" | "flagged" | "limit";
  statusLabel: string;
  icon: IconName;
}[] = [
  {
    attack: "Edit numbers after the run",
    defense: "The bundle and manifest are signed with ed25519, and the bot recomputes metrics from raw CSVs. Catches edits after signing, not a pre-fabricated CSV.",
    status: "caught",
    statusLabel: "Caught by bot",
    icon: "shield-check",
  },
  {
    attack: "Count tokens by words or characters",
    defense: "Tokens come from the server API usage field. The CLI re-counts them locally with the pinned tokenizer and records the match; the bot checks that report.",
    status: "caught",
    statusLabel: "Caught by bot",
    icon: "check",
  },
  {
    attack: "Cherry-pick only the fastest repeat or short bursts",
    defense: "Every repeat is stored in the bundle and the median is reported. The bot enforces >= 45s measurement windows (blocking --quick bursts), flags repeat spread over 5%, and fails over 10%.",
    status: "flagged",
    statusLabel: "Flagged / fails",
    icon: "triangle-alert",
  },
  {
    attack: "Game speculative decoding with easy text",
    defense: "Both draftable and adversarial corpora are mandatory. C4 and C8 combine both corpora before taking the median across repeats.",
    status: "caught",
    statusLabel: "Caught by design",
    icon: "scale",
  },
  {
    attack: "Serve different weights than claimed",
    defense: "Weight SHA-256s come from Hugging Face for the declared revision. They cannot prove which bytes sat in GPU memory, so models are shown as declared until independently re-run.",
    status: "limit",
    statusLabel: "Candid limit",
    icon: "info",
  },
  {
    attack: "Run a modified harness",
    defense: "The CLI records the pinned commit, clean git status, and a full file tree SHA-256 of each harness. The bot validates the report, not the remote host.",
    status: "limit",
    statusLabel: "Report checked",
    icon: "info",
  },
  {
    attack: "Verify your own run",
    defense: "The validator blocks verification by the same Hugging Face account or signing key. A second sockpuppet account could defeat this, so Verified is a rule on accounts and keys, not physical identity.",
    status: "limit",
    statusLabel: "Candid limit",
    icon: "user-check",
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

export default function Standard() {
  const hwCount = Object.keys(HARDWARE).length;
  const totalFields = Object.values(SCHEMA).reduce((sum, rows) => sum + rows.length, 0);
  const activeFields = totalFields - PLANNED_V02.size;

  return (
    <article className="space-y-12 pb-6">
      {/* Asymmetric Split Hero: Spec Manifesto + Jagged Spec Receipt */}
      <header className="grid items-start gap-8 lg:grid-cols-12">
        <div className="about-rise space-y-5 lg:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="scale" size={14} />
            ReceiptBench Standard · Spec v0.1
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            One rulebook. Pinned harnesses. Reproducible receipts.
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            The bot ranks a receipt as <span className="font-mono text-sm text-ink">Harness-valid</span> when its signed evidence and recomputed scores pass the checks. The harness runs on the submitter’s hardware. Independent re-runs can establish a higher trust level.
          </p>

          <nav aria-label="Standard sections" className="flex flex-wrap gap-2">
            {SECTION_JUMPS.map((s) => (
              <a key={s.href} href={s.href} className="social-pill text-xs">
                {s.label}
              </a>
            ))}
          </nav>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit a run
            </Link>
            <Link href="/about" className="btn-secondary">
              About ReceiptBench
            </Link>
            <Link href="/credits" className="btn-ghost">
              Harness licenses
              <Icon name="arrow-right" size={14} />
            </Link>
          </div>
        </div>

        {/* Signature Thermal Receipt: Spec v0.1 Summary */}
        <aside aria-label="Standard specification receipt" className="about-rise about-delay-1 lg:col-span-5">
          <div className="paper">
            <p className="paper-head">SPEC RECEIPT · V0.1</p>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <ReceiptRow k="Decode band" v="<= 5% drift" />
              <ReceiptRow k="TTFT band" v="<= 10% drift" />
              <ReceiptRow k="Tool-Eval band" v="<= 1.5 pts" />
              <ReceiptRow k="Window rule" v=">= 45s (10s warm)" />
              <ReceiptRow k="Repeat noise" v=">5% flag · >10% fail" />
            </dl>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              {HARNESSES.map((h) => (
                <ReceiptRow key={h.name} k={h.name} v={h.commit.slice(0, 7)} />
              ))}
              <ReceiptRow k="Schema fields" v={`${activeFields} active · ${PLANNED_V02.size} v0.2`} />
              <ReceiptRow k="Hardware tiers" v={`${hwCount - 1} classes + custom`} />
            </dl>
            <hr className="paper-rule" />
            <p className="text-center text-xs text-muted">
              MIT harnesses · Apache-2.0 code · CC-BY-4.0 results
            </p>
          </div>
        </aside>
      </header>

      {/* 1. Interactive Certification Ladder */}
      <section aria-labelledby="ladder" className="about-rise about-delay-2 space-y-4">
        <div>
          <h2 id="ladder" className="text-2xl font-bold tracking-tight text-ink">The certification ladder</h2>
          <p className="mt-1 text-sm text-muted">
            <span className="font-mono text-xs text-ink">Harness-valid</span> and above appear on public rankings. Select any stage to see what it proves and where its boundary stops.
          </p>
        </div>
        <TrustLadderInteractive />
      </section>

      {/* 2. What a Ranked Run Executes */}
      <section aria-labelledby="run" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="run" className="text-2xl font-bold tracking-tight text-ink">What a ranked run executes</h2>
            <p className="mt-1 text-sm text-muted">
              Three mandatory tiers produce every signed bundle; dev smoke checks stay local and unranked.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {HARNESSES.map((h) => (
              <a
                key={h.name}
                href={`${h.url}/tree/${h.commit}`}
                target="_blank"
                rel="noreferrer"
                className="social-pill gap-2 font-mono text-xs"
              >
                <Icon name="pin" size={13} className="text-gold" />
                <span>
                  {h.name}@{h.commit.slice(0, 7)}
                </span>
              </a>
            ))}
          </div>
        </div>

        <ol className="grid gap-4 sm:grid-cols-2">
          {PIPELINE_TIERS.map((t, idx) => (
            <li
              key={t.title}
              className="about-feature-card card flex flex-col justify-between space-y-3"
              style={{ animationDelay: `${idx * 65}ms` }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-gold">{t.tag}</span>
                  <span className={t.ranked ? "delta delta-good" : "req-pill text-[11px]"}>
                    {t.ranked ? "Ranked" : "Unranked"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                    <Icon name={t.icon} size={16} />
                  </span>
                  <h3 className="text-base font-semibold text-ink">{t.title}</h3>
                </div>
                <p className="text-sm font-medium text-ink">{t.summary}</p>
                <p className="text-sm leading-relaxed text-muted">{t.details}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="rounded-xl border border-line bg-panel p-4 text-sm text-muted">
          C4 and C8 use an aggregate estimate based on the median per-stream throughput from API usage, multiplied by concurrency. The score averages the two workloads for each repeat and reports the median across repeats. Older receipts may use the harness’s window aggregate.
        </div>
      </section>

      {/* 3. Interactive Verification Tolerances */}
      <section aria-labelledby="tol" className="space-y-4">
        <div>
          <h2 id="tol" className="text-2xl font-bold tracking-tight text-ink">Verification tolerances</h2>
          <p className="mt-1 text-sm text-muted">
            When a second contributor re-runs a claim on the same hardware class, all four bands must hold. There is no automated verification flow yet; maintainers record Verified matches by hand and physical hardware is not remotely attested.
          </p>
        </div>
        <ToleranceChecker />
      </section>

      {/* 4. Threat Model: Caught vs Candid Limits */}
      <section aria-labelledby="cheats" className="space-y-4">
        <div>
          <h2 id="cheats" className="text-2xl font-bold tracking-tight text-ink">Threat model: what gets caught vs. what does not</h2>
          <p className="mt-1 text-sm text-muted">
            Every benchmark has blind spots. Here are the 7 most common ways local benchmarks get gamed and exactly how ReceiptBench handles each one.
          </p>
        </div>

        <ul className="grid gap-4 md:grid-cols-2">
          {THREAT_MODEL.map((c, idx) => (
            <li
              key={c.attack}
              className="about-feature-card card space-y-2.5"
              style={{ animationDelay: `${idx * 45}ms` }}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                  <Icon
                    name={c.icon}
                    size={16}
                    className={
                      c.status === "caught"
                        ? "text-good"
                        : c.status === "flagged"
                          ? "text-gold"
                          : "text-muted"
                    }
                  />
                  <span>{c.attack}</span>
                </h3>
                <span
                  className={
                    c.status === "caught"
                      ? "delta delta-good"
                      : c.status === "flagged"
                        ? "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-xs font-semibold text-gold"
                        : "req-pill shrink-0 text-[11px]"
                  }
                  style={c.status === "flagged" ? { background: "var(--gold-soft)" } : undefined}
                >
                  {c.statusLabel}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-muted">{c.defense}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* 5. Interactive Result Schema Explorer */}
      <section aria-labelledby="schema" className="space-y-4">
        <div>
          <h2 id="schema" className="text-2xl font-bold tracking-tight text-ink">Result schema</h2>
          <p className="mt-1 text-sm text-muted">
            One JSON row per run in the public dataset. The CLI fills almost every field automatically. Fields marked{" "}
            <code className="font-mono text-xs text-ink">v0.2</code> (long-context prefill at 32k/128k/256k, needle, soak, kernel SHA-256s) are reserved in the schema and not captured by the CLI yet.
          </p>
        </div>
        <SchemaExplorer />
      </section>

      {/* 6. Licensing & Governance */}
      <section aria-labelledby="gov" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="gov" className="text-2xl font-bold tracking-tight text-ink">Licensing &amp; governance</h2>
          <Link href="/credits" className="prose-link inline-flex min-h-[44px] items-center text-sm sm:min-h-0">
            View full credits &amp; MIT texts &rarr;
          </Link>
        </div>

        <ul className="grid gap-4 md:grid-cols-3">
          <li className="card space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Icon name="folder-git-2" size={16} className="text-gold" />
              Apache-2.0 code
            </div>
            <p className="text-sm text-muted">
              The ReceiptBench website, validator bot, and Python CLI are Apache-2.0 licensed and open for inspection or forks.
            </p>
          </li>
          <li className="card space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Icon name="database" size={16} className="text-gold" />
              CC-BY-4.0 results
            </div>
            <p className="text-sm text-muted">
              Signed runs and raw harness outputs live in the public Hugging Face dataset under CC-BY-4.0 so anyone can re-analyze them.
            </p>
          </li>
          <li className="card space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Icon name="shield-check" size={16} className="text-gold" />
              MIT harnesses, zero weight hosting
            </div>
            <p className="text-sm text-muted">
              Both upstream harnesses are MIT and run unmodified by commit. Models are referenced by Hugging Face repo and SHA; weights are never rehosted.
            </p>
          </li>
        </ul>

        <div className="card space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Icon name="file-signature" size={16} className="text-gold" />
            Dataset &amp; maintainer guardrails (no backdoor edits)
          </div>
          <p className="text-sm leading-relaxed text-muted">
            Submissions arrive only as Hugging Face pull requests; direct pushes to <code className="font-mono text-xs text-ink">main</code> are blocked even for maintainers. Only the hash-pinned <code className="font-mono text-xs text-ink">Check submissions</code> GitHub Action can commit validated runs to <code className="font-mono text-xs text-ink">runs.jsonl</code>, keys pin on first use in <code className="font-mono text-xs text-ink">keys.json</code>, and every <code className="font-mono text-xs text-ink">promote</code>, <code className="font-mono text-xs text-ink">hide</code>, or <code className="font-mono text-xs text-ink">delete</code> action logs a public reason to <code className="font-mono text-xs text-ink">audit.jsonl</code>.
          </p>
        </div>
      </section>
    </article>
  );
}
