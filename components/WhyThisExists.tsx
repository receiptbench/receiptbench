import Link from "next/link";
import { Icon } from "./Icon";

const LINKS = [
  { href: "https://x.com/Beast_Llama_", label: "X @Beast_Llama_", icon: "x-logo" as const },
  { href: "https://github.com/beastllama", label: "GitHub beastllama", icon: "github" as const },
  { href: "https://randomllama.dev", label: "randomllama.dev", icon: "globe" as const },
  { href: "https://github.com/receiptbench/receiptbench", label: "ReceiptBench repo", icon: "folder-git-2" as const },
];

const TEXT = "There was no standard. I kept chasing local AI benchmarks that changed every week, so I built one that doesn't. Same tools, pinned by commit, with signed bundles and raw data. The signature shows a bundle was not edited after it was signed. It does not prove the numbers are real. Validation comes from reproducible raw logs, 14 automated bot checks, and maintainer review to Harness-valid.";

export function WhyThisExists({ headingLevel = "h2", variant = "about" }: { headingLevel?: "h1" | "h2"; variant?: "home" | "about" }) {
  if (variant === "home") {
    return (
      <section aria-labelledby="why-h" className="rounded-xl border border-line bg-panel px-4 py-3 text-sm leading-5">
        <h2 id="why-h" className="inline font-semibold text-ink">Why this exists </h2>
        <p className="inline text-ink">No benchmark stayed the same for a week, so I built one that does: same tools, pinned by commit, signed bundles with raw data. The signature shows no edits after signing, not that the numbers are real. Reproducible raw logs, 14 automated checks, and maintainer review validate runs to Harness-valid. </p>
        <Link href="/about" className="prose-link why-more">More on About <Icon name="arrow-right" size={14} className="why-arrow" /></Link>
      </section>
    );
  }
  const H = headingLevel;
  return (
    <section aria-labelledby="why-h" className="max-w-prose">
      <H id="why-h" className={headingLevel === "h1" ? "text-[28px] font-bold tracking-tight sm:text-[40px]" : "text-base font-semibold text-ink"}>
        Why this exists
      </H>
      <p className={(headingLevel === "h1" ? "mt-4 text-xl leading-relaxed" : "mt-2") + " text-ink"}>{TEXT}</p>
      <p className="mt-3 text-sm text-muted">Built by Robert Hattala, Random Llama Software.</p>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {LINKS.map((l) => (
          <li key={l.href}>
            <a href={l.href} className="prose-link inline-flex min-h-8 items-center gap-2">
              <Icon name={l.icon} size={16} />
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
