import Link from "next/link";
import { Suspense } from "react";
import { Leaderboard } from "@/components/Leaderboard";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";

export const revalidate = 600;

export default async function Home() {
  const runs = await getRuns();
  const ranked = runs.filter((r) => isRanked(r.cert_level));

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Certified results</h1>
          <p className="mt-2 text-lg text-muted">Only certified runs are ranked. Every number links to its receipts.</p>
        </div>
        <Link href="/submit" className="btn-primary self-start sm:self-auto">Submit a run</Link>
      </div>

      {ranked.length === 0 ? (
        <section aria-labelledby="empty" className="rounded-xl border border-dashed border-line p-8 sm:p-12">
          <h2 id="empty" className="text-xl font-semibold">No certified runs yet</h2>
          <p className="mt-2 max-w-prose text-muted">
            The leaderboard fills in as runs pass the harness checks. Nothing here is estimated or made up: when a run shows up, its raw data and signed bundle come with it.
          </p>
          <p className="mt-4 max-w-prose text-muted">
            Have a local rig? Your run could be the first one. <Link href="/standard" className="prose-link">Read how certification works</Link>.
          </p>
        </section>
      ) : (
        <Suspense fallback={<p className="text-muted">Loading the leaderboard…</p>}>
          <Leaderboard runs={ranked} />
        </Suspense>
      )}

      <section aria-labelledby="why" className="rounded-xl border border-line bg-panel p-5 sm:p-6">
        <h2 id="why" className="text-lg font-semibold">why this exists</h2>
        <p className="mt-2 max-w-prose text-muted">
          there was no standard. i kept chasing benchmarks that were always changing, so i built one that doesn&apos;t. same tools, pinned, with receipts anyone can check.
        </p>
        <Link href="/about" className="prose-link mt-3 inline-flex min-h-11 items-center">More about ReceiptBench</Link>
      </section>
    </div>
  );
}
