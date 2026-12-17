import type { Metadata } from "next";
import Link from "next/link";
import { Attribution, Methods } from "@/components/Methods";
import { TrustLadderInteractive } from "@/components/AboutInteractive";
import { Icon, type IconName } from "@/components/Icon";
import { SchemaExplorer, ToleranceChecker } from "@/components/StandardInteractive";
import { HARNESSES } from "@/lib/harnesses";
import { HARDWARE } from "@/lib/hardware";
import { INDEX_ANCHORS, RANK_TILTS } from "@/lib/ranking";
import { datasetUrl, SITE } from "@/lib/site";

export const metadata: Metadata = { title: "The standard" };

const SECTION_JUMPS = [
  { href: "#ranking", label: "ReceiptIndex v0.8" },
  { href: "#on-time", label: "On-time pilot" },
  { href: "#attribution", label: "Who built what" },
  { href: "#ladder", label: "Trust ladder" },
  { href: "#run", label: "Run pipeline" },
  { href: "#fidelity", label: "Fidelity & 32K replay" },
  { href: "#ranking-v07", label: "v0.7 scoring" },
  { href: "#ranking-v06", label: "v0.6 scoring" },
  { href: "#ranking-v05", label: "v0.5 scoring" },
  { href: "#ranking-v04", label: "v0.4 scoring" },
  { href: "#ranking-v03", label: "v0.3 presets" },
  { href: "#tol", label: "Tolerances" },
  { href: "#cheats", label: "Threat model" },
  { href: "#schema", label: "Result schema" },
  { href: "#gov", label: "Governance" },
];

const RANKING_RATIONALE: {
  title: string;
  formula: string;
  reason: string;
  icon: IconName;
}[] = [
  {
    title: "Four explicit pillars on a 0-100 scale",
    formula: "Quality & Fidelity 40 + Decode 25 + Concurrency 20 + Lat & 32K 15",
    reason: "Every point is transparent and additive. The Balanced preset allocates 40 pts to Quality & Fidelity (32 Tool-Eval Hard + 8 Fidelity tier / same-family ΔNLL), 25 pts to Decode (15 draftable + 10 adversarial), 20 pts to Concurrency (10 C4 + 10 C8), and 15 pts to Latency, 32K Context & Stability (6 TTFT + 4.5 32K prefill/replay + 4.5 stability).",
    icon: "sliders",
  },
  {
    title: "Fidelity & 32K replay reward real serving quality",
    formula: "Lossless 100% · Calibrated 80% · Lossy 45% + same-family ΔNLL · 32K prefill/replay",
    reason: "Higher-precision checkpoints read more memory per token and slow raw decode down, while aggressive <4 bpw quants run faster at higher quantization loss. Scoring Fidelity tier (plus same-family ΔNLL, never raw cross-model NLL) and 32K cold prefill / warm prefix replay ensures cleaner precision and fast multi-turn caches earn credit instead of being penalized.",
    icon: "trending-up",
  },
  {
    title: "How the quality gate affects scores",
    formula: `gate = Tool-Eval >= ${INDEX_ANCHORS.qualityGate} ? 1.0 : (Tool-Eval / ${INDEX_ANCHORS.qualityGate})^2`,
    reason: "Below 70 Tool-Eval points, the v0.3 formula reduces fidelity, output, concurrency, wait and context points by the quality gate factor.",
    icon: "check-check",
  },
  {
    title: "Raw sorts, Min Tool-Eval, and Pareto Frontier",
    formula: "Choose a workload, apply limits, then compare the eligible receipts.",
    reason: "The frontier uses both chart axes. A different deadline, prompt set or quality requirement can change the result.",
    icon: "star",
  },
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
    summary: "A 2–3 minute local check for tuning your engine.",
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
    defense: "The bot checks the Ed25519-signed manifest and each file hash, then recomputes scores from the raw evidence. This checks file integrity after signing. The original measurements still come from the submitter’s server.",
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
    defense: "Weight hashes identify the declared Hugging Face revision. Which weights ran on the server remains a submitter declaration. Independent reruns can provide separate evidence about the score.",
    status: "limit",
    statusLabel: "Candid limit",
    icon: "info",
  },
  {
    attack: "Run a modified harness",
    defense: "The CLI records each harness commit, its clean worktree status, and a hash of its file tree. The bot checks the reported provenance from the submitter’s machine.",
    status: "limit",
    statusLabel: "Report checked",
    icon: "info",
  },
  {
    attack: "Verify your own run",
    defense: "A qualifying rerun uses a different Hugging Face account and signing key. Maintainers review that evidence when recording Verified results.",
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
            How ReceiptBench measures and ranks a run
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            ReceiptIndex v0.8 splits 100 points across quality &amp; safety (70), smoothness (12), speed (10), and long context (8).
            83 points are measured today on bundle/1 receipts; 11 await CLI 0.4.0 and 6 long-prompt points stay held out for parity.
            The benchmark still follows Spec v0.1, and v0.7 stays saved under View options.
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
              <ReceiptRow k="Default score" v="ReceiptIndex v0.8" />
              <ReceiptRow k="Overall" v="100 pts (83 live)" />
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
              <ReceiptRow k="Hardware classes" v={`${hwCount - 1} + custom`} />
            </dl>
            <hr className="paper-rule" />
            <p className="text-center text-xs text-muted">
              MIT harnesses · Apache-2.0 code · CC-BY-4.0 results
            </p>
          </div>
        </aside>
      </header>
      <Methods />
      <Attribution />

      {/* 1. Interactive Certification Ladder */}
      <section aria-labelledby="ladder" className="about-rise about-delay-2 space-y-4">
        <div>
          <h2 id="ladder" className="text-2xl font-bold tracking-tight text-ink">The certification ladder</h2>
          <p className="mt-1 text-sm text-muted">
            A receipt earns <span className="font-mono text-xs text-ink">Harness-valid</span> status after its signed evidence and recomputed scores pass. A receipt can keep this status even when it lacks measurements for ReceiptIndex.
          </p>
        </div>
        <TrustLadderInteractive />
        <details className="disclosure">
          <summary>How does model source verification differ from run certification?</summary>
          <p className="mt-3 text-sm text-muted">
            Open Evidence → Model source on receipts from CLI 0.3.2 or later. <strong>Verified</strong> means the declared checkpoint has corroborating evidence.
            {" "}<strong>Detected</strong> means the CLI inferred a likely source or the contributor picked one.
            {" "}<strong>Unknown</strong> means evidence is missing or conflicting. These labels cannot prove which weights were loaded.
            They do not affect scores or certification. A Verified run still requires an independent rerun.
          </p>
        </details>
      </section>

      {/* 2. What a Ranked Run Executes */}
      <section aria-labelledby="run" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="run" className="text-2xl font-bold tracking-tight text-ink">What a ranked run executes</h2>
            <p className="mt-1 text-sm text-muted">
              A Certified run measures throughput and tool accuracy and records how the results were produced. The optional smoke check runs locally.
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
          C4 and C8 use an aggregate estimate based on the median per-stream throughput from API usage, multiplied by concurrency. ReceiptBench averages the two workloads for each repeat and reports the median across repeats. Older receipts may use the harness’s window aggregate.
          <p className="mt-2">
            Try the <a className="prose-link" href="/dual-spark">Dual Spark calculator</a> to compare eight-stream targets
            with the latest public C8 result for any listed model family on two DGX Sparks. Its example rounds have no effect on rankings.
          </p>
        </div>
      </section>

      {/* 2B. Fidelity Tiers, Optional ΔNLL, and 32K Prefix-Cache Replay */}
      <section aria-labelledby="fidelity" className="space-y-4">
        <div>
          <h2 id="fidelity" className="text-2xl font-bold tracking-tight text-ink">Fidelity tiers &amp; 32K prefix-cache replay</h2>
          <p className="mt-1 text-sm text-muted">
            CLI v0.3+ records two complementary signals alongside SparkLab and Tool-Eval without breaking backward compatibility with existing Spec v0.1 receipts. Inspired by{" "}
            <a href="https://enntity.github.io/sparkmodelbench/" target="_blank" rel="noreferrer" className="prose-link">Enntity Labs SparkModelBench</a>{" "}
            and <a href="https://github.com/alexellis/rigmark" target="_blank" rel="noreferrer" className="prose-link">RigMark</a>.
          </p>
        </div>

        <ul className="grid gap-4 md:grid-cols-2">
          <li className="about-feature-card card space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-gold">
                <Icon name="shield-check" size={16} />
              </span>
              <h3 className="text-base font-semibold text-ink">Fidelity tiers &amp; optional teacher-forced ΔNLL</h3>
            </div>
            <p className="text-sm leading-relaxed text-muted">
              Every run carries a transparent precision tier: <span className="font-mono text-xs text-ink">Lossless</span> (unmodified BF16/FP16 weights + full-precision KV), <span className="font-mono text-xs text-ink">Calibrated</span> (standard 4–8 bit checkpoints like FP8, NVFP4, EXL3 4bpw, Q4–Q8), or <span className="font-mono text-xs text-ink">Lossy</span> (&lt;4 bpw quants such as 2–3 bpw EXL3/EAQ/IQ2/IQ3 or 4-bit KV). Legacy v0.1 receipts display an inferred tier from their declared quant. When the server exposes prompt logprobs on <code className="font-mono text-xs text-ink">/v1/completions</code>, the CLI also measures mean NLL on a frozen v1 corpus so the leaderboard can show live ΔNLL against the highest-fidelity run in that model family. A lone NLL measurement references itself and provides no independent comparison. Engines without prompt logprobs record <code className="font-mono text-xs text-ink">unverified</code> and remain 100% eligible for Certified ranking.
            </p>
          </li>
          <li className="about-feature-card card space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-gold">
                <Icon name="history" size={16} />
              </span>
              <h3 className="text-base font-semibold text-ink">32K prefix-cache replay TTFT</h3>
            </div>
            <p className="text-sm leading-relaxed text-muted">
              The receipt shows cold 32K prefill beside decode speed. Prefill measures the input rate before output begins. Decode measures output speed. The 32K label is a target. Check the recorded length for the actual token count. Missing results show “Not recorded”. The optional probe uses a long shared prefix with two different follow-up questions. It records first-token waits for the initial request and the replay, plus the reported prompt length when available. The server may tokenize the prefix differently. A faster second response alone cannot confirm a cache hit.
            </p>
          </li>
        </ul>
      </section>

      <section aria-labelledby="ranking-v03" className="space-y-4">
        <div>
          <h2 id="ranking-v03" className="text-2xl font-bold tracking-tight text-ink">ReceiptIndex v0.3 · Previous scoring</h2>
          <p className="mt-1 text-sm text-muted">
            Saved links to <Link href="/?m=balanced" className="prose-link">Balanced</Link>,{" "}
            <Link href="/?m=speed" className="prose-link">Speed</Link> and{" "}
            <Link href="/?m=quality" className="prose-link">Quality</Link> still use the original 100-point scale.
            These presets use the published thinking-off grade, fixed targets and the full reference pool even when you filter.
            Compare scores within one version and preset. <a href="#ranking" className="prose-link">See how v0.8 works</a> or <a href="#ranking-v07" className="prose-link">v0.7</a>.
          </p>
        </div>

        <p className="text-sm text-muted">
          <strong>Why two percentages can differ.</strong> Certification, v0.4 and v0.5 measure the largest distance
          from the average within each workload. In v0.6 and v0.7 this spread earns no points. The v0.3 presets use that recorded summary when available.
          Without it, they use the widest range (fastest minus slowest, divided by the mean) across the
          available single-chat and combined throughput series. A range above 10% can still pass the
          certification check. For example, <Link href="/run/d0b3a6dd-930b-434e-a093-4de28cc5c802" className="prose-link">receipt #12</Link>{" "}
          has a 6.1% maximum deviation and a 10.3% v0.3 range.
        </p>

        <details className="space-y-4">
          <summary className="cursor-pointer py-2 font-semibold">Show the v0.3 formulas, weights and tie rules</summary>
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">Open scoring formula</span>
            <span className="font-mono text-xs text-muted">Fixed anchors -&gt; exact 100.0 on every tilt</span>
          </div>
          <pre className="cmd text-xs sm:text-sm" tabIndex={0}>
            <code>{`gate        = Tool-Eval >= ${INDEX_ANCHORS.qualityGate} ? 1.0 : (Tool-Eval / ${INDEX_ANCHORS.qualityGate})^2
ToolEval    = w_TE * (tilt == "quality" ? (Tool-Eval / 100)^4 : Tool-Eval / 100)
Fidelity    = w_F  * clamp(tier_base + same_family_delta_nll_adj, 0.15, 1.0) * gate
              where tier_base = Lossless 1.00 | Calibrated 0.80 | Lossy 0.45
              and ΔNLL adj (same model family only) = +0.10 (<= 0.005) .. 0 (0.03) .. -0.25
Decode      = w_D  * (0.6 * min(1, C1 / ${INDEX_ANCHORS.c1Draft}) + 0.4 * min(1, C1_adv / ${INDEX_ANCHORS.c1Adv})) * gate
Concurrency = w_C  * (0.5 * min(1, C4 / ${INDEX_ANCHORS.c4}) + 0.5 * min(1, C8 / ${INDEX_ANCHORS.c8})) * gate
TTFT        = (0.4 * w_L) * (TTFT <= ${INDEX_ANCHORS.ttftFreeMs} ? 1 : 1 / (1 + (TTFT - ${INDEX_ANCHORS.ttftFreeMs}) / ${INDEX_ANCHORS.ttftHalfMs})) * gate
Context32K  = (0.3 * w_L) * (0.5 * min(1, Prefill32K / ${INDEX_ANCHORS.prefill32kToks}) + 0.5 * replay_factor(<= ${INDEX_ANCHORS.replay32kFreeMs}ms -> 1, half +${INDEX_ANCHORS.replay32kHalfMs}ms)) * gate
              (legacy / <34K runs without 32K telemetry receive ${Math.round(INDEX_ANCHORS.context32kMissingFactor * 100)}% base credit)
Stability   = (0.3 * w_L) * spread_factor(<= ${INDEX_ANCHORS.spreadFreePct}% -> 1, ${INDEX_ANCHORS.spreadZeroPct}% -> 0) * (errors == 0 ? 1 : 0) * (throttled ? 0.5 : 1)
Index       = ToolEval + Fidelity + Decode + Concurrency + TTFT + Context32K + Stability`}</code>
          </pre>
          <p className="text-xs leading-relaxed text-muted">
            Balanced (<code className="font-mono text-ink">40/25/20/15</code>, with Quality split <code className="font-mono text-ink">32 Tool-Eval + 8 Fidelity</code>) is the first custom preset. Speed (<code className="font-mono text-ink">25/35/25/15</code>, <code className="font-mono text-ink">20 + 5</code>) puts 60 points on throughput and concurrency; Quality (<code className="font-mono text-ink">70/10/10/10</code>, <code className="font-mono text-ink">60 (^4) + 10</code>) lets higher-accuracy, higher-precision frontier setups lead cleanly over faster lossy quants. Raw NLL is <strong>never</strong> compared across different model families because tokenizers differ; only same-family ΔNLL adjusts Fidelity. Legacy receipts omitting <code className="font-mono text-ink">C1_adv</code> or <code className="font-mono text-ink">C8</code> re-weight within that pillar, while missing <code className="font-mono text-ink">TTFT</code>, <code className="font-mono text-ink">32K context</code>, or repeat arrays receive conservative partial credit (50% / 35% / 70%).
          </p>
        </div>

        <ul className="grid gap-4 md:grid-cols-3">
          {RANK_TILTS.map((t) => (
            <li key={t.value} className="card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-ink">{t.label} tilt</h3>
                <span className={t.value === "balanced" ? "delta delta-good" : "req-pill text-[11px]"}>
                  {t.value === "balanced" ? `Balanced · ${t.splitLabel}` : t.splitLabel}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-muted">{t.summary}</p>
            </li>
          ))}
        </ul>

        <div className="card space-y-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Index weights">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-ink">Pillar grading &amp; tilt weights (0-100)</h3>
            <span className="font-mono text-xs text-muted">Applies to v0.3 only</span>
          </div>
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                <th scope="col" className="py-2 pr-3">Pillar</th>
                <th scope="col" className="py-2 pr-3">What is graded &amp; 100% anchor</th>
                <th scope="col" className="py-2 px-2 text-right font-mono">Speed</th>
                <th scope="col" className="py-2 px-2 text-right font-mono text-gold">Balanced</th>
                <th scope="col" className="py-2 pl-2 text-right font-mono">Quality</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-ink whitespace-nowrap">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500 align-middle" aria-hidden="true" />
                  Quality &amp; Fidelity
                </td>
                <td className="py-2.5 pr-3 text-muted">
                  Tool-Eval Hard (32/20/60 pts; <code className="font-mono text-ink">(score/100)^4</code> on Quality tilt) + Fidelity (8/5/10 pts: Lossless 100%, Calibrated 80%, Lossy 45%, adjusted by same-family ΔNLL when measured). Runs under 70 trigger the quadratic gate on fidelity, speed, TTFT, and 32K context.
                </td>
                <td className="py-2.5 px-2 text-right font-mono">25</td>
                <td className="py-2.5 px-2 text-right font-mono font-semibold text-ink">40</td>
                <td className="py-2.5 pl-2 text-right font-mono">70</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-ink whitespace-nowrap">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-sky-500 align-middle" aria-hidden="true" />
                  Decode
                </td>
                <td className="py-2.5 pr-3 text-muted">
                  60% C1 draftable (anchor <code className="font-mono text-ink">&gt;={INDEX_ANCHORS.c1Draft} tok/s</code>) + 40% C1 adversarial (anchor <code className="font-mono text-ink">&gt;={INDEX_ANCHORS.c1Adv} tok/s</code>), capped at 100% each.
                </td>
                <td className="py-2.5 px-2 text-right font-mono">35</td>
                <td className="py-2.5 px-2 text-right font-mono font-semibold text-ink">25</td>
                <td className="py-2.5 pl-2 text-right font-mono">10</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-ink whitespace-nowrap">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-amber-500 align-middle" aria-hidden="true" />
                  Concurrency
                </td>
                <td className="py-2.5 pr-3 text-muted">
                  50% C4 aggregate (anchor <code className="font-mono text-ink">&gt;={INDEX_ANCHORS.c4} tok/s</code>) + 50% C8 aggregate (anchor <code className="font-mono text-ink">&gt;={INDEX_ANCHORS.c8} tok/s</code>), capped at 100% each.
                </td>
                <td className="py-2.5 px-2 text-right font-mono">25</td>
                <td className="py-2.5 px-2 text-right font-mono font-semibold text-ink">20</td>
                <td className="py-2.5 pl-2 text-right font-mono">10</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-ink whitespace-nowrap">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm bg-violet-500 align-middle" aria-hidden="true" />
                  Lat, 32K &amp; Stab
                </td>
                <td className="py-2.5 pr-3 text-muted">
                  40% short TTFT p50 (<code className="font-mono text-ink">&lt;={INDEX_ANCHORS.ttftFreeMs} ms</code>, halves at +{INDEX_ANCHORS.ttftHalfMs} ms) + 30% 32K Context (cold prefill <code className="font-mono text-ink">&gt;={INDEX_ANCHORS.prefill32kToks} tok/s</code> &amp; warm replay <code className="font-mono text-ink">&lt;={INDEX_ANCHORS.replay32kFreeMs} ms</code>; 35% base if omitted) + 30% Stability (<code className="font-mono text-ink">&lt;={INDEX_ANCHORS.spreadFreePct}%</code> spread, 0 errors, 0 thermal throttle).
                </td>
                <td className="py-2.5 px-2 text-right font-mono">15</td>
                <td className="py-2.5 px-2 text-right font-mono font-semibold text-ink">15</td>
                <td className="py-2.5 pl-2 text-right font-mono">10</td>
              </tr>
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong font-mono text-xs font-semibold text-ink">
                <td className="pt-2.5 pr-3" colSpan={2}>Total v0.3 ceiling</td>
                <td className="pt-2.5 px-2 text-right">100</td>
                <td className="pt-2.5 px-2 text-right text-gold">100</td>
                <td className="pt-2.5 pl-2 text-right">100</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <ul className="grid gap-4 md:grid-cols-2">
          {RANKING_RATIONALE.map((r) => (
            <li key={r.title} className="about-feature-card card space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-gold">
                  <Icon name={r.icon} size={16} />
                </span>
                <h3 className="text-base font-semibold text-ink">{r.title}</h3>
              </div>
              <p className="font-mono text-xs text-ink">{r.formula}</p>
              <p className="text-sm leading-relaxed text-muted">{r.reason}</p>
            </li>
          ))}
        </ul>

        <div className="rounded-xl border border-line bg-panel p-4 text-sm text-muted">
          <strong className="font-semibold text-ink">ReceiptIndex v0.3 ties on receipts (=)</strong> The v0.3 board ranks numeric values. The legacy rank on an individual receipt also groups nearby scores. These groups use each run’s measured throughput repeat spread (<code className="font-mono text-xs text-ink">max(1.5%, ((w_D + w_C) / 100) * repeat_spread)</code>, defaulting to 5% repeat spread if repeat arrays are absent). Runs that land within that band share a tied rank (<code className="font-mono text-xs text-ink">=1</code>, <code className="font-mono text-xs text-ink">=2</code>) instead of claiming a false win.
        </div>
        </details>
      </section>

      {/* 4. Interactive Verification Tolerances */}
      <section aria-labelledby="tol" className="space-y-4">
        <div>
          <h2 id="tol" className="text-2xl font-bold tracking-tight text-ink">Verification tolerances</h2>
          <p className="mt-1 text-sm text-muted">
            A rerun needs a different contributor and signing key, the same model revision and hardware class, and results within tolerance. A maintainer records the verification. The hardware class remains a submitter declaration.
          </p>
        </div>
        <ToleranceChecker />
      </section>

      {/* 4. Threat Model: Caught vs Candid Limits */}
      <section aria-labelledby="cheats" className="space-y-4">
        <div>
          <h2 id="cheats" className="text-2xl font-bold tracking-tight text-ink">What the checks cover</h2>
          <p className="mt-1 text-sm text-muted">
            Benchmarks run on the submitter’s hardware. These checks establish what the published evidence can support.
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
            Each line in <a href={`${datasetUrl()}/blob/main/runs.jsonl`} className="prose-link font-mono text-xs">runs.jsonl</a> summarizes a public receipt. Dotted names identify nested fields. The original reports and signature (<code className="font-mono text-xs text-ink">manifest.sig</code>) are in the signed <code className="font-mono text-xs text-ink">.rbz</code> archive. See the{" "}
            <a href={`${SITE.repo}/blob/main/docs/bundle-v2-schema.md`} className="prose-link">bundle/2 schema and ingest spec</a> for CLI 0.4.0 archive files, validation bounds, and anti-spoofing rules.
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
            How the public dataset is maintained
          </div>
          <p className="text-sm leading-relaxed text-muted">
            Submitters send bundles through Hugging Face pull requests. The <code className="font-mono text-xs text-ink">Check submissions</code> GitHub Action checks each bundle and adds a ranked row when it passes. Signing keys are pinned on first use in <code className="font-mono text-xs text-ink">keys.json</code>. Listing changes such as promotions, hides, and deletions record a public reason in <code className="font-mono text-xs text-ink">audit.jsonl</code>.
          </p>
        </div>
      </section>
    </article>
  );
}
