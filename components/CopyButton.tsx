"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

/**
 * Copy with a fixed width: the label swaps to "Copied" and the icon to a check inside the same box,
 * and the result is announced through a polite status region.
 */
export function CopyButton({ text, label = "Copy command", primary = false }: { text: string; label?: string; primary?: boolean }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const done = copiedText === text;
  const fallback = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    if (copiedText === null) return;
    const t = setTimeout(() => setCopiedText(null), 2500);
    return () => clearTimeout(t);
  }, [copiedText]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
    } catch {
      setCopiedText(null);
      const dialog = fallback.current;
      if (dialog && !dialog.open) {
        const area = dialog.querySelector("textarea");
        if (area) area.value = text;
        dialog.showModal();
        area?.select();
      }
    }
  }

  return (
    <>
      <button type="button" onClick={copy} aria-label={label} className={(primary ? "btn-primary" : "btn-secondary") + " copy-btn min-w-0 max-w-full"}>
        <Icon name={done ? "check" : "copy"} />
        <span className="grid min-w-0 break-words text-left" aria-hidden="true">
          <span className="col-start-1 row-start-1" style={{ visibility: done ? "hidden" : "visible" }}>{label}</span>
          <span className="col-start-1 row-start-1" style={{ visibility: done ? "visible" : "hidden" }}>Copied</span>
        </span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {done ? "Copied to clipboard" : ""}
      </span>
      <dialog ref={fallback} aria-labelledby={title} className="m-auto w-[min(32rem,90vw)] rounded-xl border border-line bg-panel p-4 text-left text-ink backdrop:bg-black/50">
        <h2 id={title} className="text-lg font-semibold">Copy manually</h2>
        <p className="my-2 text-sm text-muted">Clipboard access failed. Copy the selected text using your device’s Copy action or Ctrl+C / ⌘C.</p>
        <textarea aria-label="Text to copy" className="mb-3 block w-full rounded border border-line bg-bg p-2 font-mono text-sm" rows={5} readOnly />
        <button className="btn-secondary" type="button" onClick={() => fallback.current?.close()}>Close</button>
      </dialog>
    </>
  );
}
