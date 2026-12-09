import type { Metadata } from "next";
import { Badge } from "@/components/Badge";
import { HARNESSES } from "@/lib/harnesses";
import { LEVELS, LEVEL_ORDER } from "@/lib/levels";
import { SCHEMA } from "@/lib/schema";

export const metadata: Metadata = { title: "The standard" };

const TOLERANCES: [string, string][] = [
  ["Decode tok/s (C1, C4, C8)", "Within 5% of the claim"],
  ["Time to first token", "Within 10%"],
  ["Tool-Eval score", "Within 1.5 points"],
  ["Repeat noise", "Over 5% is flagged, over 10% fails"],
];

const TIERS: [string, string, string][] = [
  ["Tier 2A: sparklab", "Yes", "agent_bench.py unmodified: server usage tokens, draftable and adversarial corpora, C1, C4 and C8, 3 repeats, raw CSVs."],
  ["Tier 2B: tool-eval-bench", "Yes", "Hard Mode, seed 42, thinking on and off."],
  ["Tier 2C: provenance", "Yes", "Harness commits and tree SHA-256s, weight SHA-256s for the declared revision, container digest, GPU clocks before and after, link state, idle-port proof, kernel error log, client-side token re-count. All reported by the CLI."],
  ["Tier 1: dev checks", "No", "Optional quick checks while you build. Never ranked."],
];

const CHEATS: [string, string][] = [
  ["Edit numbers after the run", "Signed bundle and manifest, and the bot recomputes metrics from the raw CSV. This catches edits after the run, not a fabricated CSV."],
  ["Count tokens by words or characters", "Tokens come from the API usage field. The CLI re-counts them with the pinned tokenizer and reports the result; the bot checks that report and cannot re-run it."],
  ["Post only the best repeat", "Every repeat is stored. The median is reported. High variance is flagged."],
  ["Win with easy text under speculative decoding", "Draftable and adversarial corpora are both required."],
  ["Different weights than claimed", "Weight hashes come from Hugging Face for the declared revision. They do not prove which weights were served, so the model is shown as declared."],
  ["Modified harness", "The bundle reports the pinned commit, a clean checkout and a tree hash of each harness. The bot checks the report, not the machine."],
  ["Verify your own run", "The validator rejects a verification by the same account or the same signing key. A second account defeats this, so it is a rule on names and keys, not identity."],
];

const PLANNED_V02 = new Set(["prefill_32k_toks", "prefill_128k_toks", "prefill_256k_toks", "needle_score", "soak_minutes", "kernels_sha256"]);

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function SimpleTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-panel" tabIndex={0} role="region" aria-label={caption + " table"}>
      <table className="w-full border-collapse text-base">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{head.map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              <th scope="row" className="td whitespace-normal text-left font-semibold">{r[0]}</th>
              {r.slice(1).map((c, i) => <td key={i} className="td whitespace-normal text-muted">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Standard() {
  return (
    <div className="space-y-12">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">The standard <span className="text-muted">v0.1</span></h1>
        <p className="mt-2 max-w-prose text-xl text-muted">A rulebook plus a harness. The checks catch mistakes and inconsistent data, not deliberate fakes. A run ranks only after it passes the checks and a maintainer promotes it.</p>
      </header>

      <section aria-labelledby="ladder" className="space-y-4">
        <h2 id="ladder" className="text-xl font-semibold">The ladder</h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {LEVEL_ORDER.map((l) => (
            <li key={l} className="card space-y-2">
              <Badge level={l} />
              <p>{LEVELS[l].meaning}</p>
              <p className="text-sm text-muted">You: {LEVELS[l].you}</p>
            </li>
          ))}
        </ol>
        <p className="text-muted">Harness-valid and up ranks. A verifier must be a different account with a different key. That is a rule on account names and keys, so a second account could get around it.</p>
      </section>

      <section aria-labelledby="run" className="space-y-4">
        <h2 id="run" className="text-xl font-semibold">What a ranked run does</h2>
        <SimpleTable caption="Ranked run steps" head={["Step", "Ranks?", "What runs"]} rows={TIERS} />
        <p className="text-muted">
          C4 and C8 are the mean of the draftable and adversarial aggregate throughput for each repeat, then the median across repeats.
          Harnesses:{" "}
          {HARNESSES.map((h, i) => (
            <span key={h.name}>
              {i ? " and " : ""}
              <a href={`${h.url}/tree/${h.commit}`} className="prose-link">{h.owner}/{h.name}@{h.commit.slice(0, 7)}</a>
            </span>
          ))}
          .
        </p>
      </section>

      <section aria-labelledby="tol" className="space-y-4">
        <h2 id="tol" className="text-xl font-semibold">Verification tolerances</h2>
        <SimpleTable caption="Verification tolerances" head={["Metric", "Rule"]} rows={TOLERANCES} />
        <p className="text-muted">There is no automated verification flow yet. A maintainer records a Verified run by hand, and hardware identity is not checked.</p>
      </section>

      <section aria-labelledby="cheats" className="space-y-3">
        <h2 id="cheats" className="text-xl font-semibold">How cheating gets caught</h2>
        <details className="disclosure">
          <summary>Show the {CHEATS.length} checks</summary>
          <div className="mt-3"><SimpleTable caption="How cheating gets caught" head={["Cheat", "How it gets caught"]} rows={CHEATS} /></div>
        </details>
      </section>

      <section aria-labelledby="schema" className="space-y-3">
        <h2 id="schema" className="text-xl font-semibold">Result schema</h2>
        <p className="text-muted">One row per run in the results dataset. The CLI fills almost every field.</p>
        <p className="text-muted">Planned for v0.2: prefill at 32k, 128k and 256k, needle, soak, kernel SHA-256s, and the tool-eval long perf preset. The CLI does not capture these yet.</p>
        <div className="space-y-2">
          {Object.entries(SCHEMA).map(([group, rows]) => (
            <details key={group} className="disclosure" id={`schema-${slug(group)}`}>
              <summary>{group} <span className="font-normal text-muted">({rows.length} fields)</span></summary>
              <div className="mt-2"><SimpleTable caption={`${group} fields`} head={["Field", "Type", "Who fills it"]} rows={rows.map((r) => (PLANNED_V02.has(r[0]) ? [r[0], r[1], "Planned for v0.2"] : r))} /></div>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="gov" className="space-y-3">
        <h2 id="gov" className="text-xl font-semibold">Licensing and governance</h2>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          <li>ReceiptBench code is Apache-2.0. Results are CC-BY-4.0.</li>
          <li>Models are referenced by Hugging Face repo and revision. Weights are never rehosted.</li>
          <li>Both harnesses are MIT and run unmodified from their own repos.</li>
        </ul>
      </section>
    </div>
  );
}
