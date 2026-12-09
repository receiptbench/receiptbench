"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icon";

export function CopyButton({ text, label = "Copy command", primary = false, disabled = false, disabledHint }: { text: string; label?: string; primary?: boolean; disabled?: boolean; disabledHint?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    if (disabled) return;
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={copy} aria-disabled={disabled || undefined} className={(primary ? "btn-primary" : "btn-secondary") + (disabled ? " cursor-not-allowed opacity-50" : "")}>
        <Icon name={state === "done" ? "check" : "copy"} />
        {state === "done" ? "Copied" : label}
      </button>
      {disabled && disabledHint ? <span className="text-sm text-muted">{disabledHint}</span> : null}
      <span role="status" aria-live="polite" className="sr-only">
        {state === "done" ? "Copied to clipboard" : state === "failed" ? "Copy failed. Select the text and copy it by hand." : ""}
      </span>
    </div>
  );
}
