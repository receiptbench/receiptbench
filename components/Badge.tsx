import { Icon, type IconName } from "@/components/Icon";
import { FIDELITY_META } from "@/lib/fidelity";
import { LEVELS } from "@/lib/levels";
import type { FidelityTier, Level } from "@/lib/types";

const ICON: Record<Level, { name: IconName; filled?: boolean }> = {
  submitted: { name: "upload" },
  valid: { name: "check" },
  verified: { name: "check-check" },
  reference: { name: "star", filled: true },
};

export function Badge({ level }: { level: Level }) {
  const i = ICON[level];
  return (
    <span className={"badge badge-" + level} title={LEVELS[level].meaning}>
      <Icon name={i.name} size={14} filled={i.filled} />
      {LEVELS[level].label}
    </span>
  );
}

export function FidelityBadge({
  tier,
  inferred = false,
  deltaNll,
}: {
  tier: FidelityTier;
  inferred?: boolean;
  deltaNll?: { isRef: boolean; delta: number; nll: number } | null;
}) {
  const meta = FIDELITY_META[tier];
  const nllNote = deltaNll
    ? deltaNll.isRef
      ? ` · NLL ${deltaNll.nll.toFixed(4)} (family ref)`
      : ` · ΔNLL ${deltaNll.delta >= 0 ? "+" : ""}${deltaNll.delta.toFixed(4)} nats`
    : "";
  const title = `${meta.label}: ${meta.meaning}${inferred ? " (inferred from quant on legacy v0.1 receipt)" : ""}${nllNote}`;
  return (
    <span className={"fidelity-tag fidelity-" + tier} title={title}>
      <span aria-hidden="true">{meta.glyph}</span>
      <span>{meta.label}</span>
    </span>
  );
}

export function ExampleTag() {
  return <span className="example-tag">Example</span>;
}
