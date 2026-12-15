import { hardwareKey } from "./hardware.ts";
import { isRanked } from "./levels.ts";
import { indexMax, provisionalIndex } from "./receipt-index.ts";
import type { Run } from "./types";

// Rescaling is strictly monotone, so reuse the original positions even for exact ties.
function positions<T>(rows: T[], score: (row: T) => number) {
  const ranks = new Map<T, number>();
  const ordered = [...rows].sort((a, b) => score(b) - score(a));
  let place = 0;
  ordered.forEach((row, i) => {
    if (!i || score(row) !== score(ordered[i - 1])) place = i + 1;
    ranks.set(row, place);
  });
  return ranks;
}

export function scoringPreview(runs: Run[], byHardware = false) {
  const scale = 100 / indexMax("0.6");
  const listed = runs.filter(run => !run.hidden && !run.example && isRanked(run.cert_level));
  const scored = listed.flatMap(run => {
    const prior = provisionalIndex(run, "0.6");
    const proposed = provisionalIndex(run, "0.7");
    if (!prior || !proposed) return [];
    const normalized = prior.total * scale;
    return [{
      run, prior, proposed, normalized,
      correct: proposed.corePasses + proposed.hardPasses,
      delta: proposed.total - normalized,
    }];
  });
  const groups = new Map<string, typeof scored>();
  for (const row of scored) {
    const key = byHardware ? hardwareKey(row.run) : "all";
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const sections = Array.from(groups, ([key, group]) => {
    const before = positions(group, r => r.prior.total);
    const after = positions(group, r => r.proposed.total);
    const rows = group.map(row => ({
      ...row,
      previous: group.length > 1 ? before.get(row)! : null,
      rank: group.length > 1 ? after.get(row)! : null,
    })).sort((a, b) => b.proposed.total - a.proposed.total ||
      (a.run.pr ?? 0) - (b.run.pr ?? 0) || a.run.run_id.localeCompare(b.run.run_id));
    return { key, rows };
  }).sort((a, b) => b.rows.length - a.rows.length);
  const changes = sections.reduce((n, section) => n + section.rows.filter(row => row.rank !== row.previous).length, 0);
  return { sections, changes, count: scored.length, omitted: listed.length - scored.length };
}
