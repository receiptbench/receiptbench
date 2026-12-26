import type { Metadata } from "next";
import Link from "next/link";
import { ChangelogTimeline, type ChangelogEntry } from "@/components/ChangelogInteractive";
import { Icon } from "@/components/Icon";
import { HARNESSES } from "@/lib/harnesses";
import { HARDWARE } from "@/lib/hardware";
import { CLI_REF, SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Changelog" };

const ENTRIES: ChangelogEntry[] = [
  {
    id: "build-history",
    version: "Site",
    date: "2026-12-26",
    title: "One rank per build",
    scopes: ["site"],
    items: [
      {
        scope: "site",
        text: "Latest ranks the newest qualifying revision, even when it scores lower. Expand a build to see score changes or compare versions. All runs keeps every published leaderboard receipt available.",
      },
      {
        scope: "site",
        text: "Numbered receipt stubs mark the top three on each rig. Color groups related measurements. Rankings can move as older runs leave the ranking pool. Scores are unchanged.",
      },
    ],
  },
  {
    id: "leaderboard-clean-passes",
    version: "Site",
    date: "2026-12-26",
    title: "Compare builds by clean passes",
    scopes: ["site"],
    items: [
      {
        scope: "site",
        text: "Filter by model, then sort by tasks that passed without warnings in both thinking modes within your time limit. Expand a build to see what missed. Scores and rig ranks stay the same.",
      },
      {
        scope: "site",
        text: "Spark receipts link to the corresponding SparkModelBench hardware tier and, when known, model family. Each board keeps its own score.",
      },
    ],
  },
  {
    id: "cli-v0-4-1",
    version: "cli-v0.4.1",
    date: "2026-12-26",
    title: "Tool latency and four-lane fairness diagnostics",
    scopes: ["cli", "site"],
    items: [
      {
        scope: "cli",
        text: "Full runs now show how long the model takes to request the next tool after each of five mock results. They also report how long each of four requests waits for output, how fast it finishes, and how many streams overlap. These diagnostics do not affect rankings.",
      },
      {
        scope: "site",
        text: "Install commands, reproduction steps and agent prompts now use CLI 0.4.1 from PyPI.",
      },
    ],
  },
  {
    id: "cli-v0-4-0",
    version: "cli-v0.4.0",
    date: "2026-12-17",
    title: "receiptbench-bundle/2 probes, structured disclosure, and ingest readiness",
    scopes: ["cli", "standard", "site"],
    items: [
      {
        scope: "cli",
        text: "Implemented receiptbench-bundle/2 with zero new Python dependencies: passive loopback SSE smoothness observer (TTFT p95/p99, ITL chunk percentiles, TBT, burst ratio, malformed vs keep-alive separation), staggered 4x16K mixed prefill+decode probe, 32K replay cache-reuse and greedy first-8-token parity, C8-vs-C1 greedy batch parity, 3-image CC0 vision sanity probe, context-boundary probe, all-rank GPU provenance (hashed UUIDs), and explicit 5-component error counts.",
      },
      {
        scope: "standard",
        text: "Added structured disclosure.json (strictly allowlisted non-secret serving flags, streaming local weight SHA-256 manifest, setup completeness, and optional routing disclosure) and documented the full schema, validator bounds, and anti-spoofing rules in docs/bundle-v2-schema.md. Existing bundle/1 receipts stay 100% valid.",
      },
      {
        scope: "site",
        text: "Added bot ingest, strict row sanitization, bundle/2 receipt badges, and a full 100-point cutover gate indicator on Scoring comparison. Website copy-paste commands and agent prompts now use CLI 0.4.0 from PyPI, while the shared leaderboard stays on the 83/100 baseline until 3 independent submitters publish 5 full bundle/2 runs spanning Exact and Approximate.",
      },
    ],
  },
  {
    id: "receiptindex-v08",
    version: "ReceiptIndex v0.8",
    date: "2026-12-17",
    title: "Quality-first 70 / 12 / 10 / 8 scoring, dual thinking modes, and divisions",
    scopes: ["site", "standard"],
    items: [
      {
        scope: "standard",
        text: "v0.8 splits 100 points across quality & safety (70), smoothness & tail latency (12), speed (10), and long context (8). Both thinking off and thinking on earn 35 points each with 1.5x weight on hard tasks (fixed denominator 129). Safety warnings subtract 0.50 per mode, ungraded tasks subtract 1.50, and 5 or more warnings in either mode cap the score at 75.",
      },
      {
        scope: "standard",
        text: "83 of 100 points are measured on all current bundle/1 receipts and scaled to 100. 11 new telemetry points (tail smoothness and verified context) await CLI 0.4.0, and 6 long-prompt 32K points stay held out of the shared board until every run records cache-reuse parity. Missing fields are excluded from the denominator, never scored as zero.",
      },
      {
        scope: "site",
        text: "The leaderboard now defaults to v0.8 with read-only routing division labels (Exact, Approximate, Undisclosed; zero bonus points). Scoring comparison shows v0.7 vs v0.8 side by side plus a separate 89/100 slice for CLI 0.3.0+ runs with 32K timings. v0.7, v0.6, v0.5, and v0.4 stay frozen in View options.",
      },
      {
        scope: "standard",
        text: "A 7-day open feedback window runs through December 24, 2026 before CLI 0.4.0 locks bundle/2. Existing signed receipts, certification, and Tool-Eval grades are unchanged.",
      },
    ],
  },
  {
    id: "receiptindex-v07",
    version: "ReceiptIndex v0.7",
    date: "2026-12-15",
    title: "Accuracy now carries 90 of 100 points",
    scopes: ["site", "standard"],
    items: [
      { scope: "standard", text: "Fully correct tasks earn up to 90 points for accuracy and 10 for task speed. The same 109 tasks and timing rules apply. Long-prompt measurements remain separate." },
      { scope: "site", text: "The leaderboard now opens on v0.7. Use View options to see v0.6, v0.5 or v0.4 on their original 90-point scales. Existing receipts need no rerun." },
      { scope: "site", text: "Scoring comparison shows v0.6, v0.6 rescaled to 100 and v0.7 side by side. Rescaling alone preserves every rank. The new weights can change close races." },
    ],
  },
  {
    id: "cli-v0-3-2",
    version: "cli-v0.3.2",
    date: "2026-12-15",
    title: "See the declared model release and its source",
    scopes: ["cli", "site"],
    items: [
      { scope: "cli", text: "The CLI checks local metadata and the pinned Hugging Face model card. If a Certified run offers upstream models, choose one or press Enter for Unknown. Snapshot mismatches stay Unknown." },
      { scope: "site", text: "Release labels appear beside model names. On new receipts, open Evidence → Model source to see Verified, Detected or Unknown and the supporting evidence. These labels are separate from run certification." },
      { scope: "site", text: "Website commands and agent prompts use CLI 0.3.2. Earlier receipts, scores and rankings are unchanged." },
    ],
  },
  {
    id: "cli-v0-3-1",
    version: "cli-v0.3.1",
    date: "2026-12-15",
    title: "Check your benchmark version and select the right model",
    scopes: ["cli", "site"],
    items: [
      { scope: "cli", text: "Run receiptbench versions to see the installed CLI, benchmark commits and bundle format. Add --json for scripts. The benchmark commits and bundle format are unchanged." },
      { scope: "cli", text: "On servers with several models, the CLI checks metadata for the selected model. Use --served-model with the exact ID from /v1/models. Preflight and receipt checks give clearer guidance when something is missing." },
      { scope: "site", text: "Local runs, submissions and agent prompts use CLI 0.3.1. Existing receipts keep their original CLI version and remain eligible for ReceiptIndex v0.6 scoring." },
    ],
  },
  {
    id: "receiptindex-v06",
    version: "ReceiptIndex v0.6",
    date: "2026-12-15",
    title: "Accuracy carries 80 of 90 points",
    scopes: ["site", "standard"],
    items: [
      {
        scope: "standard",
        text: "All 109 tool tasks count equally with thinking off. Fully correct answers earn accuracy points and up to 10 points in total for task speed. Speed credit decreases gradually after two seconds.",
      },
      {
        scope: "site",
        text: "The leaderboard opens on v0.6. Chat speed, shared throughput and repeat stability remain available as separate measurements. Use View options to compare runs under v0.5 or v0.4.",
      },
      {
        scope: "standard",
        text: "The score remains provisional with 10 long-prompt points pending. Signed measurements, evidence requirements, certification and Tool-Eval grades stay the same.",
      },
    ],
  },
  {
    id: "receiptindex-v05",
    version: "ReceiptIndex v0.5",
    date: "2026-12-13",
    title: "A clearer view of speed, correct tasks and setup differences",
    scopes: ["site", "standard"],
    items: [
      {scope:"standard",text:"The four throughput tests now use the square root of the fraction of target speed, capped at full credit. Half speed earns 70.7%. The targets, first-token wait, weights and 90-point total stay fixed. Long-prompt comprehension is still pending."},
      {scope:"site",text:"Browse every recipe by model or overall rank. Filtering keeps hardware ranks fixed for v0.5 and v0.4. Check marks highlight leaders and ties. Yellow shows a gap of one or two tasks."},
      {scope:"site",text:"Open a score to inspect the task map, warning details, sampler settings and cold prefill beside decode rates. Compare up to three runs and switch versions. New shared links and exports identify their scoring formula."},
      {scope:"standard",text:"The Standard includes a speed calculator and a worked comparison. Previous v0.4 and v0.3 scores remain available. This release leaves signed evidence and certification unchanged."},
    ],
  },
  {
    id: "receiptindex-v04",
    version: "ReceiptIndex v0.4",
    date: "2026-12-13",
    title: "The leaderboard opens on a provisional score out of 90",
    scopes: ["site", "standard"],
    items: [
      {
        scope: "standard",
        text: "Tool use earns up to 50 points, completion time on correct tasks 15, single-user performance 10, shared throughput 10 and stability 5. Hard tasks carry more weight.",
      },
      {
        scope: "standard",
        text: "The 10 long-prompt points are pending for everyone. Only some runs measured the waits and none graded document understanding. A missing required measurement for the other five categories leaves the score unavailable.",
      },
      {
        scope: "site",
        text: "Saved links to v0.3 still show the original 100-point presets. The new ranking leaves signed receipts, certification and published Tool-Eval grades unchanged.",
      },
    ],
  },
  {
    id: "on-time-pilot",
    version: "Site · Pilot 1",
    date: "2026-12-13",
    title: "Tasks completed on time and workload comparisons",
    scopes: ["site", "standard"],
    items: [
      {scope:"site", text:"The On time tab starts at 10 seconds per task. In the original two-Spark results with thinking off, #12 led at 10 seconds and #11 at 30 seconds."},
      {scope:"standard", text:"The timing pilot uses full passes and scheduled tasks. It leaves the published Tool-Eval grade, certification and ReceiptIndex v0.3 intact. Exact ties share a place on the board."},
      {scope:"site", text:"The repeat chart separates first-token waits from throughput checks. Comparisons show missing setup details and link back to the original receipts."},
    ],
  },
  {
    id: "dual-spark-models",
    version: "Site",
    date: "2026-12-13",
    title: "Compare dual Spark targets by model family",
    scopes: ["site"],
    items: [
      {
        scope: "site",
        text: "The Dual Spark calculator adds a model family when its first ranked, listed receipt with a positive C8 result and an acceptance timestamp appears in the public index. It groups variants the same way as the leaderboard.",
      },
      {
        scope: "site",
        text: "Switching models keeps your target and inputs. The comparison uses the selected family’s latest eligible receipt to show the throughput gap and estimated time for the same number of tokens. The expert-round example keeps its own assumptions.",
      },
      {
        scope: "site",
        text: "Scenario links now include the model family. Earlier links still select DeepSeek V4.1 Flash. If the selected family loses its last qualifying receipt, the calculator clears the comparison until you choose another family or a new qualifying result arrives.",
      },
    ],
  },
  {
    id: "dual-spark-public-receipts",
    version: "Site",
    date: "2026-12-12",
    title: "Dual Spark calculator now follows public receipts",
    scopes: ["site"],
    items: [
      {
        scope: "site",
        text: "Replaced the fixed three-run comparison with ranked DeepSeek V4.1 Flash receipts from two DGX Sparks. Target percentages use the most recently accepted run with a positive C8 result, even when an older result is faster.",
      },
      {
        scope: "site",
        text: "The calculator checks on load and every five minutes while visible. It shows the source, acceptance times and repeat ranges. If the check fails, comparisons disappear until the next successful check. Saved scenarios keep their inputs and use the current comparison when opened online.",
      },
      {
        scope: "site",
        text: "Linked the calculator from the Standard’s C4 and C8 explanation. The round model, benchmark measurements and ranking rules are unchanged.",
      },
    ],
  },
  {
    id: "cli-v0-3-0",
    version: "cli-v0.3.0",
    date: "2026-12-12",
    title: "Fidelity tiers, 32K prompt replay and thermal reporting",
    scopes: ["cli"],
    items: [
      { scope: "cli", text: "The CLI estimates the precision tier from the model and quantization. Servers with prompt log probabilities can also record a fidelity measurement." },
      { scope: "cli", text: "With enough context, the CLI measures a cold 32K prompt and repeats it to check prefix reuse. These optional measurements leave older receipts unchanged." },
      { scope: "cli", text: "New receipts include repeat variation by workload and thermal information when sensors are available." },
    ],
  },
  {
    id: "v0-3-1-index-fidelity-32k",
    version: "Site · Standard",
    date: "2026-12-12",
    title: "ReceiptIndex v0.3: Fidelity tier, same-family ΔNLL, and 32K prefill/replay scoring",
    scopes: ["site", "standard"],
    items: [
      {
        scope: "standard",
        text: "Folded precision fidelity into the Quality pillar (32 Tool-Eval + 8 Fidelity on Balanced, 20 + 5 on Speed, 60 + 10 on Quality): Lossless (100%), Calibrated (80%), and Lossy (45%), adjusted only by same-family teacher-forced ΔNLL (never raw NLL across different model families).",
      },
      {
        scope: "standard",
        text: "Folded 32K cold prefill (>= 3,000 tok/s anchor) and warm 32K prefix-cache replay TTFT (<= 250 ms anchor, halving at +1,500 ms) into the Latency pillar (40% TTFT / 30% 32K Context / 30% Stability), giving legacy pre-v0.3 or <34K receipts conservative 35% base credit.",
      },
      {
        scope: "site",
        text: "Updated the ReceiptIndex breakdown card, table tooltips, /compare, and /standard#ranking formula & rationale so higher-precision calibrated/lossless runs and working 32K prefix caches earn visible credit instead of losing purely on decode bandwidth.",
      },
    ],
  },
  {
    id: "v0-2-14-ranking",
    version: "Site · Standard",
    date: "2026-12-11",
    title: "Whole-package Overall ranking with Speed / Balanced / Quality tilts, Min Tool-Eval & Pareto Frontier",
    scopes: ["site", "standard"],
    items: [
      {
        scope: "standard",
        text: "Defined the open Overall ranking formula: 100 * (V / 100)^alpha * (Tool-Eval / 100)^2.5, where V is the TTFT-adjusted geometric mean of C1 draftable, C1 adversarial, C4/2, and C8/4. Documented the full method, anti-gaming rationale, and tie propagation under /standard#ranking.",
      },
      {
        scope: "site",
        text: "Switched the default leaderboard sort from C1-only to Overall (Balanced, alpha=0.50) and added one-click Speed (alpha=0.75) and Quality (alpha=0.25) tilt selectors synced to the URL.",
      },
      {
        scope: "site",
        text: "Made all 6 raw metrics sortable (including C1 adversarial and C8), added Min Tool-Eval quick filters (70+, 80+, 85+), and added a Speed vs. Tool-Eval Pareto Frontier badge shared between the table and Frontier chart.",
      },
    ],
  },
  {
    id: "v0-2-7",
    version: "cli-v0.2.7",
    date: "2026-12-09",
    title: "Automatic local listening-port discovery & TensorFold Docker matching",
    scopes: ["cli"],
    items: [
      {
        scope: "cli",
        text: "Falls back to probing active local listening TCP ports (1024-49151) when common ports are empty, so containerized servers on custom ports auto-detect without passing --base-url.",
      },
      {
        scope: "cli",
        text: "Recognizes TensorFold /v1/models metadata and excludes monitoring dashboards (like SparkDash) when auto-matching the serving Docker container.",
      },
    ],
  },
  {
    id: "v0-2-6",
    version: "cli-v0.2.6",
    date: "2026-12-09",
    title: "Bundled tokenizers, GGUF base_model fallback, DGX Spark cluster auto-detect & TTFT noise fix",
    scopes: ["cli", "standard", "site"],
    items: [
      {
        scope: "cli",
        text: "Bundled tokenizers directly in receiptbench[hub], added HF cardData.base_model fallback + --tokenizer-repo preflight for GGUF-only repos, and warned upfront when llama-server runs with -np < 4.",
      },
      {
        scope: "cli",
        text: "Added automatic DGX Spark cluster and container detection: detects --nodes (Ray / ConnectX-7 peers), --interconnect speed, QSFP EEPROM --cable via ethtool/mlxlink, and running Docker --container.",
      },
      {
        scope: "standard",
        text: "Scoped the 10% repeat-noise gate to throughput metrics (C1/C4/C8 tok/s) so sub-second KV-cache TTFT jitter no longer falsely fails tight runs.",
      },
      {
        scope: "cli",
        text: "Cleaned up --quick output to show integrity checks cleanly without noisy rank failures, and updated Certified ETA guidance for fast vs. ~30 tok/s CPU-offloaded rigs.",
      },
    ],
  },
  {
    id: "v0-2-5",
    version: "cli-v0.2.5 · Site",
    date: "2026-12-09",
    title: "45s Certified window (~20–25 min), --quick smoke test & /v1 preflight fix",
    scopes: ["cli", "standard", "site"],
    items: [
      {
        scope: "cli",
        text: "Fixed llama-swap / llama-server 404s by normalizing all endpoint URLs to /v1 and added a 1-token streaming /v1/chat/completions preflight check so bad URLs or model IDs fail in ~1 second instead of retrying silently.",
      },
      {
        scope: "standard",
        text: "Standardized Certified sparklab runs to 10s warmup + 45s measurement windows (~20 to 25 min total instead of 75 min) and enforced window_s >= 45s in the bot validator so every ranked run remains apples-to-apples.",
      },
      {
        scope: "cli",
        text: "Added receiptbench run --quick (Tier 1 unranked local check: ~2 min, C1 + C4, 15s window, zero prompts, prints a local Markdown receipt and refuses submission).",
      },
      {
        scope: "site",
        text: "Added the 2-minute --quick smoke test strip and updated runtime/window checks across /submit and /standard.",
      },
    ],
  },
  {
    id: "v0-2-4",
    version: "cli-v0.2.4 · Site",
    date: "2026-12-09",
    title: "Full site instrument redesign & CLI progress banners",
    scopes: ["site", "cli", "standard"],
    items: [
      {
        scope: "site",
        text: "Upgraded /about, /standard, /credits, /compare, and /changelog to match the workbench receipt aesthetic with Maker/Spec/Attribution receipts, interactive trust ladder, live redact.py privacy scrubber, tolerance pass-band simulator, searchable schema explorer, and 1-click Reddit Markdown compare export.",
      },
      {
        scope: "cli",
        text: "Added upfront run-time expectation (~10 to 25 min depending on rig speed, 3s preflight) on /submit and step-by-step [1/4] through [4/4] elapsed-time progress banners in the CLI.",
      },
      {
        scope: "standard",
        text: "Updated the result schema reference to list all 34 hardware classes + custom and ExLlama / Ollama engines, and surfaced all 7 threat-model checks upfront.",
      },
    ],
  },
  {
    id: "v0-2-3",
    version: "cli-v0.2.3",
    date: "2026-12-09",
    title: "Deep local auto-detection & RTX 4070 Ti / 5070 Ti classes",
    scopes: ["cli", "site"],
    items: [
      {
        scope: "cli",
        text: "Discovers custom local ports automatically (such as llama-swap on :8091), parses GGUF binary headers and filename/Ollama/SGLang quant strings, detects spec_decoding, and extracts allowlisted KV-cache and flash-attn launch flags.",
      },
      {
        scope: "cli",
        text: "Added dedicated rtx-4070-ti and rtx-5070-ti hardware classes (34 named classes + custom fallback).",
      },
      {
        scope: "site",
        text: "Leaderboard, run detail, and compare pages now display the actual detected GPU name for custom rigs instead of a generic label.",
      },
    ],
  },
  {
    id: "v0-2-2",
    version: "cli-v0.2.2",
    date: "2026-12-09",
    title: "PyPI one-liner & 1-Enter Hugging Face model resolution",
    scopes: ["cli", "site"],
    items: [
      {
        scope: "cli",
        text: "Published receiptbench to PyPI so users can run a single short uvx command without git+https URLs.",
      },
      {
        scope: "cli",
        text: "Auto-detects engine and context window from /v1/models (including llama-swap and llama-server) and offers 1-Enter Hugging Face repo suggestions from served model names.",
      },
      {
        scope: "site",
        text: "Switched /submit copy-paste commands and coding-agent prompt templates to uvx --from \"receiptbench[hub]\".",
      },
    ],
  },
  {
    id: "v0-2-1",
    version: "cli-v0.2.1",
    date: "2026-12-09",
    title: "Multi-GPU, AMD, Windows & Engine Coverage",
    scopes: ["cli", "standard"],
    items: [
      {
        scope: "standard",
        text: "Expanded hardware coverage from 12 to 33 classes: multi-GPU RTX 3090/4090/5090 (2x, 4x), RTX 4080/5080, A6000/6000 Ada/L40S/H100, Apple Silicon M1 through M4 Ultra, AMD Strix Halo / RX 7900 XTX (1x, 2x) / MI300X, plus a custom rig fallback.",
      },
      {
        scope: "cli",
        text: "Added first-class ExLlama and Ollama engine support across the CLI, validator, and leaderboard.",
      },
      {
        scope: "cli",
        text: "Cross-platform telemetry: Windows netstat idle-port proof, ROCm clock capture, and OS-aware validation so Windows RTX and AMD rigs pass cleanly.",
      },
    ],
  },
  {
    id: "v0-2-0",
    version: "cli-v0.2.0 · Site",
    date: "2026-12-09",
    title: "Hardware-first workbench & zero-form CLI",
    scopes: ["site", "cli"],
    items: [
      {
        scope: "site",
        text: "Hardware-first leaderboard workbench: dropped the empty 220px podium, renamed Quality to Tool-Eval, added a Speed vs. Tool-Eval Frontier chart toggle, an In-review queue indicator, and a 1-click Thermal Receipt drawer with signed JSON and .rbz downloads.",
      },
      {
        scope: "cli",
        text: "Zero-form submission on /submit and CLI v0.2.0: auto-detects common local ports, served model IDs, and Hugging Face HEAD revisions, adds fast /v1/models preflight, fixes Windows venv execution, and prints a Reddit-ready Markdown receipt.",
      },
      {
        scope: "site",
        text: "Run detail polish: same-rig deltas, 10% repeat pass threshold aligned with the standard, Signed JSON / Verify .rbz / Share Markdown tabs, and fixed multiline reproduce commands.",
      },
    ],
  },
  {
    id: "v0-1-0",
    version: "v0.1.0",
    date: "2026-12-09",
    title: "Launch: ReceiptBench v0.1 preview",
    scopes: ["standard", "site", "cli"],
    items: [
      {
        scope: "site",
        text: "Initial leaderboard with hardware/engine filters, sortable C1, C4, TTFT, and quality columns, run receipt pages, share cards, and side-by-side compare.",
      },
      {
        scope: "standard",
        text: "Established the 4-stage ladder (Submitted, Harness-valid, Verified, Reference) and pinned sparklab + tool-eval-bench commits.",
      },
      {
        scope: "cli",
        text: "First ed25519-signed .rbz bundle runner and Hugging Face PR submission flow.",
      },
    ],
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

export default function Changelog() {
  const hwCount = Object.keys(HARDWARE).length;

  return (
    <article className="space-y-12 pb-6">
      {/* Asymmetric Split Hero + Release Receipt */}
      <header className="grid items-start gap-8 lg:grid-cols-12">
        <div className="about-rise space-y-5 lg:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="history" size={14} />
            Release Log · ReceiptBench
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            Changelog
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            Release highlights for the CLI, website and benchmark standard. Filter by area to track what affects your runs.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/scoring-preview" className="btn-secondary">
              Compare v0.7 vs v0.8
            </Link>
            <Link href="/standard#ranking" className="btn-secondary">
              v0.8 scoring guide
            </Link>
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit a run
            </Link>
            <a href={`${SITE.repo}/releases`} target="_blank" rel="noreferrer" className="btn-secondary">
              <Icon name="github" size={16} />
              GitHub releases
            </a>
          </div>
        </div>

        <aside aria-label="Current release receipt" className="about-rise about-delay-1 lg:col-span-5">
          <div className="paper">
            <p className="paper-head">RELEASE RECEIPT</p>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <ReceiptRow k="Default score" v="ReceiptIndex v0.8" />
              <ReceiptRow k="Current CLI" v={CLI_REF} />
              <ReceiptRow k="Spec version" v="v0.1" />
              <ReceiptRow k="Milestones" v={`${ENTRIES.length} entries`} />
              <ReceiptRow k="Hardware tiers" v={`${hwCount - 1} classes + custom`} />
            </dl>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              {HARNESSES.map((h) => (
                <ReceiptRow key={h.name} k={h.name} v={h.commit.slice(0, 7)} />
              ))}
            </dl>
          </div>
        </aside>
      </header>

      <section aria-label="Release timeline" className="about-rise about-delay-2">
        <ChangelogTimeline entries={ENTRIES} />
      </section>
    </article>
  );
}
