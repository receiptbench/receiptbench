import { LEVELS } from "@/lib/levels";
import type { Level } from "@/lib/types";

const TONE: Record<Level, string> = {
  submitted: "text-muted border-muted/40",
  valid: "text-blue border-blue/40",
  verified: "text-green border-green/40",
  reference: "text-purple border-purple/40",
};

export function Badge({ level }: { level: Level }) {
  const l = LEVELS[level];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-sm font-semibold ${TONE[level]}`}>
      <span aria-hidden="true">{l.icon}</span>
      {l.label}
    </span>
  );
}

export function ExampleTag() {
  return (
    <span className="inline-flex items-center rounded border border-amber/50 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-amber">
      Example
    </span>
  );
}
