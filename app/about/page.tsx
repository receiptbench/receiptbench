import type { Metadata } from "next";
import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { WhyThisExists } from "@/components/WhyThisExists";

export const metadata: Metadata = { title: "Why this exists" };

const CLI: { icon: IconName; title: string; text: React.ReactNode }[] = [
  { icon: "download", title: "Pinned harnesses", text: "Downloads sparklab and tool-eval-bench at fixed commits and runs them against your model server." },
  { icon: "cpu", title: "Records your rig", text: "GPU model, driver, power limit, clocks and temperatures; CPU model; kernel and OS version; the engine, quant and settings you pass; model file hashes from the Hugging Face API to confirm the revision; the container image digest when you pass --container." },
  { icon: "eye-off", title: "Leaves out what identifies your machine", text: <>Listening port numbers only, with no addresses. GPU process names as basenames, with no paths or PIDs. Kernel error lines without your hostname. Network link state with MAC addresses and GUIDs removed. <span className="font-mono">--launch-args</span> with API keys, tokens and home folder paths replaced by <span className="font-mono">&lt;redacted&gt;</span> or <span className="font-mono">~</span>.</> },
  { icon: "file-signature", title: "One signed bundle", text: "Written on your machine: result.json, the provenance files above, the raw harness CSVs and the tool-eval JSON. Open it and read everything inside before you share it." },
  { icon: "upload-cloud", title: "Uploads only with --submit", text: <>Only <span className="font-mono">run --submit</span> or <span className="font-mono">submit</span> upload. First they print every file in the bundle and the full text of result.json and the provenance files, then ask before uploading. <span className="font-mono">--yes</span> skips the question, not the preview. The upload is a pull request with that one bundle on the public results dataset, under your Hugging Face account.</> },
  { icon: "shield-check", title: "Cookieless website analytics, and every CLI network call listed", text: "The website uses Vercel Web Analytics (cookieless page views). The CLI has no usage tracking. The CLI talks to GitHub (to clone the two pinned harnesses), PyPI (tool-eval-bench dependencies), Hugging Face (weight hashes, the tokenizer, and your upload if you choose to submit) and your own model server. Nothing else." },
];

export default function About() {
  return (
    <article className="mx-auto max-w-2xl space-y-8">
      <WhyThisExists headingLevel="h1" />
      <p className="text-muted">
        The ladder is Submitted, Harness-valid, Verified, Reference. Runs rank from Harness-valid and up (a full Tier 2 harness run). Verified means a different account re-ran it within tolerance (5% throughput, 10% time to first token, 1.5 Tool-Eval points). There is no automated verification yet: a maintainer records it by hand, and hardware identity is not checked.
      </p>
      <section aria-labelledby="cli" className="space-y-3">
        <h2 id="cli" className="text-xl font-semibold">What the CLI does on your machine</h2>
        <ul className="space-y-3">
          {CLI.map((c) => (
            <li key={c.title} className="flex gap-3">
              <span aria-hidden="true" className="mt-1 text-gold"><Icon name={c.icon} size={20} /></span>
              <span>
                <span className="font-semibold text-ink">{c.title}</span>
                <span className="block text-sm text-muted">{c.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <p>
        <Link href="/standard" className="prose-link">Read the standard</Link>
      </p>
    </article>
  );
}
