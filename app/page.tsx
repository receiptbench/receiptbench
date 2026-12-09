import Link from "next/link";
import { Suspense } from "react";
import { Leaderboard } from "@/components/Leaderboard";
import { WhyThisExists } from "@/components/WhyThisExists";
import { Podium } from "@/components/Podium";
import { TrustStrip } from "@/components/TrustStrip";
import { Badge } from "@/components/Badge";
import { Icon } from "@/components/Icon";
import { getRuns } from "@/lib/data";
import { day, modelName } from "@/lib/format";
import { engineLabel, hardwareLabel } from "@/lib/hardware";
import { isRanked } from "@/lib/levels";
import type { Run } from "@/lib/types";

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

/** Runs the bot accepted that are not ranked yet. Shown honestly, below the ranked table. */
function SubmittedList({ runs }: { runs: Run[] }) {
  if (!runs.length) return null;
  return (
    <section aria-labelledby="submitted-h" className="space-y-3">
      <h2 id="submitted-h" className="flex items-center gap-2 text-xl font-semibold">
        <Icon name="upload" size={20} className="text-muted" />
        Submitted, not ranked yet
      </h2>
      <p className="text-sm text-muted">These signed bundles passed the bot checks. They rank once they reach Harness-valid.</p>
      <ul className="space-y-2">
        {runs.map((r) => (
          <li key={r.run_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel p-4">
            <Badge level={r.cert_level} />
            <Link href={"/run/" + encodeURIComponent(r.run_id)} className="prose-link font-semibold">{modelName(r)}</Link>
            <span className="text-sm text-muted">{hardwareLabel(r.hardware.hardware_class)} · {engineLabel(r.software.engine)} · {r.quant}</span>
            <span className="text-sm text-muted sm:ml-auto">{r.submitter} · <time dateTime={r.submitted_at}>{day(r.submitted_at)}</time></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function Home() {
  const runs = await getRuns();
  const ranked = runs.filter((r) => isRanked(r.cert_level));
  const submitted = runs.filter((r) => !isRanked(r.cert_level)).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));

  return (
    <div className="space-y-6 lg:space-y-4">
      <div className="space-y-2">
        <div className="grid items-start gap-4 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-7">
            <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] lg:whitespace-nowrap lg:text-[40px]">Comparable numbers. Actual receipts.</h1>
            <p className="mt-2 text-base text-muted">Open standard for local AI. Pinned tools, signed receipts, independent re-runs.</p>
          </div>
          <div className="lg:col-span-5">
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
              The leaderboard fills in as runs reach Harness-valid. Nothing here is estimated or made up: when a run shows up, its raw data and signed bundle come with it.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/submit" className="btn-primary">Submit the first run</Link>
              <Link href="/standard" className="btn-secondary">How certification works</Link>
            </div>
          </div>
        </section>
      ) : (
        <Suspense fallback={<p className="text-muted">Loading the leaderboard</p>}>
          <Leaderboard runs={ranked} />
        </Suspense>
      )}

      <SubmittedList runs={submitted} />
    </div>
  );
}
