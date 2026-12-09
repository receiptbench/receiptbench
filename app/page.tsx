import Link from "next/link";
import { Suspense } from "react";
import { Leaderboard } from "@/components/Leaderboard";
import { WhyThisExists } from "@/components/WhyThisExists";
import { TrustStrip } from "@/components/TrustStrip";
import { Icon } from "@/components/Icon";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";
import { datasetUrl } from "@/lib/site";

export const revalidate = 600;

export default async function Home() {
  const runs = await getRuns();
  const ranked = runs.filter((r) => isRanked(r.cert_level));
  const submittedCount = runs.length - ranked.length;
  const dsUrl = datasetUrl();

  return (
    <div className="home-stack">
      <div className="home-hero">
        <div className="hero-title">
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] xl:whitespace-nowrap lg:text-[40px]">Comparable numbers. Actual receipts.</h1>
          <p className="mt-2 text-base text-muted">Open standard for local AI. Pick your rig, compare verified throughput and Tool-Eval, inspect every signed receipt.</p>
        </div>
        <div className="hero-why">
          <WhyThisExists variant="home" />
        </div>
        <div className="hero-trust">
          <TrustStrip runs={ranked} />
        </div>
      </div>

      {ranked.length === 0 ? (
        <section aria-labelledby="empty" className="card mt-4 max-w-2xl space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold">
            <Icon name="receipt" size={16} />
            <span>Leaderboard ready for first verified run</span>
          </div>
          <h2 id="empty" className="text-2xl font-bold tracking-tight text-ink">No ranked runs yet</h2>
          <p className="max-w-prose text-base text-muted">
            Works on any local GPU, Mac, or multi-box rig serving an OpenAI-compatible API. One CLI command probes your server, runs both pinned harnesses, signs the bundle, and opens your PR.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit the first run
            </Link>
            <Link href="/standard" className="btn-secondary">How ranking works</Link>
            {submittedCount > 0 ? (
              <Link href="/submit#status" className="btn-ghost text-sm">
                {submittedCount} {submittedCount === 1 ? "submission" : "submissions"} waiting review
              </Link>
            ) : null}
          </div>
        </section>
      ) : (
        <Suspense fallback={<p className="text-muted">Loading the leaderboard</p>}>
          <Leaderboard runs={ranked} submittedCount={submittedCount} datasetBase={dsUrl} />
        </Suspense>
      )}
    </div>
  );
}
