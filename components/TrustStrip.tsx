import Link from "next/link";
import { HARNESSES } from "@/lib/harnesses";
import { day } from "@/lib/format";
import type { Run } from "@/lib/types";

export function TrustStrip({ runs }: { runs: Run[] }) {
  const latest = runs.length ? [...runs].sort((x, y) => y.submitted_at.localeCompare(x.submitted_at))[0].submitted_at : null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-line py-3 text-sm text-muted">
      <span>
        Pinned harnesses:{" "}
        {HARNESSES.map((h, i) => (
          <span key={h.name}>
            {i ? ", " : ""}
            <a className="prose-link font-mono" href={h.url + "/commit/" + h.commit}>{h.name} {h.commit.slice(0, 7)}</a>
          </span>
        ))}
      </span>
      <span>Data as of {latest ? day(latest) : "no runs yet"}</span>
      <Link href="/changelog" className="prose-link">Changelog</Link>
      <Link href="/about#cli" className="prose-link">What the CLI does on your machine</Link>
    </div>
  );
}
