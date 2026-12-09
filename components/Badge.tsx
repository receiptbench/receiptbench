import { Icon, type IconName } from "@/components/Icon";
import { LEVELS } from "@/lib/levels";
import type { Level } from "@/lib/types";

const ICON: Record<Level, { name: IconName; filled?: boolean }> = {
  submitted: { name: "circle" },
  valid: { name: "check" },
  verified: { name: "check-check" },
  reference: { name: "star", filled: true },
};

export function Badge({ level }: { level: Level }) {
  const i = ICON[level];
  return (
    <span className={"badge badge-" + level}>
      <Icon name={i.name} size={14} filled={i.filled} />
      {LEVELS[level].label}
    </span>
  );
}

export function ExampleTag() {
  return <span className="example-tag">Example</span>;
}
