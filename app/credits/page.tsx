import type { Metadata } from "next";
import Link from "next/link";
import { References } from "@/components/Methods";
import { CreditsDirectory, HarnessLicenseCards } from "@/components/CreditsInteractive";
import { Icon } from "@/components/Icon";
import { CREDIT_ITEMS } from "@/lib/credits";
import { HARNESSES } from "@/lib/harnesses";
import { ENGINES } from "@/lib/hardware";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Credits" };

function ReceiptRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="leader">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

export default function Credits() {
  const engineCount = Object.keys(ENGINES).length;

  return (
    <article className="space-y-12 pb-6">
      {/* Asymmetric Split Hero: Ecosystem Thanks + Attribution Receipt */}
      <header className="grid items-start gap-8 lg:grid-cols-12">
        <div className="about-rise space-y-5 lg:col-span-7">
          <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="receipt" size={14} />
            Open Ecosystem · Credits &amp; Licenses
          </p>
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[42px]">
            Standing on the local AI community&apos;s work.
          </h1>
          <p className="max-w-prose text-lg leading-relaxed text-muted">
            ReceiptBench does not invent a proprietary benchmark suite or rehost model weights. Both upstream harnesses run unmodified from their own repositories, pinned by exact commit, with full attribution and open licenses.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/standard" className="btn-primary">
              <Icon name="scale" size={16} />
              Read the standard
            </Link>
            <Link href="/submit" className="btn-secondary">
              Submit a run
            </Link>
            <a href={SITE.repo} target="_blank" rel="noreferrer" className="btn-ghost">
              Source repo
              <Icon name="external-link" size={14} />
            </a>
          </div>
        </div>

        {/* Signature Thermal Receipt: Attribution Plate */}
        <aside aria-label="Attribution and licensing receipt" className="about-rise about-delay-1 lg:col-span-5">
          <div className="paper">
            <p className="paper-head">ATTRIBUTION RECEIPT</p>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <ReceiptRow k="Pinned harnesses" v={`${HARNESSES.length} (MIT)`} />
              <ReceiptRow k="Supported engines" v={`${engineCount} presets`} />
              <ReceiptRow k="Credited projects" v={`${CREDIT_ITEMS.length} upstream`} />
              <ReceiptRow k="Rehosted weights" v="0 bytes (SHA refs)" />
            </dl>
            <hr className="paper-rule" />
            <dl className="space-y-1">
              <ReceiptRow k="ReceiptBench code" v="Apache-2.0" />
              <ReceiptRow k="Results dataset" v="CC-BY-4.0" />
              {HARNESSES.map((h) => (
                <ReceiptRow key={h.name} k={h.name} v={h.commit.slice(0, 7)} />
              ))}
            </dl>
            <hr className="paper-rule" />
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {HARNESSES.map((h) => (
                <a
                  key={h.name}
                  href={h.url}
                  target="_blank"
                  rel="noreferrer"
                  className="social-pill text-xs"
                >
                  <Icon name="github" size={13} />
                  <span>{h.name}</span>
                </a>
              ))}
            </div>
          </div>
        </aside>
      </header>

      {/* Featured Pinned Harnesses + Copyable MIT Licenses */}
      <section aria-labelledby="licenses" className="about-rise about-delay-2 space-y-4">
        <div>
          <h2 id="licenses" className="text-2xl font-bold tracking-tight text-ink">Pinned upstream harnesses</h2>
          <p className="mt-1 text-sm text-muted">
            Every ranked run executes these exact commits unmodified. Expand or copy the full MIT license text below.
          </p>
        </div>
        <HarnessLicenseCards />
      </section>

      {/* Filterable Ecosystem Directory */}
      <section aria-labelledby="ecosystem" className="space-y-4">
        <div>
          <h2 id="ecosystem" className="text-2xl font-bold tracking-tight text-ink">Engines, datasets &amp; community recipes</h2>
          <p className="mt-1 text-sm text-muted">
            Filter by category or click any project card to visit its upstream repository.
          </p>
        </div>
        <CreditsDirectory />
      </section>

      <References />

      {/* Independent Verifiers & Attribution Policy */}
      <section aria-labelledby="verifiers-h" className="card space-y-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-gold">
            <Icon name="user-check" size={18} />
          </span>
          <div className="space-y-1.5">
            <h2 id="verifiers-h" className="text-lg font-semibold text-ink">Independent verifiers &amp; consent-first credits</h2>
            <p className="max-w-prose text-sm leading-relaxed text-muted">
              Individual verifiers are only named publicly after they explicitly opt in. Missing a project or want your handle updated or removed? Open an issue or pull request on GitHub.
            </p>
            <div className="pt-1">
              <a href={SITE.repo} target="_blank" rel="noreferrer" className="social-pill text-xs">
                <Icon name="github" size={13} />
                <span>receiptbench/receiptbench</span>
                <Icon name="external-link" size={12} className="text-muted" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </article>
  );
}
