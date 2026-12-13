import type { outcomes } from "./board";

export type Direction = "higher" | "lower";
export type Reading = string | number | null;

// Use the original values for comparisons. A placeholder or an absent reading cannot win.
export function compareReadings(values: Reading[], direction?: Direction) {
  const known = values.filter((x) => x !== null);
  const incomplete = known.length !== values.length;
  const different = new Set(known).size > 1;
  const same = !incomplete && known.length > 1 && !different;
  const leaders: number[] = [];
  if (direction && known.length >= 2 && known.every((x) => typeof x === "number")) {
    const best = direction === "higher" ? Math.max(...known) : Math.min(...known);
    values.forEach((x, i) => {
      if (x === best) leaders.push(i);
    });
  }
  return { incomplete, different, same, leaders };
}

// Per-task indexes refer to the same scheduled set across every selected run.
export function sharedPasses(sets: ReturnType<typeof outcomes>[]) {
  const first = sets[0];
  if (!first || sets.length < 2 || sets.some((t) => !t || t.total !== first.total)) return null;
  let common = 0;
  const exclusive = sets.map(() => 0);
  for (let i = 0; i < first.total; i++) {
    if (sets.some((t) => t?.items[i]?.id !== first.items[i].id)) return null;
    const passed = sets.map((t) => t!.items[i].status === "Passed");
    if (passed.every(Boolean)) common++;
    else if (passed.filter(Boolean).length === 1) exclusive[passed.indexOf(true)]++;
  }
  return { common, exclusive };
}
