import { Icon } from "./Icon";
import type { Tone } from "@/lib/stats";

export function Delta({ d, label }: { d: { text: string; tone: Tone; icon: "minus" | "trending-up" | "trending-down" } | null; label?: string }) {
  if (!d) return <span className="text-xs text-muted">{label ?? "no comparison yet"}</span>;
  const word = d.tone === "good" ? "better" : d.tone === "bad" ? "worse" : "about the same";
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-muted">
      <span className={"delta delta-" + d.tone}>
        <Icon name={d.icon} size={12} />
        {d.text}
        <span className="sr-only"> ({word})</span>
      </span>
      {label ? <span>{label}</span> : null}
    </span>
  );
}
