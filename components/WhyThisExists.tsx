import Link from "next/link";
import { Icon } from "./Icon";

const LINKS = [
  { href: "https://x.com/Beast_Llama_", label: "X @Beast_Llama_", icon: "x-logo" as const },
  { href: "https://github.com/beastllama", label: "GitHub beastllama", icon: "github" as const },
  { href: "https://randomllama.dev", label: "randomllama.dev", icon: "globe" as const },
  { href: "https://github.com/receiptbench/receiptbench", label: "ReceiptBench repo", icon: "folder-git-2" as const },
];

const TEXT = "I built ReceiptBench so local AI benchmarks could use the same tools, pinned by commit. Signed bundles preserve the raw results and their provenance. GitHub Actions checks the bundle and publishes passing runs as Harness-valid. Independent reruns are how a receipt earns Verified status.";

export function WhyThisExists({ headingLevel = "h2", variant = "about" }: { headingLevel?: "h1" | "h2"; variant?: "home" | "about" }) {
  if (variant === "home") {
    return (
      <>
        <section aria-labelledby="why-h" className="hidden rounded-xl border border-line bg-panel px-4 py-3 text-sm leading-5 md:block">
          <h2 id="why-h" className="inline font-semibold text-ink">Why this exists </h2>
          <p className="inline text-ink">{TEXT} </p>
          <Link href="/about" className="prose-link why-more">More on About <Icon name="arrow-right" size={14} className="why-arrow" /></Link>
        </section>
        <details className="disclosure text-sm md:hidden">
          <summary>Why this exists</summary>
          <p className="mb-2 text-muted">{TEXT}</p>
          <Link href="/about" className="prose-link">More on About</Link>
        </details>
      </>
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
