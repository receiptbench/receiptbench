import Link from "next/link";
import { HARNESSES } from "@/lib/harnesses";
import { day } from "@/lib/format";
import type { Run } from "@/lib/types";
import { Icon } from "./Icon";
import { Tip } from "./Tip";

const HARNESS_TIPS: Record<string, string> = {
  sparklab: "Throughput harness (C1, C4, C8, TTFT). Runs on any local GPU, Mac, or multi-box rig, not DGX Spark-only.",
  "tool-eval-bench": "Measures tool-calling accuracy in Hard Mode (thinking on and off).",
};

const SOCIAL = [
  { href: "https://github.com/beastllama", label: "GitHub", ariaLabel: "GitHub beastllama", icon: "github" as const },
  { href: "https://github.com/receiptbench/receiptbench", label: "Repo", ariaLabel: "ReceiptBench repository", icon: "folder-git-2" as const },
];

/** Pins, data date, changelog, CLI note and the maker links. Items wrap with gaps instead of "·" separators. */
export function TrustStrip({ runs }: { runs: Run[] }) {
  const latest = runs.length ? [...runs].sort((x, y) => y.submitted_at.localeCompare(x.submitted_at))[0].submitted_at : null;
  const short = latest ? day(latest).replace(/, \d{4}$/, "") : null;
  const pins = (
    <span className="trust-pin-list">
      <Icon name="pin" aria-hidden="true" />
      <span className="sr-only">Pinned harnesses</span>
      {HARNESSES.map((h) => (
        <span key={h.name} className="pin-chip inline-flex items-center gap-1 whitespace-nowrap">
          <a className="prose-link font-mono" href={h.url + "/commit/" + h.commit}>{h.name} <span className="text-muted">{h.commit.slice(0, 7)}</span></a>
          {HARNESS_TIPS[h.name] ? <Tip label={h.name} text={HARNESS_TIPS[h.name]} /> : null}
        </span>
      ))}
    </span>
  );
  const projectLinks = (
    <>
      <Link href="/about#cli" className="prose-link inline-flex min-h-8 items-center gap-2 whitespace-nowrap"><Icon name="shield-check" />What the CLI does</Link>
      <span className="trust-social inline-flex flex-wrap items-center gap-2">
        <a href="https://x.com/Beast_Llama_" className="prose-link inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap px-1"><Icon name="x-logo" size={14} />@Beast_Llama_</a>
        {SOCIAL.map((s) => (
          <a key={s.href} href={s.href} aria-label={s.ariaLabel} title={s.ariaLabel} className="social-pill">
            <Icon name={s.icon} size={14} />
            <span>{s.label}</span>
          </a>
        ))}
      </span>
    </>
  );
  return (
    <div className="trust flex flex-wrap items-center border-y border-line py-1 text-sm text-muted">
      <span className="hidden min-h-8 flex-wrap items-center md:inline-flex">{pins}</span>
      <span className="inline-flex min-h-8 items-center gap-2 whitespace-nowrap" title={latest ? "Data as of " + day(latest) : "No runs yet"}>
        <Icon name="calendar-clock" />
        <span className="sr-only">Data as of</span>
        {short ?? "No runs yet"}
      </span>
      <Link href="/changelog" className="prose-link inline-flex min-h-8 items-center gap-2 whitespace-nowrap"><Icon name="history" />Changelog</Link>
      <span className="hidden flex-wrap items-center gap-x-4 md:inline-flex">{projectLinks}</span>
      <details className="disclosure md:hidden">
        <summary>Harnesses and links</summary>
        <div className="mt-1 flex flex-col items-start gap-1 pb-2">
          {pins}
          {projectLinks}
        </div>
      </details>
    </div>
  );
}
