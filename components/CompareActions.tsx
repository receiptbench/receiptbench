"use client";

import { useState } from "react";
import { Icon } from "./Icon";

export interface CompareShareProps {
  markdown: string;
  swapHref: string;
}

export function CompareActions({ markdown, swapHref }: CompareShareProps) {
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setCopiedMd(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setCopiedUrl(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={swapHref} className="social-pill text-xs">
        <Icon name="columns-3" size={13} className="text-gold" />
        <span>Swap A / B</span>
      </a>
      <button type="button" onClick={copyMarkdown} className="social-pill text-xs">
        <Icon name={copiedMd ? "check" : "copy"} size={13} className={copiedMd ? "text-good" : "text-muted"} />
        <span>{copiedMd ? "Markdown copied" : "Copy Reddit Markdown"}</span>
      </button>
      <button type="button" onClick={copyLink} className="social-pill text-xs">
        <Icon name={copiedUrl ? "check" : "link"} size={13} className={copiedUrl ? "text-good" : "text-muted"} />
        <span>{copiedUrl ? "Link copied" : "Copy link"}</span>
      </button>
    </div>
  );
}
