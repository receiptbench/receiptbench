"use client";

import { createContext, useContext, useState } from "react";
import { Command } from "./Command";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

import { CURRENT_INDEX, type IndexVersion } from "@/lib/receipt-index";

export const ReceiptVersion = createContext<IndexVersion>(CURRENT_INDEX);

export function RunProofTabs({
  receiptJson,
  messages,
  verifyCmd,
  bundleUrl,
}: {
  receiptJson: string;
  messages: Record<IndexVersion, {markdown: string; post: string}>;
  verifyCmd: string;
  bundleUrl: string | null;
}) {
  const { markdown, post } = messages[useContext(ReceiptVersion)];
  const [tab, setTab] = useState<"json" | "verify" | "share">("json");

  return (
    <section aria-labelledby="proof-h" className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <h2 id="proof-h" className="flex items-center gap-2 text-xl font-semibold text-ink">
          <Icon name="file-signature" size={20} className="text-gold" />
          Signed proof &amp; share
        </h2>
        <div className="grid w-full grid-flow-col sm:inline-flex sm:w-auto" role="group" aria-label="Proof and share views">
          <button
            type="button"
            aria-pressed={tab === "json"}
            data-active={tab === "json"}
            onClick={() => setTab("json")}
            className="quickpick justify-center"
          >
            Receipt JSON
          </button>
          <button
            type="button"
            aria-pressed={tab === "verify"}
            data-active={tab === "verify"}
            onClick={() => setTab("verify")}
            className="quickpick justify-center"
          >
            Verify .rbz
          </button>
          <button
            type="button"
            aria-pressed={tab === "share"}
            data-active={tab === "share"}
            onClick={() => setTab("share")}
            className="quickpick justify-center"
          >
            Share
          </button>
        </div>
      </div>

      {tab === "json" ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">Dataset summary for this receipt. {bundleUrl ? <a href={bundleUrl} className="prose-link">Download the signed .rbz bundle</a> : null}</p>
          <pre className="drawer-json" tabIndex={0} aria-label="Receipt JSON">
            <code>{receiptJson}</code>
          </pre>
          <CopyButton text={receiptJson} label="Copy JSON" />
        </div>
      ) : tab === "verify" ? (
        <div className="space-y-3 text-sm text-muted">
          <p>
            Download the signed <code className="font-mono text-ink">.rbz</code> archive to inspect the raw harness CSVs, tool-eval JSON, provenance snapshots, and ed25519 signature locally.
          </p>
          {bundleUrl ? (
            <div>
              <a href={bundleUrl} className="btn-secondary text-sm">
                <Icon name="download" size={16} />
                Download signed .rbz
              </a>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-line-strong p-3 text-ink">
              Example row: no signed <code className="font-mono">.rbz</code> archive exists on Hugging Face.
            </p>
          )}
          <Command text={verifyCmd} label="Copy verify command" missing={[]} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Paste directly into Reddit, GitHub issues, or Discord.</p>
          <pre className="agent-preview" tabIndex={0} aria-label="Markdown receipt preview">
            <code>{markdown}</code>
          </pre>
          <div className="flex flex-wrap items-center gap-3">
            <CopyButton text={markdown} label="Copy Markdown" />
            <CopyButton text={post} label="Copy one-line post" />
          </div>
        </div>
      )}
    </section>
  );
}
