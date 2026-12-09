import { Icon } from "./Icon";

const LINKS = [
  { href: "https://x.com/Beast_Llama_", label: "X @Beast_Llama_", icon: "x-logo" as const },
  { href: "https://github.com/beastllama", label: "GitHub beastllama", icon: "github" as const },
  { href: "https://randomllama.dev", label: "randomllama.dev", icon: "globe" as const },
  { href: "https://github.com/receiptbench/receiptbench", label: "ReceiptBench repo", icon: "github" as const },
];

export function WhyThisExists({ headingLevel = "h2", variant = "about" }: { headingLevel?: "h1" | "h2"; variant?: "home" | "about" }) {
  const H = headingLevel;
  return (
    <section aria-labelledby="why-h" className="max-w-prose">
      <H id="why-h" className={headingLevel === "h1" ? "text-3xl font-bold tracking-tight sm:text-4xl" : "text-base font-semibold text-ink"}>
        Why this exists
      </H>
      <p className={(headingLevel === "h1" ? "mt-4 text-xl leading-relaxed" : "mt-2") + " text-ink"}>
        There was no standard. I kept chasing local AI benchmarks that changed every week, so I built one that doesn&apos;t. Same tools, pinned by commit, with signed receipts anyone can check.
      </p>
      {variant === "about" ? <p className="mt-3 text-sm text-muted">Built by Robert Hattala, Random Llama Software.</p> : null}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {(variant === "home" ? LINKS.filter((l) => l.href !== "https://randomllama.dev") : LINKS).map((l) => (
          <li key={l.href}>
            <a href={l.href} className="prose-link inline-flex min-h-8 items-center gap-1.5">
              <Icon name={l.icon} size={15} />
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
