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

  return (
    <>
      <button type="button" onClick={copy} aria-label={label} className={(primary ? "btn-primary" : "btn-secondary") + " copy-btn min-w-0 max-w-full"}>
        <Icon name={state === "done" ? "check" : "copy"} />
        <span className="grid min-w-0 break-words text-left" aria-hidden="true">
          <span className="col-start-1 row-start-1" style={{ visibility: state === "done" ? "hidden" : "visible" }}>{label}</span>
          <span className="col-start-1 row-start-1" style={{ visibility: state === "done" ? "visible" : "hidden" }}>Copied</span>
        </span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "done" ? "Copied to clipboard" : state === "failed" ? "Copy failed. Select the text and copy it by hand." : ""}
      </span>
    </>
  );
}
