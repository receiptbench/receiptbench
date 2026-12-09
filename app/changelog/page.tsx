import type { Metadata } from "next";

export const metadata: Metadata = { title: "Changelog" };

const ENTRIES = [
  {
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
        <section key={e.date} aria-labelledby={"c-" + e.date}>
          <p className="font-mono text-sm text-muted"><time dateTime={e.date}>{e.date}</time></p>
          <h2 id={"c-" + e.date} className="mt-1 text-xl font-semibold">{e.title}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted">
            {e.items.map((i) => <li key={i}>{i}</li>)}
          </ul>
        </section>
      ))}
    </article>
  );
}
