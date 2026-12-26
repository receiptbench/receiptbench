import { measures, modelKey, type View } from "./board.ts";
import { provisionalIndex } from "./receipt-index.ts";
import type { Run } from "./types";

export const highlightKeys = ["rank", "hard", "correct", "solo", "met", "first", "eight"] as const;
type Key = (typeof highlightKeys)[number];
const titles = {
  rank: "Best overall",
  hard: "Most hard passes",
  correct: "Most correct",
  solo: "Fastest chat",
  met: "Most on time",
  first: "Shortest wait",
  eight: "Highest throughput",
};
export type Tag = { tone: "best" | "near" | "info"; key?: Key; label: string };

// Keep the client receipt small. A list of full-pass times supports any
// time limit without sending the rest of every other signed receipt.
function readings(r: Run) {
  function times(mode: View["mode"]) {
    const evidence = r.evidence?.[mode];
    return evidence?.centiseconds.filter((_, i) => evidence.points[i] === 2);
  }
  return {
    id: r.run_id,
    earlier: !!r.latest_run_id,
    model: modelKey(r),
    solo: r.metrics.c1_draftable_toks ?? null,
    first: r.metrics.ttft_ms_p50 ?? null,
    eight: r.metrics.c8_agg_toks ?? null,
    no_think: times("no_think"),
    think: times("think"),
    hard: (["no_think", "think"] as const).map(
      (mode) => r.evidence?.[mode]?.points.slice(69).filter((p) => p === 2).length ?? null,
    ),
  };
}
export function peer(r: Run) {
  return {
    ...readings(r),
    totals: {
      "0.8": provisionalIndex(r, "0.8")?.total ?? null,
      "0.7": provisionalIndex(r, "0.7")?.total ?? null,
      "0.6": provisionalIndex(r, "0.6")?.total ?? null,
      "0.5": provisionalIndex(r, "0.5")?.total ?? null,
      "0.4": provisionalIndex(r, "0.4")?.total ?? null,
    },
  };
}
export type Peer = ReturnType<typeof peer>;
export function highlights(peers: Peer[], s: View) {
  return summarize(peers.map(p => ({ ...p, rank: p.totals[s.indexVersion] })), s);
}

// Only receipt pages need all historical formulas. The board already ranked this rig.
export function boardHighlights(runs: Run[], s: View, rigScore: (r: Run) => number | null) {
  return summarize(runs.map(r => ({ ...readings(r), rank: rigScore(r) })), s);
}

function summarize(peers: (ReturnType<typeof readings> & { rank: number | null })[], s: View) {
  const current = peers.filter(p => !p.earlier);
  const values = current.map((p) => {
    const passes = p[s.mode];
    return {
      ...p,
      hard: p.hard[s.mode === "think" ? 1 : 0],
      correct: passes?.length ?? null,
      met: passes?.filter((t) => !s.limit || t <= Math.round(s.limit * 100)).length ?? null,
    };
  });
  const leaders = new Map<Key, { value: number; tied: boolean }>();
  for (const k of highlightKeys) {
    const nums = values.flatMap((p) => (p[k] == null ? [] : [p[k]]));
    if (nums.length < 2 || (k === "met" && !s.limit)) continue;
    const best = k === "first" ? Math.min(...nums) : Math.max(...nums);
    leaders.set(k, { value: best, tied: nums.filter((n) => n === best).length > 1 });
  }
  // One descending pass gives competition ranks (1, 1, 3) for both the rig
  // and each model. A row lookup no longer re-scans or re-normalizes peers.
  const ids = new Set(current.map(p => p.id));
  const ranked = values.filter(p => p.rank != null).sort((a, b) => b.rank! - a.rank!);
  const places = new Map<number, number>();
  const ties = new Set<number>();
  const models = new Map<string, { count: number; positions: Map<number, number> }>();
  ranked.forEach((p, i) => {
    const score = p.rank!;
    if (places.has(score)) ties.add(score);
    else places.set(score, i + 1);
    let group = models.get(p.model);
    if (!group) {
      group = { count: 0, positions: new Map() };
      models.set(p.model, group);
    }
    group.count++;
    if (!group.positions.has(score)) group.positions.set(score, group.count);
  });
  return (r: Run) => {
    const index = provisionalIndex(r, s.indexVersion);
    const metrics = { rank: index?.total ?? null, ...measures(r, s) };
    const tags: Tag[] = [];
    const marks: Partial<Record<Key, number>> = {};
    const inGroup = ids.has(r.run_id);
    for (const k of highlightKeys) {
      const best = leaders.get(k),
        n = metrics[k];
      if (!inGroup || !best || n == null) continue;
      if (n === best.value) {
        marks[k] = 0;
        tags.push({ key: k, tone: "best", label: titles[k] + (best.tied ? " · tie" : "") });
      } else if (["correct", "hard", "met"].includes(k) && best.value - n <= 2) {
        marks[k] = best.value - n;
      }
    }
    for (const k of ["correct", "hard", "met"] as const) {
      const gap = marks[k];
      if (gap)
        tags.push({
          key: k,
          tone: "near",
          label: gap + " fewer " + {
            correct: "correct",
            hard: gap === 1 ? "hard pass" : "hard passes",
            met: "on time",
          }[k],
        });
    }
    if (index && index.spreadPct <= 3) tags.push({ tone: "info", label: "≤3% spread" });
    if (metrics.replay != null) tags.push({ tone: "info", label: "Replay measured" });
    const group = models.get(modelKey(r));
    const place = inGroup && index && ranked.length > 1 ? places.get(index.total) ?? null : null;
    const position =
      inGroup && index && group && group.count > 1 ? group.positions.get(index.total) ?? null : null;
    return {
      metrics,
      marks,
      tags: tags.slice(0, 2),
      summaryTags: tags.filter(t => t.tone === "best" &&
        (t.key === "rank" || t.key === "correct" || t.key === "solo")),
      index,
      position,
      place, rigCount: ranked.length, tied: place != null && index != null && ties.has(index.total),
      count: group?.count ?? 0,
      maxSolo: leaders.get("solo")?.value,
      maxEight: leaders.get("eight")?.value,
    };
  };
}
export type Summary = ReturnType<ReturnType<typeof highlights>>;
