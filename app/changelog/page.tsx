import type { Metadata } from "next";

export const metadata: Metadata = { title: "Changelog" };

const ENTRIES = [
  {
    id: "v0-2-1",
    date: "2026-12-09",
    title: "Multi-GPU, AMD, Windows & Engine Coverage (CLI v0.2.1)",
    items: [
      "Expanded hardware coverage from 12 to 33 classes: multi-GPU RTX 3090/4090/5090 (2x, 4x), RTX 4080/5080, A6000/6000 Ada/L40S/H100, Apple Silicon M1–M4 Ultra, AMD Strix Halo / RX 7900 XTX (1x, 2x) / MI300X, plus a custom rig fallback so no local rig is rejected.",
      "Added first-class ExLlama and Ollama engine support across the CLI, validator, and leaderboard.",
      "Cross-platform telemetry: Windows netstat idle-port proof, ROCm clock capture, and OS-aware validation so Windows RTX and AMD rigs pass cleanly without POSIX-only tools.",
    ],
  },
  {
    id: "v0-2-0",
    date: "2026-12-09",
    title: "Workbench, zero-form CLI, and CLI v0.2.0",
    items: [
      "Hardware-first leaderboard workbench: dropped the 220px podium so the table sits above the fold, renamed Quality to Tool-Eval, added a Speed vs. Tool-Eval Frontier chart toggle, an In-review queue indicator, and a 1-click Thermal Receipt drawer with signed JSON and .rbz downloads.",
      "Zero-form submission on /submit and CLI v0.2.0: auto-detects common local OpenAI-compatible ports, served model IDs, and Hugging Face HEAD revisions, adds fast /v1/models preflight, fixes Windows venv execution, and prints a Reddit-ready Markdown receipt.",
      "Run detail polish: apples-to-apples same-rig deltas, 10% repeat pass threshold aligned with the standard, Signed JSON / Verify .rbz / Share Markdown tabs, and fixed multiline reproduce commands.",
    ],
  },
  {
    id: "v0-1-0",
    date: "2026-12-09",
    title: "Launch: ReceiptBench v0.1 preview",
    items: [
      "Leaderboard with dropdown filters, a podium for the top 3, and sortable C1, C4, TTFT and Quality columns. Default sort is C1.",
      "Ladder: Submitted, Harness-valid, Verified, Reference. Runs rank from Harness-valid and up, after a maintainer promotes them.",
      "Signed bundles from the receiptbench CLI, checked against pinned sparklab and tool-eval-bench commits.",
      "Run pages with a receipt block, a share card and a compare page.",
    ],
  },
];

export default function Changelog() {
  return (
    <article className="mx-auto max-w-2xl space-y-8">
      <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Changelog</h1>
      {ENTRIES.map((e) => (
        <section key={e.id} aria-labelledby={"c-" + e.id}>
          <p className="font-mono text-sm text-muted"><time dateTime={e.date}>{e.date}</time></p>
          <h2 id={"c-" + e.id} className="mt-1 text-xl font-semibold">{e.title}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted">
            {e.items.map((i) => <li key={i}>{i}</li>)}
          </ul>
        </section>
      ))}
    </article>
  );
}
