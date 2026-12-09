import Link from "next/link";
import { Suspense } from "react";
import { Leaderboard } from "@/components/Leaderboard";
import { WhyThisExists } from "@/components/WhyThisExists";
import { Podium } from "@/components/Podium";
import { TrustStrip } from "@/components/TrustStrip";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";

export const revalidate = 600;

function GhostTable() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="grid grid-cols-[56px_2fr_1fr_1fr_1fr] gap-4 border-b border-line px-4 py-3 text-[13px] font-semibold text-muted">
        <span>Rank</span><span>Model</span><span>Cert</span><span className="text-right">C1 tok/s</span><span className="text-right">C4 tok/s</span>
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid grid-cols-[56px_2fr_1fr_1fr_1fr] items-center gap-4 border-b border-line px-4 py-5 last:border-b-0">
          <div className="ghost-bar w-4" />
          <div className="ghost-bar w-3/4" />
          <div className="ghost-bar w-2/3" />
          <div className="ghost-bar ml-auto w-12" />
          <div className="ghost-bar ml-auto w-12" />
        </div>
      ))}
    </div>
  );
}

export default async function Home() {
  const runs = await getRuns();
  const ranked = runs.filter((r) => isRanked(r.cert_level));

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="max-w-3xl">
        <h1 className="text-[32px] font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">Comparable numbers.<br className="hidden md:block" /><span className="md:hidden"> </span>Actual receipts.</h1>
        <p className="mt-2 text-lg text-muted md:mt-3">Open standard for local AI. Pinned tools, signed receipts, independent re-runs.</p>
        <div className="mt-4">
          <WhyThisExists variant="home" />
        </div>
      </div>

      <TrustStrip runs={runs} />

      {ranked.length === 0 ? (
        <section aria-labelledby="empty" className="space-y-6">
          <Podium top={[]} metricLabel="" digits={0} newest={null} empty="No certified runs yet. The podium fills in when runs pass the harness checks." countUp={false} />
          <GhostTable />
          <div className="text-center">
            <h2 id="empty" className="text-xl font-semibold">No certified runs yet</h2>
            <p className="mx-auto mt-2 max-w-prose text-muted">
              The leaderboard fills in as runs pass the harness checks. Nothing here is estimated or made up: when a run shows up, its raw data and signed bundle come with it.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link href="/submit" className="btn-primary">Submit the first run</Link>
              <Link href="/standard" className="btn-secondary">How certification works</Link>
            </div>
          </div>
        </section>
      ) : (
        <Suspense fallback={<p className="text-muted">Loading the leaderboard…</p>}>
          <Leaderboard runs={ranked} />
        </Suspense>
      )}
    </div>
  );
}
