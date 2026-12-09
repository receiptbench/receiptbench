"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/**
 * Copy with a fixed width: the label swaps to "Copied" and the icon to a check inside the same box,
 * and the result is announced through a polite status region.
 */
export function CopyButton({ text, label = "Copy command", primary = false }: { text: string; label?: string; primary?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
  }

  const width = Math.max(label.length, 6) + 5 + "ch";
  return (
    <>
      <button type="button" onClick={copy} className={(primary ? "btn-primary" : "btn-secondary") + " copy-btn"} style={{ minWidth: width }}>
        <Icon name={state === "done" ? "check" : "copy"} />
        <span className="grid">
          <span className="col-start-1 row-start-1" style={{ visibility: state === "done" ? "hidden" : "visible" }}>{label}</span>
          <span className="col-start-1 row-start-1" aria-hidden="true" style={{ visibility: state === "done" ? "visible" : "hidden" }}>Copied</span>
        </span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "done" ? "Copied to clipboard" : state === "failed" ? "Copy failed. Select the text and copy it by hand." : ""}
      </span>
    </>
  );
}
