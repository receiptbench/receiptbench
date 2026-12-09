import type { Metadata } from "next";
import Link from "next/link";
import { WhyThisExists } from "@/components/WhyThisExists";

export const metadata: Metadata = { title: "Why this exists" };

export default function About() {
  return (
    <article className="mx-auto max-w-2xl space-y-8">
      <WhyThisExists headingLevel="h1" />
      <p className="text-muted">
        The certification ladder is Submitted, Harness-valid, Verified, Reference. Runs rank from Harness-valid and up (a full Tier 2 harness run). Verified means someone else re-ran it within tolerance, and nobody verifies their own runs.
      </p>
      <section aria-labelledby="cli" className="space-y-3">
        <h2 id="cli" className="text-xl font-semibold">What the CLI does on your machine</h2>
        <ul className="list-disc space-y-2 pl-5 text-muted">
          <li>It downloads the two pinned benchmark harnesses, sparklab and tool-eval-bench, at fixed commits, and runs them against your model server.</li>
          <li>It records your hardware, engine and settings, and reads model file hashes from the Hugging Face API to confirm the revision.</li>
          <li>It writes one signed bundle file on your machine. You can open it and read everything inside before you share it.</li>
          <li>Only if you add <span className="font-mono">--submit</span> does it ask you to sign in to Hugging Face, and then it uploads that one bundle as a pull request on the results dataset.</li>
          <li>It collects nothing else. There is no telemetry.</li>
        </ul>
      </section>
      <p>
        <Link href="/standard" className="prose-link">Read the standard</Link>
      </p>
    </article>
  );
}
