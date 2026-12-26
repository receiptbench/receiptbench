import { modelBaseFamily, modelFamilyTitle, resolveFidelity } from "./fidelity.ts";
import { buildHistories } from "./build-history.ts";
import { readEvidence } from "./evidence.ts";
import { HARDWARE, engineFullLabel, engineLabel, hardwareKey, hardwareLabel } from "./hardware.ts";
import { day } from "./format.ts";
import { LEVELS } from "./levels.ts";
import { repositoryDate, revisionRecord, validRunId } from "./rowcheck.ts";
import { overallScore } from "./ranking.ts";
import { CURRENT_INDEX, indexMax, indexMethod, indexPending, isIndexVersion, provisionalIndex, type IndexVersion } from "./receipt-index.ts";
import type { Mode, Run } from "./types";

export const workloads = {
  custom: ["ReceiptIndex", "tune", ["index", "balanced", "speed", "quality"]],
  timed: ["On time", "timer", ["timed"]],
  solo: ["One user", "user", ["c1", "adv", "ttft"]],
  shared: ["Shared server", "server", ["c4", "c8"]],
  tools: ["Tool use", "tool", ["points", "passes"]],
  long: ["Long prompts", "paper", ["replay", "cold", "prefill", "strict"]],
} as const;
export const labels = {
  timed: "Tasks completed on time",
  c1: "Draftable speed",
  adv: "Adversarial speed",
  ttft: "First streamed token",
  c4: "4 streams",
  c8: "8 streams",
  points: "Tool points",
  passes: "Full passes",
  replay: "Replay wait",
  cold: "First request",
  prefill: "Prefill speed",
  strict: "Exactly 32,768 tokens",
  index: "ReceiptIndex v" + CURRENT_INDEX,
  balanced: "Balanced",
  speed: "Speed",
  quality: "Quality",
};
type Metric = keyof typeof labels;
export type View = {
  m: Metric;
  indexVersion: IndexVersion;
  limit: number;
  set: "all" | "core" | "hard";
  mode: Mode;
  corpus: "draftable" | "adversarial" | "both";
  hw: string;
  model: string;
  engine: string;
  quant: string;
  fidelity: string;
  submitter: string;
  spec: string;
  q: string;
  cert: string;
  floor: number;
  base: "points" | "passes" | "grade";
  wait: number;
  ctx: number;
  clean: boolean;
  complete: boolean;
  group: boolean;
  history: boolean;
  full: boolean;
  table: boolean;
  curve: boolean;
  tradeoffs: boolean;
  sel: string;
  pins: string;
  sort: "rank" | "name" | "points" | "warnings" | "correct" | "cleanBoth" | "hard" | "met" | "solo" | "eight" | "first" | "replay";
  reverse: boolean;
  ids: string;
};
export const defaults: View = {
  indexVersion: CURRENT_INDEX,
  m: "index",
  limit: 10,
  set: "all",
  mode: "no_think",
  corpus: "both",
  hw: "all",
  model: "",
  engine: "",
  quant: "",
  fidelity: "",
  submitter: "",
  spec: "",
  q: "",
  cert: "valid",
  floor: 0,
  base: "points",
  wait: 0,
  ctx: 0,
  clean: false,
  complete: false,
  group: false,
  history: false,
  full: false,
  table: true,
  curve: false,
  tradeoffs: false,
  sel: "",
  pins: "",
  sort: "rank",
  reverse: false,
  ids: "",
};
export const profile = (s: View) =>
  (Object.keys(workloads) as (keyof typeof workloads)[]).find((k) =>
    (workloads[k][2] as readonly string[]).includes(s.m),
  )!;
export const mix = (s: View) => s.m === "c4" || s.m === "c8";
export const low = (s: View) => s.m === "ttft" || (profile(s) === "long" && s.m !== "prefill");
export const deadline = (s: View) => (s.limit ? s.limit + " s" : "Any time");
export const scoreHeading = (s: View) =>
  s.m === "index" ? "ReceiptIndex" : s.m !== "timed" ? label(s) : s.limit ? "By " + deadline(s) : "Full passes";
export const methodHref = (s: View) =>
  s.m === "index" ? indexMethod(s.indexVersion) : profile(s) === "custom" ? "/standard#ranking-v03"
    : s.m === "timed" ? "/standard#on-time" : "/standard#workloads";
export const modeName = (s: View) =>
  s.mode === "think" ? "Thinking on · 16,384 tokens" : "Thinking off · 4,096 tokens";
export const setName = { all: "All 109 tasks", core: "Core · 69", hard: "Hard Mode · 40" };
export const corpusName = { both: "Both prompt sets", draftable: "Draftable", adversarial: "Adversarial" };
export const rig = (r: Run) =>
  hardwareLabel(r.hardware.hardware_class, r.hardware.gpus).replace(/^(\d+)x /, "$1× ");
// Keep the tested derivative visible. Family keys, signed receipts and score pools stay unchanged.
export const isCyberFrost = (r: Run) =>
  /^Blackfrost-AI\/Cyber-Frost-35B(?:-|$)/i.test(r.model_repo) &&
  modelBaseFamily(r.model_repo)?.baseModel === "Qwen/Qwen4-35B-A3B";
export const name = (r: Run) =>
  isCyberFrost(r) ? "Qwen4 35B · Cyber-Frost" : modelFamilyTitle(r.model_repo).replace(/-(Flash|\d+B)$/i, " $1");

// Keep versions already in the name (Llama-3.1, DeepSeek-V4.1, Qwen3.5) in place.
function includesRelease(title: string, release: string) {
  const tokens = (s: string) => "-" + s.toLowerCase().replace(/([a-z])(?=\d)/g, "$1-").replace(/[_\s]+/g, "-") + "-";
  return tokens(title).includes(tokens(release));
}

// A release describes the declared checkpoint. Never infer it from a server
// alias, a contributor's free text, a short hash or the date of a run.
export function modelLabel(r: Run): { title: string; release: string; source?: string } {
  const title = name(r);
  const record = revisionRecord(r.model_repo, r.model_revision);
  // Keep the canonical model key intact. Move known YYMM suffixes out of the display name.
  const month = /^(?:Qwen\d|Mistral[-_]).*[-_](?:Instruct|Thinking)[-_](2\d(?:0[1-9]|1[0-2]))$/i.exec(title);
  if (r.model_lineage) {
    // Explicitly unknown/conflicting evidence must never fall through to a legacy guess.
    const release = r.model_lineage.release ?? "";
    if (month) return { title: title.slice(0, -5), release };
    if (!release) return { title, release };
    if (record?.release === release) return { title, ...record };
    if (/^\d{4}$/.test(release) && /[-_]\d{4}$/.test(title) && title.endsWith(release)) {
      return { title: title.slice(0, -5), release };
    }
    return { title, release: includesRelease(title, release) ? "" : release };
  }
  if (record) return { title, ...record };

  if (month) return { title: title.slice(0, -5), release: month[1] };

  // Legacy MMDD tags were removed by the family normalizer.
  const release = repositoryDate(r.model_repo);
  return { title, release: release && !includesRelease(title, release) ? release : "" };
}

// Display only. Keep name() stable for grouping, recipe matching and sorting.
export function runTitle(r: Run, shortTitle?: string) {
  const { title, release } = modelLabel(r);
  if (shortTitle && shortTitle !== name(r)) {
    const tag = r.model_lineage?.release ?? release;
    return tag && !includesRelease(shortTitle, tag) ? shortTitle + " " + tag : shortTitle;
  }
  return release ? title + " " + release : title;
}

// Browsing spans versions. Ranking, grouping and fidelity still use the exact tested model.
export function modelFamily(r: Run) {
  const title = name(r);
  if (/^DeepSeek(?=[\d ._-]|$)/i.test(title)) return "DeepSeek";
  if (/^Qwen(?=[\d ._-]|$)/i.test(title)) return "Qwen";
  if (/^(?:Chat)?GLM(?=[\d ._-]|$)/i.test(title)) return "GLM";
  return title;
}
export const modelKey = (r:Run) => name(r).toLowerCase();
export const matchesModel = (r: Run, model: string) =>
  !model || modelFamily(r).toLowerCase() === model.toLowerCase();

export function modelOptions(runs: Run[], selected = "") {
  const labels = new Map<string, string>();
  for (const family of [...runs.map(modelFamily), selected]) {
    const key = family.toLowerCase();
    if (key && !labels.has(key)) labels.set(key, family);
  }
  return [...labels.values()].sort();
}
export const ref = (r: Run) => "#" + (r.pr ?? (r.example ? r.run_id : r.run_id.slice(0, 8)));
// Keep duplicate recipes distinguishable across the board and Compare, even after filtering.
export function runVariants(runs: Run[]) {
  const counts = new Map<string, number>();
  const key = (r: Run) => name(r) + "/" + r.quant;
  for (const r of runs) {
    const recipe = key(r);
    for (const k of [recipe, recipe + "/" + r.metrics.c1_draftable_toks]) {
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return (r: Run) => {
    const recipe = key(r);
    if (counts.get(recipe) === 1) return r.quant;
    const speed = r.metrics.c1_draftable_toks;
    if (speed != null && counts.get(recipe + "/" + speed) === 1) return "1 user · " + speed + " tok/s";
    return "rev " + r.model_revision.slice(0, 8);
  };
}
export const engineId = (r: Run) =>
  r.software.engine === "other" && /^tensorfold\b/i.test(r.software.engine_version ?? "")
    ? "tensorfold"
    : r.software.engine;
export const engine = (r: Run) => engineLabel(r.software.engine, r.software.engine_version);
export const buildLabel = (r: Run) => engineFullLabel(r.software.engine, r.software.engine_version);

// Link only public Spark tiers and known model families. No free text or receipt IDs leave the site.
// Unknown tier/model pairs reset the partner's hardware filter. Prefer the tier.
const sparkModels = [
  { name: "DeepSeek-V4.1-Flash", tiers: [1, 2, 3, 4] },
  { name: "GLM-5.3-Flash", tiers: [1, 2] },
  { name: "Qwen4-35B-A3B", tiers: [1, 2] },
];
export function sparkModelBench(r: Run) {
  const tier = /^spark-([1-4])x$/.exec(r.hardware.hardware_class)?.[1];
  if (!tier) return null;
  const base = r.model_lineage ? r.model_lineage.base_model : modelBaseFamily(r.model_repo)?.baseModel ?? r.model_repo;
  const family = base && modelFamilyTitle(base).toLowerCase();
  const model = sparkModels.find(m => m.name.toLowerCase() === family && m.tiers.includes(Number(tier)))?.name;
  const params = new URLSearchParams({ view: "leaderboard", tier: "tp" + tier });
  if (model) params.set("model", model);
  return { href: "https://enntity.github.io/sparkmodelbench/?" + params, model };
}

export function label(s: View) {
  if (s.m === "timed") return s.limit ? "Tasks completed on time" : "Full passes at any duration";
  if (s.m === "index") return "ReceiptIndex v" + s.indexVersion + (indexPending(s.indexVersion) ? " · Provisional" : "");
  return profile(s) === "custom" ? "ReceiptIndex v0.3 · " + labels[s.m] : labels[s.m];
}

export function viewIndexVersion(p: Pick<URLSearchParams, "get">): IndexVersion {
  // v=2 describes the URL schema. Before indexVersion, saved Index views used v0.4.
  // Plain / and ?m=index are live entry points. Generated links always pin their formula.
  const version = p.get("indexVersion");
  if (isIndexVersion(version)) return version;
  return version == null && p.get("m") === "index" && p.get("v") === "2" ? "0.4" : CURRENT_INDEX;
}

export function parseView(p: URLSearchParams, runs: Run[]): View {
  const s = { ...defaults, indexVersion: viewIndexVersion(p) };
  const old = p.get("sort");
  const alias: Record<string, string> = {
    overall: p.get("tilt") || "balanced",
    c1_adv: "adv",
    replay_32k: "replay",
    prefill_32k: "prefill",
    quality: "points",
  };
  const metric = p.get("m") ?? (old && Object.hasOwn(alias, old) ? alias[old] : old) ?? p.get("tilt");
  if (metric && Object.hasOwn(labels, metric)) s.m = metric as Metric;
  for (const key of ["model", "engine", "fidelity", "quant", "submitter", "spec", "q", "sel", "pins", "ids"] as const)
    s[key] = (p.get(key) || "").slice(0, key === "ids" ? 4000 : key === "pins" ? 320 : 160);
  if (s.model) {
    s.model = s.model.trim();
    const match = s.model && runs.find((r) => matchesModel(r, s.model));
    if (match) s.model = modelFamily(match);
  }
  const legacy =
    [
      "family",
      "rig",
      "sort",
      "tilt",
      "view",
      "submitter",
      "hw",
      "cert",
      "engine",
      "quant",
      "minq",
      "fidelity",
      "q",
    ].some((k) => p.has(k)) && !p.has("v");
  for (const key of ["limit", "floor", "ctx", "wait"] as const) {
    const v = p.get(key) ?? (key === "floor" ? p.get("minq") : null);
    if (v && /^\d+(\.\d{1,2})?$/.test(v) && +v <= { limit: 86400, floor: 100, ctx: 1e8, wait: 1e9 }[key]) {
      s[key] = +v;
      // Older deadline examples omitted the workload. Current links always specify m.
      if (metric == null && key === "limit") s.m = "timed";
    }
  }
  const choice = <T extends string>(k: string, values: readonly T[]) =>
    values.find((v) => v === p.get(k)) ?? values[0];
  s.mode = choice("mode", ["no_think", "think"]);
  s.base = s.floor && p.has("minq") && !p.has("floor") && !p.has("base")
    ? "grade" : choice("base", ["points", "passes", "grade"]);
  s.corpus = choice("corpus", ["both", "draftable", "adversarial"]);
  s.set = choice("set", ["all", "core", "hard"]);
  s.cert = choice("cert", ["valid", "verified", "reference"]);
  for (const k of ["clean", "complete", "curve", "tradeoffs", "group", "full", "reverse"] as const)
    s[k] = p.get(k) === "1";
  if (metric == null && (s.curve || p.get("set") === s.set)) s.m = "timed";
  s.sort = choice("order", s.m === "index" ? ["rank", "name", "points", "warnings", "correct", "cleanBoth", "hard", "met", "solo", "eight", "first", "replay"] : ["rank", "name", "points", "warnings"]);
  const hardware = p.get("hw") || p.get("rig") || p.get("family");
  const preferSpark = !hardware && !legacy && runs.some((r) =>
    r.hardware.hardware_class === "spark-2x" && (s.m === "index" ? provisionalIndex(r, s.indexVersion) : r.evidence?.no_think),
  );
  s.hw = (hardware || (preferSpark ? "spark-2x" : "all")).slice(0, 240);
  if (s.hw === "rtx-pro") s.hw = "rtx-pro-blackwell";
  if (!p.has("group") && p.get("view") === "models") s.group = true;
  s.history = p.has("history") ? p.get("history") === "1" : needsHistory(runs, s);
  s.table = p.get("table") !== "0" && p.get("view") !== "chart";
  if (legacy && p.get("dir")) s.reverse = p.get("dir") === (low(s) ? "desc" : "asc");
  return s;
}

export function livePins(pins: string, available: readonly string[]) {
  return [...new Set(pins.split(","))].filter(id => id && available.includes(id)).slice(0, 3);
}

export function query(s: View) {
  const p = new URLSearchParams({ v: "2", indexVersion: s.indexVersion, hw: s.hw, m: s.m, mode: s.mode, limit: String(s.limit), set: s.set });
  for (const k of Object.keys(s) as (keyof View)[]) {
    if (s[k] !== defaults[k]) p.set(k === "sort" ? "order" : k, typeof s[k] === "boolean" ? String(Number(s[k])) : String(s[k]));
  }
  if (!s.history && (s.q || s.ids)) p.set("history", "0");
  return p.toString();
}
// Share only public display settings, never search terms, selections or pins.
export function publicReceiptPath(r: Run, s: View) {
  const params = new URLSearchParams({
    indexVersion:s.indexVersion, m:s.m, limit:String(s.limit), set:s.set, mode:s.mode,
  });
  if (mix(s) && s.corpus !== "both") params.set("corpus", s.corpus);
  if (s.history) params.set("history", "1");
  return "/run/" + encodeURIComponent(r.run_id) + "?" + params;
}

function comparisonPath(ids: string[], s: View) {
  const selected = [...new Set(ids)].filter((id) => validRunId(id, true)).slice(0, 3);
  const p = new URLSearchParams(query({ ...s, pins: selected.join(",") }));
  selected.forEach((id, i) => p.set(["a", "b", "c"][i], id));
  return "/compare?" + p;
}

export function compareHref(rs: Run[], s: View) {
  return comparisonPath(rs.map((r) => r.run_id), s);
}

export function receiptCompareHref(current: string, s: View) {
  const pins = s.pins.split(",");
  return comparisonPath(pins.includes(current) ? pins : [current, ...pins], s);
}

export function viewHref(path: string, href: string, params: URLSearchParams) {
  if (href !== "/compare" && href !== "/") return href;
  const current = path.startsWith("/run/") ? path.split("/")[2] : "";
  const compare = path === "/compare";
  if (!current && !compare && !(path === "/" && params.size) &&
      !["v", "indexVersion", "m", "sort", "tilt"].some((key) => params.has(key))) return href;
  if (compare && href === "/compare") return params.size ? "/compare?" + params : href;
  const s = parseView(params, []);
  if (href === "/compare") return receiptCompareHref(current, s);
  if (compare) {
    const ids = ["a", "b", "c"].map((key) => params.get(key) || "").filter((id) => validRunId(id, true));
    if (ids.length) s.pins = [...new Set(ids)].join(",");
  }
  if (validRunId(current, true)) s.sel = current;
  return params.size ? "/?" + query(s) : href;
}
export function outcomes(r: Run, s: View) {
  const t = r.evidence?.[s.mode];
  if (!t) return null;
  const items = t.points
    .map((score, i) => {
      const time = t.centiseconds[i];
      const status =
        score < 0
          ? "Ungraded"
          : score === 0
            ? "Failed"
            : score === 1
              ? "Partial"
              : s.limit && time > Math.round(s.limit * 100)
                ? "Passed later"
                : "Passed";
      return {
        id: "TC-" + String(i + 1).padStart(2, "0"),
        time,
        score,
        status,
        warning: t.warnings.includes(i + 1),
      };
    })
    .filter((_, i) => s.set === "all" || (s.set === "core" ? i < 69 : i >= 69));
  const n = (status: string) => items.filter((v) => v.status === status).length;
  const met = n("Passed"),
    late = n("Passed later"),
    graded = items.length - n("Ungraded");
  const earned = items.reduce((a, b) => a + Math.max(0, b.score), 0);
  return {
    items,
    met,
    late,
    graded,
    total: items.length,
    partial: n("Partial"),
    failed: n("Failed"),
    earned,
    points: (earned * 50) / graded,
    passes: ((met + late) * 100) / items.length,
    warnings: items.filter((x) => x.warning).length,
  };
}
export const totals = (r: Run, s: View) => outcomes(r, { ...s, set: "all", limit: 0 });
export const waitScope = (s: View) =>
  mix(s)
    ? corpusName[s.corpus] + " · " + labels[s.m]
    : (s.m === "adv" ? "Adversarial" : "Draftable") + " · 1 stream";
export function waits(r: Run, s: View) {
  const g = r.evidence?.grid;
  const n = s.m === "c8" ? 8 : s.m === "c4" ? 4 : 1;
  if (!g)
    return n === 1 && s.m !== "adv" && r.repeat_values?.ttft_ms_p50?.length === r.metrics.repeats
      ? (r.repeat_values?.ttft_ms_p50 ?? [])
      : [];
  if (n === 1) return g[s.m === "adv" ? "adversarial_1" : "draftable_1"].wait;
  const a = g[`adversarial_${n}`].wait,
    d = g[`draftable_${n}`].wait;
  return s.corpus === "both" ? d.concat(a) : s.corpus === "draftable" ? d : a;
}
export function value(r: Run, s: View, pool: Run[]): number | null {
  const m = r.metrics;
  switch (s.m) {
    case "timed":
      return outcomes(r, s)?.met ?? null;
    case "passes":
    case "points":
      return totals(r, s)?.[s.m] ?? null;
    case "index":
      return provisionalIndex(r, s.indexVersion)?.total ?? null;
    case "balanced":
    case "speed":
    case "quality":
      return overallScore(r, s.m, pool);
    case "c1":
      return m.c1_draftable_toks ?? null;
    case "adv":
      return m.c1_adversarial_toks ?? null;
    case "ttft":
      return m.ttft_ms_p50 ?? null;
    case "c4":
    case "c8": {
      if (s.corpus === "both") return (s.m === "c4" ? m.c4_agg_toks : m.c8_agg_toks) ?? null;
      const xs = r.evidence?.grid?.[`${s.corpus}_${s.m === "c4" ? 4 : 8}`].speed.slice().sort((a, b) => a - b);
      return xs ? (xs[Math.floor(xs.length / 2)] + xs[Math.floor((xs.length - 1) / 2)]) / 2 : null;
    }
    case "strict":
      if (r.evidence?.prompt_tokens !== 32768) return null;
    case "replay":
      return m.replay_32k_ttft_ms ?? null;
    case "cold":
      return m.cold_32k_ttft_ms ?? null;
    case "prefill":
      return m.prefill_32k_toks ?? null;
  }
}
export function display(n: number | null, s: View) {
  if (n == null) return "Unavailable";
  if (s.m === "timed") return n + " / " + { all: 109, core: 69, hard: 40 }[s.set];
  if (s.m === "index") return n.toFixed(2) + " / " + indexMax(s.indexVersion);
  return (
    Number(n.toFixed(2)) +
    (low(s) ? " ms" : profile(s) === "tools" ? "%" : profile(s) === "custom" ? " / 100" : " tok/s")
  );
}
export function reasons(r: Run, s: View) {
  const out: string[] = [];
  const match = (k: string, v: string) => !k || k.split(",").includes(v);
  const h = r.hardware.hardware_class;
  if (!matchesModel(r, s.model)) out.push("Model filter requires " + s.model);
  if (s.hw !== "all" && !match(s.hw, h) && !match(s.hw, HARDWARE[h].family)) out.push(rig(r));
  for (const [k, v] of [
    [s.engine, engineId(r)],
    [s.quant, r.quant],
    [s.fidelity, resolveFidelity(r).tier],
    [s.submitter, r.submitter],
    [s.spec, r.software.spec_decoding || "none"],
  ])
    if (!match(k, v)) out.push(v);
  if (LEVELS[r.cert_level].tier < LEVELS[s.cert as keyof typeof LEVELS].tier)
    out.push("Requires " + s.cert + " evidence");
  if (s.ctx && (r.context_window ?? 0) < s.ctx) out.push("Declared context below minimum or unknown");
  const t = totals(r, s);
  const score = s.base === "grade" ? r.metrics.quality_score : t?.[s.base];
  if (s.floor && (score == null || score < s.floor))
    out.push(
      score == null
        ? s.base === "grade" ? "No reported grade" : "No exact score"
        : ({ grade: "Reported grade ", passes: "Full passes ", points: "Tool points " }[s.base]) +
            score.toFixed(3) +
            "% below " +
            s.floor +
            "%",
    );
  if (s.complete && t?.graded !== 109) out.push("Missing grades");
  if (s.clean && t?.warnings !== 0) out.push(t ? t.warnings + " warnings" : "Warnings unknown");
  if (s.wait && (mix(s) || profile(s) === "solo")) {
    const w = waits(r, s);
    if (!w.length || Math.max(...w) > s.wait)
      out.push(w.length ? waitScope(s) + " · up to " + Math.max(...w) + " ms" : "No repeat waits");
  }
  if (!match(s.ids, r.run_id)) out.push("Outside shared selection");
  if (!matchesSearch(r, s.q)) out.push("Search mismatch");
  return out;
}

export function matchesSearch(r: Run, search: string) {
  if (!search.trim()) return true;
  const h = r.hardware.hardware_class;
  const release = r.model_lineage?.release?.toLowerCase();
  const hay = [
    r.model_repo,
    r.model_lineage?.base_model,
    release,
    isCyberFrost(r) ? "Qwen 4 35B Cyberfrost " + modelBaseFamily(r.model_repo)?.label : "",
    name(r),
    ref(r),
    r.run_id,
    r.quant,
    r.model_revision,
    "@" + r.submitter,
    day(r.submitted_at),
    r.metrics.c1_draftable_toks,
    engine(r),
    r.software.engine_version,
    rig(r),
    h,
    h.replace("-", " "),
    h === "spark-2x" ? "dual two sparks 2 sparks 2x" : h === "spark-1x" ? "single 1x" : "",
  ].join(" ").toLowerCase();
  return search.trim().toLowerCase().split(/\s+/)
    .every((q) => {
      if (/^#\d+$/.test(q)) return ref(r) === q;
      if (q === "1017" && release === "pre-1017") return false;
      if (q === "pre-1017" || q === "pre1017") return modelLabel(r).release === "pre-1017" || hay.includes(q);
      return hay.includes(q);
    });
}

// An explicit older receipt or search for an earlier version must still work
// in saved links. Broad searches start with current builds.
export function needsHistory(runs: Run[], s: Pick<View, "q" | "ids" | "sel">) {
  const ids = new Set([s.sel, ...s.ids.split(",")]);
  if (runs.some(r => r.latest_run_id && ids.has(r.run_id))) return true;
  const matches = s.q.trim() ? runs.filter(r => matchesSearch(r, s.q)) : [];
  return matches.length > 0 && matches.every(r => !!r.latest_run_id);
}

// Each task belongs to exactly one bucket. The two modes have separate clocks.
// This is a diagnostic over the full suite, independent of ranking and the mode picker.
export function cleanPasses(r: Run, limit: number) {
  if (r.single_mode_model || r.disclosure?.single_mode_model) return null;
  const evidence = readEvidence(r, r.evidence);
  const off = evidence?.no_think, on = evidence?.think;
  if (!off || !on) return null;
  const warned = new Set([...off.warnings, ...on.warnings]);
  const cutoff = limit ? Math.round(limit * 100) : Infinity;
  const counts = { passed: 0, incomplete: 0, warned: 0, late: 0, ungraded: 0 };
  for (let i = 0; i < off.points.length; i++) {
    const score = Math.min(off.points[i], on.points[i]);
    if (score < 0) counts.ungraded++;
    else if (score < 2) counts.incomplete++;
    else if (warned.has(i + 1)) counts.warned++;
    else if (Math.max(off.centiseconds[i], on.centiseconds[i]) > cutoff) counts.late++;
    else counts.passed++;
  }
  return counts;
}

export function measures(r: Run, s: View) {
  const t = outcomes(r, { ...s, set: "all" });
  return {
    correct: t ? t.met + t.late : null,
    cleanBoth: cleanPasses(r, s.limit)?.passed ?? null,
    hard: t ? t.items.slice(69).filter(x => x.score === 2).length : null,
    met: t?.met ?? null,
    solo: r.metrics.c1_draftable_toks ?? null,
    eight: r.metrics.c8_agg_toks ?? null,
    first: r.metrics.ttft_ms_p50 ?? null,
    replay: r.metrics.replay_32k_ttft_ms == null ? null : r.metrics.replay_32k_ttft_ms / 1000,
    warnings: t?.warnings ?? null,
  };
}

export function board(runs: Run[], s: View) {
  // Select one representative before any filters. A stricter filter must
  // never put an older, faster revision back in the ranking pool.
  const histories = buildHistories(runs);
  const excluded: { r: Run; why: string[] }[] = [];
  const pool: Run[] = [];
  let latestCount = 0, matchCount = 0;
  for (const r of runs) {
    const why = reasons(r, s);
    const visible = s.history || !r.latest_run_id;
    if (why.length) {
      if (visible) excluded.push({ r, why });
    } else {
      if (!r.latest_run_id) latestCount++;
      matchCount++;
      if (visible) pool.push(r);
    }
  }
  const scores = new Map(pool.map((r) => [r, value(r, s, runs)]));
  const score = (r: Run) => scores.get(r) ?? null;
  const measured = pool
    .filter((r) => score(r) != null)
    .sort(
      (a, b) =>
        (low(s) ? 1 : -1) * (score(a)! - score(b)!) ||
        (a.pr ?? 0) - (b.pr ?? 0) ||
        a.run_id.localeCompare(b.run_id),
    );
  const missing = pool.filter((r) => score(r) == null);
  // A filtered Index view should never promote the only visible run to first.
  const classes = new Set(pool.map(hardwareKey));
  const peers = s.m === "index"
    ? runs.filter(r => !r.latest_run_id && classes.size === 1 && classes.has(hardwareKey(r)))
    : pool;
  const rankScores = peers === pool ? scores : new Map(peers.map(r => [r, scores.has(r) ? score(r) : provisionalIndex(r, s.indexVersion)?.total ?? null]));
  const ranked = peers === pool ? measured.filter(r => !r.latest_run_id) : peers.filter(r => rankScores.get(r) != null)
    .sort((a,b) => rankScores.get(b)! - rankScores.get(a)!);
  let place = 0;
  const positions = new Map(
    ranked.map((r, i) => {
      if (i === 0 || rankScores.get(ranked[i - 1]) !== rankScores.get(r)) place = i + 1;
      return [r, place];
    }),
  );
  const rank = (r: Run) => (ranked.length < 2 || !scores.has(r) || profile(s) === "long" ? null : (positions.get(r) ?? null));
  const all = measured.concat(missing);
  const ordered = all.slice();
  const selected = all.find((r) => r.run_id === s.sel);
  const pick = selected ?? all[0];
  const pins = livePins(s.pins, runs.map(r => r.run_id))
    .map(id => runs.find(r => r.run_id === id)!);
  const sortVal = (r: Run) => {
    switch (s.sort) {
      case "rank": return score(r);
      case "name": return s.m === "index" ? buildLabel(r) + " " + (s.group ? r.quant : name(r)) : name(r);
      case "points": case "warnings": return totals(r, s)?.[s.sort] ?? null;
      default: return measures(r, s)[s.sort];
    }
  };
  if (s.reverse || s.sort !== "rank") {
    // Validate and count task evidence once per run, outside the comparator.
    const keys = new Map(ordered.map(r => [r, sortVal(r)]));
    ordered.sort((a, b) => {
      // An unscored Index row can still have the fastest measured chat.
      // Workload charts continue to put runs missing their workload last.
      if (s.m !== "index" && (score(a) == null) !== (score(b) == null)) return score(a) == null ? 1 : -1;
      const x = keys.get(a),
        y = keys.get(b);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return (
        (s.reverse ? -1 : 1) *
        (typeof x === "string"
          ? x.localeCompare(String(y))
          : (["warnings", "first", "replay"].includes(s.sort) || (s.sort === "rank" && low(s)) ? 1 : -1) * (x - Number(y)))
      );
    });
  }
  // Keep every matching recipe, including ties and unmeasured runs. The first
  // appearance in the chosen sort determines the order of model sections.
  const byModel = new Map<string, Run[]>();
  if (s.group) {
    for (const r of ordered) {
      const key = modelKey(r);
      const group = byModel.get(key);
      if (group) group.push(r);
      else byModel.set(key, [r]);
    }
  }
  const sections = s.group
    ? Array.from(byModel, ([key, items]) => ({ key, title: name(items[0]), items }))
    : [{ key: "all", title: "", items: ordered }];
  const rows = s.group ? sections.flatMap((section) => section.items) : ordered;
  const chartRows = rows.filter((r) => score(r) != null);
  return {
    pool, excluded, measured, sections, rank, rankCount: ranked.length, score, all, rows, chartRows, pick, pins,
    histories, latestCount, matchCount,
    hasSelection: !!selected,
    rigScore: (r: Run) => rankScores.get(r) ?? null,
    variant: runVariants(runs),
  };
}
export type Result = ReturnType<typeof board>;

/** Distribution of the paired point difference over the empirical mix of shared cases.
 * Each draw has only five possible scores, so convolving avoids Monte Carlo noise. */
export function paired(a: Run, b: Run, s: View) {
  const x = outcomes(a, s),
    y = outcomes(b, s),
    left = totals(a, s),
    right = totals(b, s);
  if (!x || !y || !left || !right) return null;
  const both = x.items.filter((item, i) => item.status === "Passed" && y.items[i].status === "Passed").length;
  const diffs = left.items.flatMap((item, i) => {
    const other = right.items[i].score;
    return item.score < 0 || other < 0 ? [] : [other - item.score];
  });
  const n = diffs.length;
  if (!n) return null;
  const pmf = [-2, -1, 0, 1, 2].map((v) => diffs.filter((d) => v === d).length / n);
  let distribution = [1];
  for (let draw = 0; draw < n; draw++) {
    const next = Array(distribution.length + 4).fill(0);
    distribution.forEach((p, i) =>
      pmf.forEach((weight, j) => {
        next[i + j] += weight * p;
      }),
    );
    distribution = next;
  }
  function quantile(q: number) {
    let sum = 0;
    return ((distribution.findIndex((p) => (sum += p) >= q) - 2 * n) * 50) / n;
  }
  return {
    both,
    onlyA: x.met - both,
    onlyB: y.met - both,
    n,
    higher: diffs.filter((v) => v > 0).length,
    same: diffs.filter((v) => v === 0).length,
    lower: diffs.filter((v) => v < 0).length,
    delta: (diffs.reduce((sum, v) => sum + v, 0) * 50) / n,
    lo: quantile(0.025),
    hi: quantile(0.975),
  };
}
