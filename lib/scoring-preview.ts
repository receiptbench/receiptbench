import { resolveDivision } from "./divisions.ts";
import { hardwareKey } from "./hardware.ts";
import { isRanked } from "./levels.ts";
import { canActivateFullV08, indexMax, isBundle2Run, provisionalIndex, scoreV8 } from "./receipt-index.ts";
import type { Run } from "./types";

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

/** Compare v0.7 against the default v0.8 score (shared measured fields, zero imputation). */
export function scoringPreview(runs: Run[], byHardware = false, openRfcObjections = 0) {
  const listed = runs.filter(run => !run.hidden && !run.example && isRanked(run.cert_level));
  const scored = listed.flatMap(run => {
    const prior = provisionalIndex(run, "0.7");
    const proposed = provisionalIndex(run, "0.8");
    if (!prior || !proposed) return [];
    const ext = scoreV8(run, { includeLongContext: true, requireReplayParity: false });
    const extended32k = ext && ext.detail.cold32k !== null && ext.detail.warmReplay !== null ? ext : null;
    const division = resolveDivision(run);
    const delta = proposed.total - prior.total;
    const offPasses = proposed.off.passes;
    const onPasses = proposed.on ? proposed.on.passes : null;
    const offWarnings = proposed.off.warnings;
    const onWarnings = proposed.on ? proposed.on.warnings : null;
    const ungradedTotal = proposed.off.ungraded + (proposed.on ? proposed.on.ungraded : 0);
    return [{
      run,
      prior,
      proposed,
      extended32k,
      division,
      delta,
      offPasses,
      onPasses,
      offWarnings,
      onWarnings,
      ungradedTotal,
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
  const extendedRaw = scored
    .filter((row): row is typeof row & { extended32k: NonNullable<typeof row.extended32k> } =>
      row.extended32k !== null && row.extended32k.mode === "dual",
    );
  const extBefore = positions(extendedRaw, r => r.proposed.total);
  const extAfter = positions(extendedRaw, r => r.extended32k.total);
  const extended = extendedRaw.map(row => ({
    run: row.run,
    division: row.division,
    base: row.proposed,
    score: row.extended32k,
    previous: extendedRaw.length > 1 ? extBefore.get(row)! : null,
    rank: extendedRaw.length > 1 ? extAfter.get(row)! : null,
    coldToks: row.run.metrics.prefill_32k_toks ?? null,
    replayMs: row.run.metrics.replay_32k_ttft_ms ?? null,
  })).sort((a, b) => b.score.total - a.score.total ||
    (a.run.pr ?? 0) - (b.run.pr ?? 0) || a.run.run_id.localeCompare(b.run.run_id));
  const bundle2Raw = scored.flatMap(row => {
    if (!isBundle2Run(row.run)) return [];
    const full = scoreV8(row.run, { includeBundle2: true });
    if (!full || full.measuredMax <= row.proposed.measuredMax) return [];
    return [{ run: row.run, division: row.division, base: row.proposed, score: full }];
  });
  const b2Before = positions(bundle2Raw, r => r.base.total);
  const b2After = positions(bundle2Raw, r => r.score.total);
  const bundle2 = bundle2Raw.map(row => ({
    ...row,
    previous: bundle2Raw.length > 1 ? b2Before.get(row)! : null,
    rank: bundle2Raw.length > 1 ? b2After.get(row)! : null,
  })).sort((a, b) => b.score.total - a.score.total ||
    (a.run.pr ?? 0) - (b.run.pr ?? 0) || a.run.run_id.localeCompare(b.run.run_id));
  const cutover = canActivateFullV08(runs, openRfcObjections);
  return {
    sections,
    extended,
    bundle2,
    cutover,
    changes,
    count: scored.length,
    omitted: listed.length - scored.length,
  };
}

/** Preserved v0.6 -> v0.7 comparison calculation from December 15, 2026. */
export function scoringPreviewV07(runs: Run[], byHardware = false) {
  const scale = 100 / indexMax("0.6");
  const listed = runs.filter(run => !run.hidden && !run.example && isRanked(run.cert_level));
  const scored = listed.flatMap(run => {
    const prior = provisionalIndex(run, "0.6");
    const proposed = provisionalIndex(run, "0.7");
    if (!prior || !proposed) return [];
    const normalized = prior.total * scale;
    const correct = proposed.corePasses + proposed.hardPasses;
    const delta = (10 * correct / 109 - proposed.timing) / 9;
    return [{
      run, prior, proposed, normalized, correct, delta,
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
