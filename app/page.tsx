import Link from "next/link";
import { ResultsBoard } from "@/components/ResultsBoard";
import { connection } from "next/server";
import { Icon } from "@/components/Icon";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";
import { datasetUrl } from "@/lib/site";

export const revalidate = 60;
export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  await connection();
  const runs = await getRuns();
  const ranked = runs.filter((r) => isRanked(r.cert_level));
  const submittedCount = runs.length - ranked.length;
  const dsUrl = datasetUrl();

  return (
    <div>
      {ranked.length === 0 ? (
        <section aria-labelledby="empty" className="card mt-4 max-w-2xl space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold">
            <Icon name="receipt" size={16} />
            <span>Local AI leaderboard</span>
          </div>
          <h1 id="empty" className="text-2xl font-bold tracking-tight text-ink">No ranked runs yet</h1>
          <p className="max-w-prose text-base text-muted">
            Works on any local GPU, Mac, or multi-box rig serving an OpenAI-compatible API. One CLI command probes your server, runs both pinned harnesses, signs the bundle, and opens your PR.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/submit" className="btn-primary">
              <Icon name="upload" size={16} />
              Submit the first run
            </Link>
            <Link href="/standard#ranking" className="btn-secondary">How ranking works</Link>
            {submittedCount > 0 ? (
              <Link href="/submit#status" className="btn-ghost text-sm">
                Track submissions
              </Link>
            ) : null}
          </div>
        </section>
      ) : (
        <ResultsBoard runs={ranked} dataset={dsUrl} />
      )}
    </div>
  );
}
