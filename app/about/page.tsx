import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "why this exists" };

export default function About() {
  return (
    <article className="mx-auto max-w-2xl space-y-8">
      <header className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">why this exists</h1>
        <p className="text-xl leading-relaxed text-ink">
          there was no standard. i kept chasing benchmarks that were always changing, so i built one that doesn&apos;t. same tools, pinned, with receipts anyone can check.
        </p>
      </header>
      <p className="text-muted">
        The certification ladder is Submitted, Harness-valid, Verified, Reference. Only Verified and up rank, and nobody verifies their own runs.
      </p>
      <p>
        <Link href="/standard" className="prose-link">Read the standard</Link>
      </p>
    </article>
  );
}
