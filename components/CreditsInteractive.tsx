"use client";

import { useState } from "react";
import { CREDIT_CATEGORIES, CREDIT_ITEMS, type CreditCategory } from "@/lib/credits";
import { HARNESSES } from "@/lib/harnesses";
import { Icon } from "./Icon";

export function HarnessLicenseCards() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copyLicense(name: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(name);
      window.setTimeout(() => setCopied((cur) => (cur === name ? null : cur)), 1800);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {HARNESSES.map((h) => {
        const isCopied = copied === h.name;
        return (
          <div key={h.name} className="about-feature-card card flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-gold">
                  {h.tier} · Pinned Harness
                </span>
                <span className="req-pill">MIT License</span>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-ink">
                  <a
                    href={h.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 hover:text-gold sm:min-h-0"
                  >
                    <span>
                      {h.owner}/{h.name}
                    </span>
                    <Icon name="external-link" size={14} className="text-muted" />
                  </a>
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {h.name === "sparklab"
                    ? "Throughput benchmark suite: agent_bench.py, draftable and adversarial corpora, C1/C4/C8 repeats, and raw CSV output."
                    : "Tool-calling accuracy suite: Hard Mode scenarios (seed 42, thinking on and off). Contributors include siertum, jetnet, Whning0513, lhl, and ivanfioravanti."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`${h.url}/tree/${h.commit}`}
                  target="_blank"
                  rel="noreferrer"
                  className="social-pill font-mono text-xs"
                >
                  <Icon name="pin" size={13} className="text-gold" />
                  <span>{h.commit.slice(0, 12)}</span>
                  {h.tag ? <span className="text-muted">({h.tag})</span> : null}
                </a>
                <button
                  type="button"
                  onClick={() => copyLicense(h.name, h.license)}
                  className="social-pill text-xs"
                >
                  <Icon name={isCopied ? "check" : "copy"} size={13} className={isCopied ? "text-good" : "text-muted"} />
                  <span>{isCopied ? "MIT text copied" : "Copy MIT text"}</span>
                </button>
              </div>
            </div>

            <details className="disclosure">
              <summary>Read full MIT license text</summary>
              <pre
                className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-3.5 font-mono text-xs leading-relaxed text-ink"
                tabIndex={0}
              >
                {h.license}
              </pre>
            </details>
          </div>
        );
      })}
    </div>
  );
}

const CATEGORY_ICON: Record<CreditCategory, "folder-git-2" | "cpu" | "globe"> = {
  harnesses: "folder-git-2",
  engines: "cpu",
  community: "globe",
};

export function CreditsDirectory() {
  const [cat, setCat] = useState<"all" | CreditCategory>("all");

  const items = cat === "all" ? CREDIT_ITEMS : CREDIT_ITEMS.filter((i) => i.category === cat);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Credit categories">
          {CREDIT_CATEGORIES.map((c) => {
            const count =
              c.id === "all" ? CREDIT_ITEMS.length : CREDIT_ITEMS.filter((i) => i.category === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={cat === c.id}
                data-active={cat === c.id}
                onClick={() => setCat(c.id)}
                className="quickpick"
              >
                {c.label} <span className="font-mono text-xs opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
        <p role="status" className="font-mono text-xs text-muted">{items.length} {items.length === 1 ? "project" : "projects"} credited</p>
      </div>

      <ul key={cat} className="about-panel-fade grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const inner = (
            <div className="flex h-full flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-panel2 text-ink">
                    <Icon name={CATEGORY_ICON[item.category]} size={15} />
                  </span>
                  <span className="req-pill text-[11px]">{item.license}</span>
                </div>

                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-semibold text-ink">
                    <span>{item.name}</span>
                    {item.url ? <Icon name="external-link" size={13} className="text-muted" /> : null}
                  </h3>
                  {item.author ? (
                    <p className="font-mono text-xs text-gold">{item.author}</p>
                  ) : null}
                </div>

                <p className="text-sm leading-relaxed text-muted">{item.usedFor}</p>
              </div>

              <p className="border-t border-line pt-2.5 text-xs text-muted">{item.note}</p>
            </div>
          );

          return (
            <li key={item.id} className="about-feature-card card">
              {item.url ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block h-full focus:outline-none"
                >
                  {inner}
                </a>
              ) : (
                inner
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
