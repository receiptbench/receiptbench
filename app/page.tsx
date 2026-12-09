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
      <div className="grid grid-cols-[56px_2fr_1fr_1fr_1fr] gap-4 border-b border-line px-4 py-3 text-xs font-semibold text-muted">
        <span>Rank</span><span>Model</span><span>Cert</span><span className="text-right">C1 tok/s</span><span className="text-right">C4 tok/s</span>
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid grid-cols-[56px_2fr_1fr_1fr_1fr] items-center gap-4 border-b border-line px-4 py-6 last:border-b-0">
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
    <div className="space-y-6 lg:space-y-2">
      <div className="space-y-2">
        <div className="grid items-start gap-4 xl:grid-cols-12 xl:gap-6">
          <div className="xl:col-span-7">
            <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] xl:whitespace-nowrap lg:text-[40px]">Comparable numbers. Actual receipts.</h1>
            <p className="mt-2 text-base text-muted">Open standard for local AI. Pinned tools, signed bundles, raw data you can check.</p>
          </div>
          <div className="xl:col-span-5">
            <WhyThisExists variant="home" />
          </div>
        </div>
        <TrustStrip runs={runs} />
      </div>

      {ranked.length === 0 ? (
        <section aria-labelledby="empty" className="space-y-6">
          <Podium top={[]} metricLabel="C1 tok/s" unit="tok/s" digits={0} newest={null} countUp={false} />
          <GhostTable />
          <div className="text-center">
            <h2 id="empty" className="text-xl font-semibold">No ranked runs yet</h2>
            <p className="mx-auto mt-2 max-w-prose text-muted">
              The leaderboard fills in as submitted runs are reviewed and promoted to Harness-valid. Nothing here is estimated or made up: when a run shows up, its raw data and signed bundle come with it.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/submit" className="btn-primary">Submit the first run</Link>
              <Link href="/standard" className="btn-secondary">How ranking works</Link>
            </div>
          </div>
        </section>
      ) : (
        <Suspense fallback={<p className="text-muted">Loading the leaderboard</p>}>
          <Leaderboard runs={ranked} />
        </Suspense>
      )}
    </div>
  );
}
