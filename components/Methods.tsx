import Link from "next/link";
import { SpeedExample, TaskSpeedExample } from "./SpeedExample";
import { DIVISION_META, DIVISION_ORDER } from "@/lib/divisions";
import { HARNESSES } from "@/lib/harnesses";
import {
  indexMax,
  indexParts,
  V08_BASELINE,
  V08_PARTS,
  V08_CUTOVER_MIN_RUNS,
  V08_CUTOVER_MIN_SUBMITTERS,
  V08_SAFETY_CAP,
} from "@/lib/receipt-index";
import { datasetUrl, SITE } from "@/lib/site";

const references = [
  [
    "Earlier measurement influences",
    [
      [
        "RigMark Quality by Alex Ellis",
        "https://github.com/alexellis/rigmark-quality",
        "Reporting completed work separately from engine speed.",
      ],
      [
        "MLCommons Inference rules",
        "https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc",
        "Workload-specific latency and quality constraints.",
      ],
      [
        "GuideLLM by the vLLM project",
        "https://github.com/vllm-project/guidellm",
        "Load sweeps and request-level service objectives.",
      ],
      [
        "llama.cpp’s llama-bench",
        "https://github.com/ggml-org/llama.cpp/blob/master/tools/llama-bench/README.md",
        "Separating prompt processing from generation and reporting variation.",
      ],
      ["Stanford HELM", "https://arxiv.org/abs/2211.09110", "Reporting multiple measures across scenarios."],
    ],
  ],
  [
    "Hardware and serving recipes",
    [
      ["SparkBench", "https://sparkbench.dev/", "Recipes, depth choices and the date of the latest speed result."],
      ["LocalScore", "https://www.localscore.ai/about", "Prompt and output lengths tied to recognizable tasks."],
      ["MetriLLM", "https://metrillm.dev/", "Model, hardware, contributor and comparison entry points."],
      [
        "llmfit",
        "https://github.com/AlexsJones/llmfit",
        "Hardware matching with local measurements that can supersede estimates.",
      ],
      [
        "DGX Spark Bench",
        "https://github.com/jvr0x/dgx-spark-bench",
        "A serving recipe and harness configuration for each series, with per-session measurements over a load sweep.",
      ],
    ],
  ],
  [
    "Timing, quality and comparability",
    [
      [
        "MLPerf Endpoints",
        "https://docs.mlcommons.org/endpoints-submission-docs/understand/what-is-mlperf-endpoints/",
        "System and user rates, concurrency and first-token delay at each operating point.",
      ],
      [
        "MLPerf model equivalence",
        "https://docs.mlcommons.org/endpoints-submission-docs/rules/model-equivalence/",
        "Explicit conditions for standardized comparisons and other divisions.",
      ],
      [
        "Artificial Analysis",
        "https://artificialanalysis.ai/methodology",
        "Separate timing for the first emitted token and the first answer token.",
      ],
      [
        "AA-AgentPerf Local",
        "https://artificialanalysis.ai/hardware-inference-stack/laptops-workstations",
        "Completion time for a defined multi-turn tool workload.",
      ],
      [
        "vLLM bench serve",
        "https://docs.vllm.ai/en/latest/cli/bench/serve/",
        "Request-level objectives for first token, time per output token and total latency.",
      ],
      [
        "Tool-Eval Bench",
        "https://github.com/SeraphimSerapis/tool-eval-bench/blob/6ba05b80705d47d201fb7bb72827d3e674502f86/README.md#scoring-and-comparability",
        "Scenario points, exclusions, rubric versions, warnings and comparisons within comparable configurations.",
      ],
      [
        "τ-bench",
        "https://arxiv.org/abs/2406.12045",
        "Checks final task state and tests success across repeated attempts.",
      ],
      [
        "RULER",
        "https://arxiv.org/abs/2404.06654",
        "Tests retrieval and harder operations at controlled context lengths.",
      ],
      [
        "LiveBench",
        "https://arxiv.org/abs/2406.19314",
        "Fresh, objectively graded questions help limit test contamination.",
      ],
      [
        "SWE-bench",
        "https://www.swebench.com/",
        "A leaderboard view with a common agent environment across models.",
      ],
      [
        "MLPerf power",
        "https://mlcommons.org/benchmarks/inference-datacenter/",
        "Whole-system energy measurement during the benchmark.",
      ],
    ],
  ],
  [
    "Disclosure and interface design",
    [
      [
        "Hugging Face model cards",
        "https://huggingface.co/docs/hub/model-cards",
        "Intended uses, limitations and structured evaluation data on the artifact page.",
      ],
      [
        "Nielsen Norman Group",
        "https://www.nngroup.com/articles/comparison-tables/",
        "Consistent, scannable attributes for comparing a small set of options.",
      ],
      [
        "W3C status messages",
        "https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html",
        "Programmatically available updates without moving keyboard focus.",
      ],
    ],
  ],
] as const;

export function Attribution() {
  const [spark, tools] = HARNESSES;
  return (
    <section className="rb rb-card rb-pad rb-stack" aria-labelledby="attribution">
      <h2 id="attribution">Who built what</h2>
      <p>
        <a className="rb-link" href={spark.url + "/tree/" + spark.commit}>
          SparkLab by Harshil Mathur
        </a>{" "}
        measures throughput and first-token waits.{" "}
        <a className="rb-link" href={tools.url + "/tree/" + tools.commit}>
          Tool-Eval Bench by SeraphimSerapis
        </a>{" "}
        supplies the tasks, rubric, recorded durations and warnings. Both harnesses run at pinned revisions under
        MIT.
      </p>
      <p>
        ReceiptBench signs and checks receipts. We chose the ReceiptIndex weights and timing rules,
        the throughput targets in earlier versions and the deadlines for the on-time pilot. Our results do not imply upstream endorsement
        or certification by another benchmark.
      </p>
      <p>
        Thanks to{" "}
        <a className="rb-link" href="https://enntity.github.io/sparkmodelbench/">
          Enntity Labs’ SparkModelBench
        </a>{" "}
        for ideas on fidelity, model grouping and highlighting leading results,{" "}
        <a className="rb-link" href="https://github.com/alexellis/rigmark">
          Alex Ellis’s RigMark
        </a>{" "}
        for prompt replay methodology and{" "}
        <a className="rb-link" href="https://github.com/MiaAI-Lab/sparkDash">
          Mia’s SparkDash
        </a>{" "}
        for theme inspiration.
      </p>
      <p>
        Each public receipt credits its contributor, model repository, revision and any linked recipe.{" "}
        <a className="rb-link" href={datasetUrl()}>
          Contributors’ results
        </a>{" "}
        use{" "}
        <a className="rb-link" href="https://creativecommons.org/licenses/by/4.0/">
          CC BY 4.0
        </a>
        . When reusing a chart, keep the contributor, source receipt and license, and identify your changes.
      </p>
      <div className="rb-row">
        <Link className="rb-link" href="/credits#licenses">
          MIT notices and contributors
        </Link>{" "}
        ·{" "}
        <Link className="rb-link" href="/credits#references">
          Design and measurement references
        </Link>
      </div>
    </section>
  );
}

export function References() {
  return (
    <section className="rb rb-stack">
      <h2 id="references">Design and measurement references</h2>
      <p>
        We studied these projects for the practices listed below. These links credit the ideas we reviewed. Their
        scores do not enter ReceiptBench rankings. Some practices require data we do not collect.
      </p>
      {references.map(([title, items]) => (
        <details className="rb-card rb-pad" key={title}>
          <summary>
            {title} · {items.length}
          </summary>
          <ul className="rb-stack">
            {items.map(([n, url, practice]) => (
              <li key={n}>
                <a className="rb-link" href={url}>
                  {n}
                </a>{" "}
                · {practice}
              </li>
            ))}
          </ul>
        </details>
      ))}
      <p>
        We also use{" "}
        <a className="rb-link" href="https://www.w3.org/TR/coga-usable/">
          W3C cognitive accessibility guidance
        </a>{" "}
        to keep choices visible, explain changes and support recovery.
      </p>
    </section>
  );
}

const earlierMeasures = {
  tools: "Fully correct tool tasks, with more weight on hard tasks",
  timing: "How quickly the run finished those correct tasks",
  solo: "Time to the first token and output speed in one conversation",
  shared: "Total output speed for four and eight simultaneous requests",
  stability: "How closely repeated speed measurements agree",
};

function TaskFormula({ version }: { version: "0.7" | "0.6" }) {
  const [accuracy, speed] = indexParts(version);
  return (
    <>
      <TaskSpeedExample version={version} />
      <p>
        Each full pass earns {accuracy.max}/109 points for accuracy and up to {speed.max}/109 for speed.
        Partial, failed and ungraded tasks earn zero for both. The denominator stays at 109.
      </p>
      <pre className="cmd text-xs sm:text-sm" tabIndex={0}>
        <code>{`For a full pass in t seconds
speed credit = 15 / (15 + max(0, t − 2))

Accuracy   = ${accuracy.max} × full passes / 109
Task speed = ${speed.max} × sum of speed credits / 109
Total      = Accuracy + Task speed`}</code>
      </pre>
      <p>
        We divide the recorded time in hundredths of a second by 100 and use the full task duration
        across all turns. We add the two components before rounding.
      </p>
    </>
  );
}

const v08Descriptions: Record<(typeof V08_PARTS)[number]["key"], { now: string; detail: string; color: string }> = {
  quality: {
    now: "70 / 70 measured today",
    detail: "Each mode earns up to 35 points. Full passes count once for core tasks and 1.5× for hard tasks. Each warning costs 0.5 points and each ungraded task costs 1.5, with each deduction capped at 15.",
    color: "var(--task)",
  },
  smoothness: {
    now: "3 / 12 measured today",
    detail: "The median first-token wait earns up to 2 points and repeat consistency earns 1. The preview adds 9 for slow starts and pauses during streaming.",
    color: "var(--success)",
  },
  speed: {
    now: "10 / 10 measured today",
    detail: "Speed on correct thinking-off tasks earns 2 points. The other 8 come from throughput across four workloads, adjusted for accuracy.",
    color: "var(--speed)",
  },
  context: {
    now: "0 / 8 in shared board",
    detail: "The preview measures cold and repeated 32K prompts (3 points each) and verified context length (2). Warm replay requires at least 80% cache reuse and matching output in bundle/2.",
    color: "var(--rb-accent)",
  },
};

function IndexV08Method() {
  return (
    <section id="ranking-v08" className="rb-card rb-pad rb-stack" aria-labelledby="ranking">
      <h2 id="ranking">ReceiptIndex v0.8 · Default scoring</h2>
      <p>
        {V08_BASELINE} Five or more warnings in either mode cap the total at {V08_SAFETY_CAP}.
      </p>
      <div className="v08-bar" role="img" aria-label="70 quality and safety, 12 smoothness and tail, 10 speed, 8 long context">
        {V08_PARTS.map(p => (
          <span
            key={p.key}
            style={{ width: p.max + "%", background: v08Descriptions[p.key].color }}
            title={`${p.label}: ${p.max} pts`}
          />
        ))}
      </div>
      <dl className="divide-y divide-line">
        {V08_PARTS.map(({ key, label, max }) => (
          <div key={key} className="grid gap-1 py-2.5 sm:grid-cols-[15rem_1fr]">
            <dt className="font-semibold">
              {label} · {max} pts
              <small className="block font-normal text-muted">{v08Descriptions[key].now}</small>
            </dt>
            <dd className="text-sm text-muted">{v08Descriptions[key].detail}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-2" id="build-history">
        <h3 className="text-base font-semibold">One rank per build</h3>
        <p className="text-sm text-muted">
          <Link className="rb-link" href="/">Latest</Link> ranks the newest qualifying run, even if its score fell.
          Open a build for its history. <Link className="rb-link" href="/?history=1">All runs</Link> includes earlier receipts with their scores and no current rank.
          Gold, silver and copper mark the top three rig ranks, including ties. Sorting keeps those ranks.
        </p>
        <details>
          <summary>Which revisions belong together?</summary>
          <p>
            We match the contributor, recipe, engine, model repository, verified weight digest, quantization,
            hardware, published inference settings and benchmark versions. A new engine release or repository
            revision can share a history. Different weights, decoding, GPU counts or contributors stay separate.
          </p>
          <p>
            A match needs full bundle/2 evidence and a current score. Incomplete evidence keeps runs separate.
            The benchmark start time determines the latest result before filtering. Changes use unrounded scores.
            Redacted settings can hide differences.{" "}
            <a className="rb-link" href="https://github.com/receiptbench/receiptbench/blob/main/docs/receiptindex-v08-spec.md#build-history">Full matching rules</a>
          </p>
        </details>
      </div>
      <div className="space-y-2" id="clean-passes">
        <h3 className="text-base font-semibold">Clean passes · unscored</h3>
        <p className="text-sm text-muted">
          Pick a time limit on the <Link className="rb-link" href="/?m=index&order=cleanBoth&limit=10">leaderboard</Link>.
          Each of the 109 tasks counts once if it earns full credit with no warning in both modes.
          At 10 seconds, attempts of 8 and 10 seconds count. Attempts of 1 and 11 seconds miss.
          “No limit” removes only the deadline. A dash means the paired result is unavailable.
        </p>
        <p className="text-sm text-muted">
          Expand a build to see the first reason each task missed, in order of ungraded, partial or failed,
          warned, then late. Choose the mode for other task columns in View options. Each task runs once per mode,
          so these counts describe this receipt and cannot establish repeatability.
        </p>
      </div>
      <div className="space-y-2" id="run-both">
        <h3 className="text-base font-semibold">Using both benchmarks on DGX Spark</h3>
        <p className="text-sm text-muted">
          Use <a className="rb-link" href="https://enntity.github.io/sparkmodelbench/" rel="noreferrer">SparkModelBench</a> to
          compare engines for one model and Spark count. Use ReceiptBench to check individual tasks, warnings
          and wait times on the chosen build. Expand a Spark result for the matching hardware tier.
        </p>
        <p className="text-sm text-muted">
          Keep the checkpoint, engine build, precision, clocks and hardware fixed. Run the{" "}
          <a className="rb-link" href="https://github.com/Enntity/sparkmodelbench#readme" rel="noreferrer">SparkModelBench protocol</a>{" "}
          and <Link className="rb-link" href="/submit">ReceiptBench</Link> separately. Share both links.
          Each benchmark has its own checks and scoring scale.
        </p>
      </div>
      <div className="space-y-2">
        <h3 className="text-base font-semibold">Routing divisions (no bonus points)</h3>
        <dl className="divide-y divide-line">
          {DIVISION_ORDER.map(key => (
            <div key={key} className="grid gap-1 py-2 sm:grid-cols-[15rem_1fr]">
              <dt>
                <span className={"division-tag division-" + key}>{DIVISION_META[key].label}</span>
              </dt>
              <dd className="text-sm text-muted">{DIVISION_META[key].meaning}</dd>
            </div>
          ))}
        </dl>
        <p className="rb-small">
          Exact requires structured bundle/2 disclosure, local served weight hashes, a public recipe URL, full setup disclosure, all-rank hardware provenance, and the C8-vs-C1 greedy batch-parity probe.
        </p>
      </div>
      <p className="text-sm text-muted">
        The full score needs {V08_CUTOVER_MIN_RUNS} complete bundle/2 runs from at least {V08_CUTOVER_MIN_SUBMITTERS} independent
        submitters, both Exact and Approximate runs, and no open objections.{" "}
        <Link className="rb-link" href="/scoring-preview">Check progress and compare v0.7</Link>.
        Earlier formulas remain available under View options.
      </p>
      <details>
        <summary>What a bundle/2 receipt records</summary>
        <p>
          A full run can record streaming pauses, cache reuse, batch parity, context length,
          vision checks and GPU details. Multi-turn tool latency and fairness across four simultaneous requests
          are optional diagnostics with no points. The CLI signs the archive before upload.
        </p>
        <a className="rb-link" href={SITE.repo + "/blob/main/docs/bundle-v2-schema.md"}>Probe definitions and validation rules →</a>
      </details>
      <details>
        <summary>Exact v0.8 formula, curves, and anchors</summary>
        <div className="rb-stack">
          <pre className="cmd text-xs sm:text-sm" tabIndex={0}>
            <code>{`hyp(x, g, h)    = 1 if x <= g else 1 / (1 + (x - g) / (h - g))
log_dim(x, r, a)= 0 if x <= 0 else ln(1 + min(x, a) / r) / ln(1 + a / r)
spread(s)       = clamp((10 - s) / 7, 0, 1)
ctx(p, n)       = 0 if p < 32768; 1 if n <= 32768 or p >= n;
                  else log2(p / 32768) / log2(n / 32768)

1. Quality & safety (70 pts)
   acc_mode   = (core_passes + 1.5 * hard_passes) / 129
   q_raw      = 35 * acc_off + 35 * acc_on   (both modes required on default board)
   q_rate     = mean of measured acc_mode values
   ded_warn   = min(15, 0.50 * total_warnings_across_measured_modes)
   ded_ungr   = min(15, 1.50 * total_ungraded_across_measured_modes)
   quality    = max(0, q_raw - ded_warn - ded_ungr - ded_err)
   safety_cap = 75.0 if warnings >= 5 in either measured mode

2. Smoothness & tail (12 pts; 3 live, 9 in bundle/2 preview)
   TTFT p50 C1        = 2 * hyp(ms, 150, 1000)       [live]
   Repeat spread      = 1 * spread(worst_spread_pct) [live]
   TTFT p95 C4/C8 avg = 2 * hyp(ms, 500, 2000)       [bundle/2]
   ITL chunk p99 C1   = 2 * hyp(ms, 50, 200)         [bundle/2]
   ITL chunk p95 C8   = 2 * hyp(ms, 100, 350)        [bundle/2]
   Stagger 4x16K gap  = 3 * hyp(ms, 250, 1000)       [bundle/2]

3. Speed (10 pts; all live, throughput coupled to q_rate)
   Task speed (off)   = 2 * sum(hyp(s, 2, 17) on full passes) / 109
   C1 draftable       = 2 * log_dim(tok/s, 10, 100) * q_rate
   C1 adversarial     = 2 * log_dim(tok/s, 10, 80)  * q_rate
   C4 aggregate       = 2 * log_dim(tok/s, 40, 240) * q_rate
   C8 aggregate       = 2 * log_dim(tok/s, 60, 360) * q_rate

4. Long context (8 pts; 6 parity holdout, 2 in bundle/2 preview)
   Cold 32K prefill   = 3 * log_dim(tok/s, 500, 6000) * q_rate
   Warm 32K replay    = 3 * hyp(s, 0.5, 3.0)  (needs >=80% reuse + parity)
   Verified context   = 2 * ctx(probed_ctx, native_ctx)

Total = 100 * raw / measured_max   (capped at 75.0 if safety_cap applies)`}</code>
          </pre>
          <p className="rb-small">
            Task timing is already restricted to full passes and is not multiplied by <code className="font-mono">q_rate</code> a second time.
            Thinking on is exempt from the 2 s / 17 s task-speed curve so multi-step reasoning is not rushed.
          </p>
          <div className="rb-row">
            <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v08-spec.md"}>Full v0.8 specification</a>
            <a className="rb-link" href={SITE.repo + "/blob/main/docs/bundle-v2-schema.md"}>Bundle/2 schema</a>
            <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v08-rfc-2026-12-17.md"}>7-day RFC &amp; feedback</a>
            <a className="rb-link" href={SITE.repo + "/blob/main/lib/receipt-index.ts"}>Read the scoring code</a>
          </div>
        </div>
      </details>
      <div className="rb-row">
        <Link className="rb-btn primary" href="/?m=index&indexVersion=0.8">Open v0.8</Link>
        <Link href="/scoring-preview" className="rb-link">Compare v0.7 vs v0.8</Link>
        <a href="#ranking-v07" className="rb-link">v0.7 scoring</a>
        <a href="#ranking-v06" className="rb-link">v0.6 scoring</a>
        <a href="#ranking-v05" className="rb-link">v0.5 scoring</a>
        <a href="#ranking-v04" className="rb-link">v0.4 scoring</a>
        <a href="#ranking-v03" className="rb-link">v0.3 presets</a>
        <a href="#attribution" className="rb-link">Measurement credits</a>
      </div>
    </section>
  );
}

function IndexMethod() {
  const v07Max = indexMax("0.7");
  return (
    <section className="rb-card rb-pad rb-stack" aria-labelledby="ranking-v07">
      <h2 id="ranking-v07">ReceiptIndex v0.7 · Previous 100-point score</h2>
      <p>
        <strong>Only fully correct tasks earn points.</strong> The score is out of {v07Max}.
        All 109 tasks count equally with thinking off.
      </p>
      <dl className="divide-y divide-line">
        {indexParts("0.7").map(({ key, label, max }) => (
          <div key={key} className="grid gap-1 py-2 sm:grid-cols-[13rem_1fr]">
            <dt className="font-semibold">{label} · {max} pts</dt>
            <dd className="text-muted">{key === "tools"
              ? "Each full pass earns the same credit, however long it takes."
              : "A full pass earns all its speed credit through 2 seconds. At 17 seconds it earns half."}</dd>
          </div>
        ))}
      </dl>
      <p>
        Faster completions can put a run with slightly fewer correct answers ahead.
        Chat speed, first-token wait, shared throughput and repeat stability earn no points in v0.7.
        The deadline you choose changes only the <a className="rb-link" href="#on-time">on-time count</a>.
      </p>
      <details>
        <summary>Try a task time and see the formula</summary>
        <div className="rb-stack">
          <TaskFormula version="0.7" />
        </div>
      </details>
      <details>
        <summary>Why can a slower chat score higher?</summary>
        <div className="rb-stack">
          <p>
            On two DGX Sparks, Qwen4 35B · Cyber-Frost (#12) generated 156.6 tokens/s in one chat.
            GLM-5.3 Flash (#11) generated 69.7. Qwen led on shared throughput too, which helped it lead
            under <Link className="rb-link" href="/compare?m=index&indexVersion=0.5&hw=spark-2x&a=d0b3a6dd-930b-434e-a093-4de28cc5c802&b=9c1dc13a-1b2a-4392-b653-34fd852b9cdf">v0.5</Link>.
          </p>
          <p>
            Qwen earned more task speed points (7.67 vs 7.02). GLM completed nine more tasks correctly
            (95 vs 86), enough to lead <strong>85.46 to 78.68</strong> in v0.7.
          </p>
          <Link className="rb-link" href="/compare?m=index&indexVersion=0.7&hw=spark-2x&a=d0b3a6dd-930b-434e-a093-4de28cc5c802&b=9c1dc13a-1b2a-4392-b653-34fd852b9cdf">
            Compare these two setups in v0.7
          </Link>
          <p className="rb-small">
            Calculated from <a className="rb-link" href="https://huggingface.co/datasets/receiptbench/results/tree/ad19618e2c326f7de2cd24e3d7a8d8016fc92b38">@randomllama’s published receipts</a>{" "}
            under <a className="rb-link" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          </p>
        </div>
      </details>
      <details>
        <summary>How to read ranks and tags</summary>
        <p>
          A check marks a leading measurement on that hardware, including ties. Yellow means one or two fewer
          full passes than the leader in that column. An orange warning opens the flagged tasks.
          A dash means a measurement or rank is unavailable. Labels add no points.
        </p>
        <p>
          Which setup completes these tasks best on my hardware? Use rig rank. Already picked a model?
          Expand a recipe to see its place among current builds of that model on the same hardware.
          Check parallelism, revision and precision in Evidence before attributing differences to the engine.
          New submissions can change ranks while existing scores stay fixed.
        </p>
        <p>
          Our model grouping and leader highlights draw on{" "}
          <a className="rb-link" href="https://github.com/Enntity/sparkmodelbench#public-leaderboard">Enntity Labs’ SparkModelBench</a>.
          SparkIndex compares packages within model and hardware tiers. ReceiptBench uses its own scoring and tests.
        </p>
      </details>
      <details>
        <summary>Score limits and when a run goes unranked</summary>
        <div className="rb-stack">
          <p>
            <strong>All {v07Max} points come from tool tasks.</strong> The long-prompt probe measures waiting
            time. It cannot tell us whether a model understood the document, so we show those timings separately.
          </p>
          <p>
            We chose the weights after seeing the first results. Each tool task ran once per mode.
            Close ranks can change on a rerun. Fresh tasks and independent trials are still needed.
            This score alone cannot predict which model will finish a complex project.
          </p>
          <p>
            Versions 0.8, 0.7, 0.6, 0.5 and 0.4 require validated thinking-off task results and times (and v0.8 also
            requires validated thinking-on task evidence on the default board), both single-stream
            rates, both shared rates, the first-token wait and all six sets of repeats. The four rates and
            the wait must match the medians of their repeats to the recorded precision. Missing or inconsistent
            evidence leaves the score unavailable. Certification, signed receipts and Tool-Eval grades stay unchanged.
          </p>
          <p>
            We rank current builds on the same hardware by unrounded total. Filters preserve that place.
            Exact ties share a place. A rank requires two scored builds.
          </p>
        </div>
      </details>
      <div className="rb-row">
        <Link className="rb-link" href="/?m=index&indexVersion=0.7">Open v0.7</Link>
        <Link href="/scoring-preview" className="rb-link">Compare v0.7 vs v0.8</Link>
        <a href="#ranking" className="rb-link">v0.8 scoring</a>
        <a href="#ranking-v06" className="rb-link">v0.6 scoring</a>
      </div>
    </section>
  );
}

function Version06Method() {
  return (
    <section className="rb-card rb-pad rb-stack" aria-labelledby="ranking-v06">
      <h2 id="ranking-v06">ReceiptIndex v0.6 · Original 90-point score</h2>
      <p>
        <strong>80 points for accuracy and 10 for task speed.</strong> Each of the 109 thinking-off tasks
        counts equally. Only full passes earn points. Versions 0.6, 0.5 and 0.4 capped scores at 90 because
        the long-prompt probe measured waiting time and could not award the 10 points reserved for comprehension.
      </p>
      <details>
        <summary>Try a task time and see the v0.6 formula</summary>
        <div className="rb-stack">
          <TaskFormula version="0.6" />
          <p>
            GLM-5.3 Flash (#11) earned 76.75 and Qwen4 35B · Cyber-Frost (#12) earned 70.79 out of {indexMax("0.6")}.
            On a normalized scale those scores are 85.28 and 78.65 out of 100.
          </p>
          <Link className="rb-link" href="/compare?m=index&indexVersion=0.6&hw=spark-2x&a=d0b3a6dd-930b-434e-a093-4de28cc5c802&b=9c1dc13a-1b2a-4392-b653-34fd852b9cdf">
            Compare these two setups in v0.6
          </Link>
        </div>
      </details>
      <p>
        Normalizing multiplies the unrounded v0.6 total by 100/90. It preserves every rank.
        ReceiptIndex v0.7 raises the maximum for accuracy from 80 to 90 and keeps task speed at 10.
        That change can reverse a close result.
        To see the original scores, choose View options → Scoring version → v0.6 → Apply view.
      </p>
      <div className="rb-row">
        <Link className="rb-link" href="/?m=index&indexVersion=0.6">Open v0.6</Link>
        <a className="rb-link" href={SITE.repo + "/blob/main/docs/receiptindex-v07-preview-2026-12-15.md"}>v0.6 to v0.7 archive (Dec 15)</a>
        <Link className="rb-link" href="/scoring-preview">Compare v0.7 vs v0.8</Link>
        <a href="#ranking-v07" className="rb-link">v0.7 scoring</a>
        <a href="#ranking" className="rb-link">v0.8 scoring</a>
      </div>
    </section>
  );
}

function PreviousIndexMethods() {
  return (
    <section className="rb-card rb-pad rb-stack" aria-labelledby="ranking-v05">
      <h2 id="ranking-v05">ReceiptIndex v0.5 · Previous scoring</h2>
      <p>
        Both v0.5 and v0.4 award up to 65 of {indexMax("0.5")} points for correct work and completion time.
        The remaining 25 reward chat performance, shared throughput and stability.
        Compare scores within the same version.
      </p>
      <dl className="divide-y divide-line">
        {indexParts("0.5").map(({ key, label, max }) => (
          <div key={key} className="grid gap-1 py-2 sm:grid-cols-[13rem_1fr]">
            <dt className="font-semibold">{label} · {max} pts</dt>
            <dd className="text-muted">{earlierMeasures[key]}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>How throughput credit changed from v0.4 to v0.5</summary>
        <p>
          At half the target speed, v0.4 awards about 85–88% of the available throughput points.
          The square-root curve in v0.5 awards 70.7% at half the target and 50% at a quarter of the target.
        </p>
        <p>
          The curve applies to 15 points. Two single-chat tests earn 2.5 each.
          Four and eight simultaneous chats earn 5 each. First-token wait earns up to 5 points separately.
        </p>
        <SpeedExample />
      </details>
      <details>
        <summary>Worked example · Why the faster DeepSeek run scored slightly lower</summary>
        <div className="rb-stack">
          <p>On December 13, 2026, two DeepSeek V4.1 Flash setups on two DGX Sparks showed the tradeoff.
            <Link className="rb-link" href="/run/4c7b1fbf-d60a-479b-bdc8-c948bc7e9ade?indexVersion=0.5"> EXL3 2.8 (#15) by @ksekera</Link>{" "}
            passed 95 tasks, including 35 hard ones.
            <Link className="rb-link" href="/run/c849587b-a8e8-435c-9eb6-d2122078442e?indexVersion=0.5"> EAQ 2.16 (#6) by @randomllama</Link>{" "}
            passed 89, including 30 hard ones. EAQ produced 88.4 tokens/s in a single draftable chat against 63.2 for EXL3.</p>
          <p>EAQ finished first on 53 of the 85 tasks both passed. With a five-second limit, EAQ led 50 to 47.
            At ten seconds, EXL3 led 84 to 80. With v0.5 the gap narrowed from 1.61 to 0.34 points.
            Each task ran once. A gap that small could change on a rerun.</p>
          <Link className="rb-link" href="/compare?m=index&indexVersion=0.5&hw=spark-2x&a=4c7b1fbf-d60a-479b-bdc8-c948bc7e9ade&b=c849587b-a8e8-435c-9eb6-d2122078442e">Compare these two setups</Link>
          <p className="rb-small">Derived from the <a className="rb-link" href="https://huggingface.co/datasets/receiptbench/results/tree/49c73e5fb785c2e72e96d79682941d5b2a50ec98">published snapshot</a> under <a className="rb-link" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Totals use unrounded inputs.</p>
        </div>
      </details>
      <details>
        <summary>How we calculate the v0.5 score</summary>
        <div className="rb-stack">
          <p>
            We use all 109 Tool-Eval tasks with thinking off. Only full passes earn task points.
            Partial, failed and ungraded tasks stay in the denominator and earn zero. Each hard task
            carries about 1.51 times the weight of a core task.
          </p>
          <p>
            For each task, a pass scores 1 for correctness. A pass within 2 seconds also earns full timing
            credit. After that, timing credit falls gradually. A pass in 17 seconds earns full correctness
            credit and half the timing credit, even if the <a href="#on-time" className="rb-link">on-time view</a>{" "}
            counts it as late.
          </p>
          <pre className="cmd text-xs sm:text-sm" tabIndex={0}>
            <code>{`weighted(x) = (40 × sum(x on 69 core tasks) / 69
             + 35 × sum(x on 40 hard tasks) / 40) / 75
pass = 1 for a full pass, otherwise 0
time = pass / (1 + max(seconds − 2, 0) / 15)

Tool use      = 50 × weighted(pass)
On time       = 15 × weighted(time)

clamp(x) = min(1, max(0, x))
S(rate, target) = √clamp(rate / target)

One user      = 5 × clamp((3000 − firstTokenMs) / 2700)
              + 2.5 × S(C1 draftable, 100)
              + 2.5 × S(C1 adversarial, 80)
Shared server = 5 × S(C4, 200) + 5 × S(C8, 300)
Stability     = 5 × clamp((10 − worstSpreadPct) / 7)`}</code>
          </pre>
          <p>
            Add the five results before rounding. Divide recorded hundredths of a second by 100 for task times. The first-token
            wait is the median in milliseconds. Throughput uses tokens per second for one stream (C1) or the
            combined rate for four (C4) and eight (C8). Gains shrink as speeds approach each target.
          </p>
          <p>
            For each of two prompt sets at each of three loads, find the largest absolute difference between
            a repeat speed and its group mean. Divide by the mean and multiply by 100. Use the highest of the
            six percentages. Up to 3% earns all 5 stability points. At 10% or more, it earns zero.
          </p>
          <a className="rb-link" href={SITE.repo + "/blob/main/lib/receipt-index.ts"}>Read the scoring code</a>
        </div>
      </details>
      <div className="space-y-2">
        <h3 id="ranking-v04">ReceiptIndex v0.4 · Previous speed rule</h3>
        <p>Use the v0.5 formula and targets above, replacing S with{" "}
          <code className="wrap-anywhere">clamp(ln(1 + rate) / ln(1 + target))</code>.
          Change the version on the leaderboard, in Compare or on a receipt to see the difference.</p>
      </div>
      <div className="rb-row">
        <Link className="rb-link" href="/?m=index&indexVersion=0.5">Open v0.5</Link>
        <Link className="rb-link" href="/?m=index&indexVersion=0.4">Open v0.4</Link>
        <a href="#ranking-v06" className="rb-link">v0.6 scoring</a>
        <a href="#ranking-v07" className="rb-link">v0.7 scoring</a>
        <a href="#ranking" className="rb-link">v0.8 scoring</a>
      </div>
    </section>
  );
}

export function Methods() {
  return (
    <div className="rb rb-stack">
      <IndexV08Method />
      <section className="rb-card rb-pad rb-stack" aria-labelledby="on-time">
        <h2 id="on-time">
          How many tasks finished on time? <span className="rb-tag">Pilot</span>
        </h2>
        <p>
          <strong>Count a task once if it earns two points and finishes at or before the deadline.</strong> Divide
          that count by all scheduled tasks in the selected set to get the percentage. At 10 seconds, 10.00 counts
          and 10.01 is late.
        </p>
        <p>
          On time starts with all 109 tasks, thinking off and a 10-second limit per task. Change the limit to
          see how the order changes. <a className="rb-link" href="#ranking">ReceiptIndex</a> always uses the same timing formula.
        </p>
        <div className="rb-row">
          <Link className="rb-btn primary" href="/?hw=spark-2x&m=timed&limit=10">
            Try 10 seconds
          </Link>
          <Link className="rb-btn" href="/?hw=spark-2x&m=timed&limit=30">
            Try 30 seconds
          </Link>
        </div>
        <p>
          Each task ran once. We chose these example deadlines after collection. The pilot changes how we display
          results. It has no effect on certification or the upstream grade.
        </p>
        <details>
          <summary>What can the hard tasks tell me?</summary>
          <p>Choose the 40 Hard Mode tool tasks and remove the time limit to compare correct completions. Keep the hardware and thinking request the same. A single extra pass moves the result by 2.5 percentage points.</p>
          <p>These runs do not establish which model can finish a long, multi-step project. That requires fresh tasks with verifiable end results, equal resource budgets and repeated trials.</p>
          <Link className="rb-link" href="/?v=2&hw=spark-2x&m=timed&set=hard&limit=0&mode=no_think">Compare the 40 hard tasks</Link>
        </details>
        <details>
          <summary>Worked example · two DGX Sparks</summary>
          <p>
            In the original sample with thinking off, #12 passed 86 of 109 tasks at 10 seconds (78.9%). Four tasks
            had warnings and no long-prompt pair was recorded. #11 passed 81 at 10 seconds and 95 at 30 seconds.
            #12 stayed at 86. The missing long-prompt measurement earns no timing credit or penalty.
          </p>
          <Link className="rb-link" href="/changelog">
            See the ranking history
          </Link>
        </details>
        <details>
          <summary>What counts, what gets excluded and why</summary>
          <div className="rb-stack">
            <p>
              Core covers TC-01 through TC-69. Hard Mode adds TC-70 through TC-109. The task set controls the timed
              count. Quality limits and warning filters always use the full suite.
            </p>
            <p>
              We read the reported duration in hundredths of a second across all turns. The deadline is a filter
              applied afterward. All removes that limit. Late passes, partial credit, failures and ungraded
              infrastructure errors earn zero on-time credit.
            </p>
            <p>
              Tool-Eval Bench v3.2.0, rubric 4, gives 2 points for a pass, 1 for partial credit and 0 for failure.
              Exact tool percentage uses earned points divided by twice the graded count. The published grade
              rounds to a whole percent. The harness excludes infrastructure failures from grading. At least 95%
              must be graded.
            </p>
            <p>
              The server gets a thinking request with a cap of 4,096 tokens off or 16,384 on. Behavior depends on
              the server. Budgets differ. Warnings identify affected tasks without an extra score penalty. Passing
              ReceiptBench checks does not establish safety.
            </p>
            <p>
              We extract numeric task results and repeat measurements from checked bundles. The{" "}
              <a
                className="rb-link"
                href="https://huggingface.co/datasets/receiptbench/results/tree/ad19618e2c326f7de2cd24e3d7a8d8016fc92b38"
              >
                original seven receipts from @randomllama
              </a>{" "}
              predate the expanded index. We match those derived values by live receipt ID and bundle hash. The
              original sample had one contributor and no independent reruns.
            </p>
            <p>
              A formal timing standard would need predeclared deadlines and tasks, repeated independent sessions,
              and held-out validation. Times are reported by the submitting machine. Signatures cannot prove a
              clock is accurate.
            </p>
          </div>
        </details>
      </section>
      <section className="rb-card rb-pad rb-stack">
        <h2 id="workloads">How places work</h2>
        <p>
          ReceiptIndex v0.4 through v0.8 keep the hardware rank when you filter. Other views rank the filtered current builds. We use recorded precision. Equal values share a place and the next
          place skips the tie. Unmeasured results, lone observations and long prompts have no place. Mixing
          hardware is exploratory.
        </p>
        <p>
          Group by model puts the visible rows under model headings. It preserves ranks and works with both
          Latest and All runs. See <a className="rb-link" href="#build-history">build history</a> for the matching rules.
        </p>
        <details>
          <summary>One user, shared server and tool use</summary>
          <div className="rb-stack">
            <p>
              One user measures output tokens per wall second including the first wait. The first streamed token
              can include reasoning. We show the median of draftable repeat medians. Tokens vary by tokenizer.
            </p>
            <p>
              For four or eight streams, multiply each repeat’s median per-stream rate by the stream count. Older
              logs may supply the aggregate directly. For both prompt sets, average the two estimates per repeat
              before taking the median. Every repeat median wait at that load must meet any selected wait limit. We
              cannot infer successful requests per second within a latency target.
            </p>
            <p>
              For each of six throughput groups, spread is the largest absolute deviation from the mean divided by
              the mean. Above 5% is flagged. Above 10% fails the throughput check. Wait variation is separate.
            </p>
            <p>
              Tool use shows exact point share or full passes divided by 109. On a tradeoff chart, a result is on
              the frontier if no other eligible result matches or beats both measures and improves at least one.
            </p>
            <div className="rb-row">
              <Link className="rb-link" href="/?hw=spark-2x&m=c1&floor=85">
                Try 85% tool points
              </Link>{" "}
              ·{" "}
              <Link className="rb-link" href="/?hw=spark-2x&m=c1&base=passes&floor=85">
                Try 85% full passes
              </Link>
            </div>
          </div>
        </details>
        <details>
          <summary>Long prompts and ReceiptIndex</summary>
          <p>
            One first request and one replay are observations. Reported length alone cannot prove cache state,
            retrieval quality or repeatability. The legacy 32K field name describes a target. Long prompts
            earn no points in v0.7, v0.6, v0.5 or v0.4. In <a href="#ranking" className="rb-link">v0.8</a>,
            8 points are reserved for long context (3 cold prefill, 3 warm replay requiring cache-reuse parity,
            2 verified context), shown separately in the scoring preview.
            Only the{" "}
            <a href="#ranking-v03" className="rb-link">v0.3 presets</a> assign points for the 32K probe.
          </p>
        </details>
      </section>
      <IndexMethod />
      <Version06Method />
      <PreviousIndexMethods />
    </div>
  );
}
