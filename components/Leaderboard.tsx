"use client";

import { rankWithTies } from "@/lib/stats";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FAMILIES, HARDWARE, engineLabel, hardwareLabel } from "@/lib/hardware";
import { FIDELITY_META, FIDELITY_ORDER, computeDeltaNll, dedupBestPerModel, modelBaseFamily, modelFamilyKey, modelFamilyTitle, resolveFidelity } from "@/lib/fidelity";
import { LEVELS, isRanked } from "@/lib/levels";
import { modelName, num, recipeLabel } from "@/lib/format";
import {
  MIN_QUALITY_OPTIONS,
  RANK_TILTS,
  frontierIds,
  overallScore,
  parseMinQuality,
  parseTilt,
  rankOverallWithTies,
  type RankTilt,
} from "@/lib/ranking";
import type { HardwareClass, Level, Run } from "@/lib/types";
import { Badge, FidelityBadge } from "./Badge";
import { FrontierChart } from "./FrontierChart";
import { Icon } from "./Icon";
import { IndexScoreCell } from "./IndexBreakdown";
import { ModelLabel } from "./ModelLabel";
import { RelativeTime } from "./Podium";
import { ReceiptDrawer } from "./ReceiptDrawer";
import { Tip } from "./Tip";

type Key = "q" | "hw" | "engine" | "quant" | "fidelity" | "submitter" | "cert" | "minq" | "sort" | "tilt" | "dir" | "view" | "all";
type State = {
  q: string;
  hw: string[];
  engine: string[];
  quant: string[];
  fidelity: string[];
  submitter: string[];
  cert: string;
  minq: number;
  sort: SortKey;
  tilt: RankTilt;
  dir: "asc" | "desc";
  view: "models" | "table" | "chart";
  all: boolean;
};
type SetFn = (patch: Partial<Record<Key, string>>) => void;
type SortKey = "overall" | "c1" | "c1_adv" | "c4" | "c8" | "ttft" | "prefill_32k" | "replay_32k" | "quality";
type HwNode = { value: string; children?: string[] };
type MetricField =
  | "c4_agg_toks"
  | "c1_draftable_toks"
  | "quality_score"
  | "c1_adversarial_toks"
  | "c8_agg_toks"
  | "ttft_ms_p50"
  | "prefill_32k_toks"
  | "replay_32k_ttft_ms";
type SortDef = {
  key: SortKey;
  label: string;
  short: string;
  unit: string;
  field: MetricField | "overall";
  best: "asc" | "desc";
  digits: number;
  tip: string;
};

const HW_TREE: HwNode[] = [
  { value: "rtx", children: ["rtx-3090", "rtx-3090-2x", "rtx-3090-4x", "rtx-4070-ti", "rtx-4080", "rtx-4090", "rtx-4090-2x", "rtx-4090-4x", "rtx-5070-ti", "rtx-5080", "rtx-5090", "rtx-5090-2x", "rtx-5090-4x"] },
  { value: "mac", children: ["mac-m1-ultra", "mac-m2-ultra", "mac-m3-max", "mac-m3-ultra", "mac-m4-pro", "mac-m4-max", "mac-m4-ultra"] },
  { value: "amd", children: ["amd-strix-halo", "amd-7900-xtx", "amd-7900-xtx-2x", "amd-mi300x"] },
  { value: "spark", children: ["spark-1x", "spark-2x", "spark-3x", "spark-4x"] },
  { value: "workstation", children: ["rtx-pro-blackwell", "rtx-pro-blackwell-2x", "rtx-a6000", "rtx-6000-ada", "l40s", "h100"] },
  { value: "custom" },
];

/** One display name for every hardware value: families from FAMILIES, rigs from HARDWARE. */
function hwLabelOf(v: string) {
  if (HARDWARE[v as HardwareClass]) return hardwareLabel(v);
  return FAMILIES.find((f) => f.value === v)?.label ?? v;
}

const CERTS = [
  { value: "valid", label: "Any ranked (Harness-valid and up)", short: "Any" },
  { value: "verified", label: "Verified and up", short: "Verified+" },
  { value: "reference", label: "Reference only", short: "Reference" },
];

const PRIMARY_SORTS: SortDef[] = [
  {
    key: "overall",
    label: "Index",
    short: "Index",
    unit: "",
    field: "overall",
    best: "desc",
    digits: 1,
    tip: "0-100 additive ReceiptIndex combining Quality & Fidelity (Tool-Eval + tier/ΔNLL), Decode, Concurrency, and Latency/32K Context/Stability against fixed anchors (Balanced 40/25/20/15, Speed 25/35/25/15, Quality 70/10/10/10). Switch tilt above the table.",
  },
  {
    key: "c1",
    label: "C1 tok/s",
    short: "C1",
    unit: "tok/s",
    field: "c1_draftable_toks",
    best: "desc",
    digits: 0,
    tip: "C1: single-user speed on the draftable workload (text that speculative decoding can guess), tokens per second, higher is better. See C1 adversarial for the hard case",
  },
  {
    key: "c4",
    label: "C4 tok/s",
    short: "C4",
    unit: "tok/s",
    field: "c4_agg_toks",
    best: "desc",
    digits: 0,
    tip: "Estimated throughput for 4 concurrent users: median per-stream speed from API usage × 4. Older runs may use total tokens over the measurement window.",
  },
  {
    key: "ttft",
    label: "TTFT ms",
    short: "TTFT",
    unit: "ms",
    field: "ttft_ms_p50",
    best: "asc",
    digits: 0,
    tip: "TTFT: time to first token, median, milliseconds, lower is better",
  },
  {
    key: "quality",
    label: "Tool-Eval",
    short: "Tool-Eval",
    unit: "pts",
    field: "quality_score",
    best: "desc",
    digits: 1,
    tip: "Hard Mode score from the submitter’s harness reports. Verified receipts also have independent reruns.",
  },
];

const EXTRA_SORTS: SortDef[] = [
  {
    key: "c1_adv",
    label: "C1 adv",
    short: "C1 adv",
    unit: "tok/s",
    field: "c1_adversarial_toks",
    best: "desc",
    digits: 0,
    tip: "C1 adversarial: single-user speed on text that defeats speculative decoding, higher is better",
  },
  {
    key: "c8",
    label: "C8 tok/s",
    short: "C8",
    unit: "tok/s",
    field: "c8_agg_toks",
    best: "desc",
    digits: 0,
    tip: "Estimated throughput for 8 concurrent users: median per-stream speed from API usage × 8. Older runs may use total tokens over the measurement window.",
  },
  {
    key: "prefill_32k",
    label: "32K Prefill",
    short: "32K Prefill",
    unit: "tok/s",
    field: "prefill_32k_toks",
    best: "desc",
    digits: 0,
    tip: "Cold ~32K prompt prefill throughput over /v1/chat/completions (CLI v0.3+, higher is better).",
  },
  {
    key: "replay_32k",
    label: "32K Replay",
    short: "32K Replay",
    unit: "ms",
    field: "replay_32k_ttft_ms",
    best: "asc",
    digits: 0,
    tip: "Warm ~32K prefix-cache replay TTFT in milliseconds (CLI v0.3+, lower is better; shows speedup multiple when recorded).",
  },
];

const ALL_SORTS: SortDef[] = [...PRIMARY_SORTS, ...EXTRA_SORTS];

const DEFAULTS: Record<Key, string> = {
  q: "",
  hw: "",
  engine: "",
  quant: "",
  fidelity: "",
  submitter: "",
  cert: "valid",
  minq: "",
  sort: "overall",
  tilt: "balanced",
  dir: "desc",
  view: "models",
  all: "",
};

function readState(): State {
  const p = new URLSearchParams(window.location.search);
  const list = (k: string) => (p.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  let hw = list("hw");
  if (!hw.length && p.get("rig")) hw = [p.get("rig") as string];
  if (!hw.length && p.get("family")) hw = [p.get("family") === "rtx-pro" ? "rtx-pro-blackwell" : (p.get("family") as string)];
  const sort = (ALL_SORTS.find((s) => s.key === p.get("sort"))?.key ?? "overall") as SortKey;
  const tilt = parseTilt(p.get("tilt"));
  const dir = p.get("dir") === "asc" ? "asc" : p.get("dir") === "desc" ? "desc" : ALL_SORTS.find((s) => s.key === sort)!.best;
  const cert = CERTS.some((c) => c.value === p.get("cert")) ? (p.get("cert") as string) : "valid";
  const minq = parseMinQuality(p.get("minq"));
  const rawView = p.get("view");
  const view = rawView === "chart" ? "chart" : rawView === "table" ? "table" : "models";
  const all = p.get("all") === "1";
  return {
    q: p.get("q") ?? "",
    hw,
    engine: list("engine"),
    quant: list("quant"),
    fidelity: list("fidelity"),
    submitter: list("submitter"),
    cert,
    minq,
    sort,
    tilt,
    dir,
    view,
    all,
  };
}

function metricValue(r: Run, def: SortDef, tilt: RankTilt, pool?: Run[]): number | null | undefined {
  if (def.field === "overall") return overallScore(r, tilt, pool);
  return r.metrics[def.field];
}

function overallTip(tilt: RankTilt): string {
  const t = RANK_TILTS.find((x) => x.value === tilt) ?? RANK_TILTS[1];
  return `ReceiptIndex (${t.label}, ${t.splitLabel}): Quality & Fidelity ${t.weights.quality} (${t.weights.toolEval} Tool-Eval + ${t.weights.fidelity} Fidelity) · Decode ${t.weights.decode} · Concurrency ${t.weights.concurrency} · Latency, 32K Context & Stability ${t.weights.latency} against fixed anchors, with a <70 Tool-Eval quality gate. ${t.summary}`;
}

/** URL is the source of truth. history.replaceState only, so nothing remounts and focus stays on the control. */
function writeUrl(patch: Partial<Record<Key, string>>) {
  const p = new URLSearchParams(window.location.search);
  p.delete("rig");
  p.delete("family");
  const nextSort =
    patch.sort !== undefined
      ? (ALL_SORTS.find((s) => s.key === patch.sort)?.key ?? "overall")
      : (ALL_SORTS.find((s) => s.key === p.get("sort"))?.key ?? "overall");
  const defaultDir = ALL_SORTS.find((s) => s.key === nextSort)!.best;
  for (const [k, v] of Object.entries(patch)) {
    const defVal = k === "dir" ? defaultDir : DEFAULTS[k as Key];
    if (!v || v === defVal) p.delete(k);
    else p.set(k, v);
  }
  const qs = p.toString();
  window.history.replaceState(window.history.state, "", qs ? window.location.pathname + "?" + qs : window.location.pathname);
}

const family = (cls: string) => HARDWARE[cls as HardwareClass]?.family ?? cls;

function hwMatches(cls: string, sel: string[]) {
  return !sel.length || sel.includes(cls) || sel.includes(family(cls));
}

function matches(r: Run, s: State, skip?: "hw" | "engine" | "quant" | "fidelity" | "submitter" | "minq") {
  if (skip !== "hw" && !hwMatches(r.hardware.hardware_class, s.hw)) return false;
  if (skip !== "engine" && s.engine.length && !s.engine.includes(r.software.engine)) return false;
  if (skip !== "quant" && s.quant.length && !s.quant.includes(r.quant)) return false;
  if (skip !== "fidelity" && s.fidelity.length && !s.fidelity.includes(resolveFidelity(r).tier)) return false;
  if (skip !== "submitter" && s.submitter.length && !s.submitter.includes(r.submitter)) return false;
  if (skip !== "minq" && s.minq > 0 && !(typeof r.metrics.quality_score === "number" && r.metrics.quality_score >= s.minq)) return false;
  if (LEVELS[r.cert_level].tier < (LEVELS[s.cert as Level]?.tier ?? 1)) return false;
  if (s.q.trim()) {
    const fidLabel = FIDELITY_META[resolveFidelity(r).tier].label;
    const base = modelBaseFamily(r.model_repo);
    const hay = [modelName(r), r.model_repo, base?.baseModel, base?.label, r.submitter, hardwareLabel(r.hardware.hardware_class), engineLabel(r.software.engine, r.software.engine_version), r.quant, fidLabel, recipeLabel(r.recipe_url)].join(" ").toLowerCase();
    if (!hay.includes(s.q.trim().toLowerCase())) return false;
  }
  return true;
}

function independentVerifierCount(r: Run): number {
  const sub = r.submitter.trim().toLowerCase();
  return (r.verifications ?? []).filter(
    (v) => v.result === "pass" && v.verifier.trim().toLowerCase() !== sub,
  ).length;
}

function summary(labels: string[]) {
  if (!labels.length) return { value: "Any", active: false };
  return { value: labels.length === 1 ? labels[0] : labels[0] + " +" + (labels.length - 1), active: true };
}

function toggleIn(list: string[], v: string) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function toggleHw(sel: string[], node: HwNode, child?: string) {
  const kids = node.children ?? [];
  const parentOn = sel.includes(node.value);
  if (!child) {
    if (parentOn || kids.some((k) => sel.includes(k))) return sel.filter((x) => x !== node.value && !kids.includes(x));
    return [...sel, node.value];
  }
  if (parentOn) return [...sel.filter((x) => x !== node.value), ...kids.filter((k) => k !== child)];
  const next = toggleIn(sel, child);
  if (kids.length && kids.every((k) => next.includes(k))) return [...next.filter((x) => !kids.includes(x)), node.value];
  return next;
}

function useOutside(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as HTMLElement)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, ref, close]);
}

function Dropdown({ name, value, active, children, wide = false }: { name: string; value: string; active: boolean; children: React.ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useMemo(() => () => {
    setOpen(false);
    if (wrap.current?.contains(document.activeElement) && document.activeElement !== trigger.current) trigger.current?.focus();
  }, []);
  useOutside(open, wrap, close);

  useEffect(() => {
    if (open) wrap.current?.querySelector<HTMLElement>(".popover input")?.focus();
  }, [open]);

  return (
    <div ref={wrap} className="relative min-w-0">
      <button
        ref={trigger}
        type="button"
        className="ctl ctl-filter"
        data-active={active}
        aria-label={name + ": " + value}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={name + ": " + value}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="ctl-text">{active ? value : name}</span>
        <Icon name="chevron-down" className={open ? "rotate-180" : ""} />
      </button>
      {open ? (
        <div id={id} role="dialog" aria-label={name + " filter"} className={"popover" + (wide ? " popover-wide" : "")}>
          {children}
          <div className="popover-foot">
            <button type="button" className="btn-ghost" onClick={close}>Done</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CheckRow({ label, checked, count, nested, disabled, onChange, type = "checkbox", name }: { label: string; checked: boolean; count: number; nested?: boolean; disabled?: boolean; onChange: () => void; type?: "checkbox" | "radio"; name?: string }) {
  return (
    <label className={"opt" + (nested ? " opt-nested" : "")} aria-disabled={disabled && !checked ? "true" : undefined}>
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={() => {
          if (disabled && !checked) return;
          onChange();
        }}
      />
      <span>{label}</span>
      <span className="opt-count">{count}</span>
    </label>
  );
}

function ParentRow({ label, checked, mixed, count, onChange }: { label: string; checked: boolean; mixed: boolean; count: number; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="opt font-semibold" aria-disabled={count === 0 && !checked && !mixed ? "true" : undefined}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        aria-checked={mixed ? "mixed" : checked}
        onChange={() => {
          if (count === 0 && !checked && !mixed) return;
          onChange();
        }}
      />
      <span>{label}</span>
      <span className="opt-count">{count}</span>
    </label>
  );
}

const sortOptions = ALL_SORTS.flatMap((s) => [
  { value: s.key + ":" + s.best, label: "Sort by " + s.label + (s.best === "desc" ? ", high to low" : ", low to high") },
  { value: s.key + ":" + (s.best === "desc" ? "asc" : "desc"), label: "Sort by " + s.label + (s.best === "desc" ? ", low to high" : ", high to low") },
]);

/** A native select (full labels for assistive tech) under a short visible face: icon, active sort and arrow. */
function SortControl({ className, state, set, id, onRevealExtra }: { className?: string; state: State; set: SetFn; id?: string; onRevealExtra: () => void }) {
  const def = ALL_SORTS.find((s) => s.key === state.sort)!;
  const tiltDef = RANK_TILTS.find((t) => t.value === state.tilt)!;
  const unitLabel = def.key === "overall" ? tiltDef.short : def.unit;
  return (
    <div className={"sort-ctl " + (className ?? "")}>
      <span className="sort-face" aria-hidden="true">
        <Icon name="arrow-down-wide-narrow" className={state.dir === "asc" ? "-scale-y-100" : ""} />
        <span className="sort-face-text">
          {def.short}
          {unitLabel ? <span className="sort-unit"> {unitLabel}</span> : null} {state.dir === "asc" ? "\u2191" : "\u2193"}
        </span>
        <Icon name="chevron-down" className="ml-auto" />
      </span>
      <select
        id={id}
        aria-label="Sort runs"
        value={state.sort + ":" + state.dir}
        onChange={(e) => {
          const [sort, dir] = e.target.value.split(":");
          if (sort === "c1_adv" || sort === "c8" || sort === "prefill_32k" || sort === "replay_32k") onRevealExtra();
          set({ sort, dir });
        }}
      >
        {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Cols({ moreMetrics }: { moreMetrics: boolean }) {
  return (
    <colgroup>
      <col className="c-rank" />
      <col className="c-model" />
      <col className="c-cert" />
      <col className="c-hw" />
      <col className="c-engine col-wide" />
      {PRIMARY_SORTS.map((s) => <col key={s.key} className="c-metric" />)}
      {moreMetrics ? EXTRA_SORTS.map((x) => <col key={x.key} className="c-extra" />) : null}
      <col className="c-compare" />
    </colgroup>
  );
}

function HeadRow({ moreMetrics, state, onSort }: { moreMetrics: boolean; state: State; onSort: (k: SortKey) => void }) {
  return (
    <tr>
      <th scope="col" className="th pin-1 w-14">Rank</th>
      <th scope="col" className="th pin-2">Model <span className="sr-only">(declared by the submitter)</span></th>
      <th scope="col" className="th pin-3">Cert</th>
      <th scope="col" className="th">Hardware</th>
      <th scope="col" className="th col-wide">Engine</th>
      {PRIMARY_SORTS.map((s) => (
        <SortHeader
          key={s.key}
          k={s.key}
          label={s.label}
          tip={s.key === "overall" ? overallTip(state.tilt) : s.tip}
          state={state}
          onSort={onSort}
        />
      ))}
      {moreMetrics ? EXTRA_SORTS.map((x) => (
        <SortHeader key={x.key} k={x.key} label={x.label} tip={x.tip} state={state} onSort={onSort} />
      )) : null}
      <th scope="col" className="th"><span className="sr-only">Actions</span></th>
    </tr>
  );
}

function SortHeader({ k, label, tip, state, onSort }: { k: SortKey; label: string; tip: string; state: State; onSort: (k: SortKey) => void }) {
  return (
    <th scope="col" aria-sort={state.sort === k ? (state.dir === "asc" ? "ascending" : "descending") : undefined} className="th th-metric text-right">
      <span className="inline-flex items-center justify-end gap-1">
        <button type="button" className="sort-btn" data-sorted={state.sort === k} onClick={() => onSort(k)}>
          {label}
          <Icon name={state.sort === k && state.dir === "asc" ? "chevron-up" : "chevron-down"} className={state.sort === k ? "" : "opacity-40"} />
        </button>
        <Tip text={tip} label={label} floating />
      </span>
    </th>
  );
}

/** Every other metric column highlights its best measured value without assigning rank. */
function Best({ on, children }: { on: boolean; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  return <span className="best"><Icon name="crown" size={12} className="best-icon" />{children}<span className="sr-only"> (best measured value in this column)</span></span>;
}

function Value({ v, digits = 0 }: { v: number | null | undefined; digits?: number }) {
  const s = num(v, digits);
  return s === null ? <span className="text-muted">not recorded</span> : <>{s}</>;
}

function subscribeWideDesktop(cb: () => void) {
  const mql = window.matchMedia("(min-width: 1440px)");
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
}

function getWideDesktop() {
  return window.matchMedia("(min-width: 1440px)").matches;
}

export function Leaderboard({ runs, submittedCount = 0, datasetBase }: { runs: Run[]; submittedCount?: number; datasetBase: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({
    q: "",
    hw: [],
    engine: [],
    quant: [],
    fidelity: [],
    submitter: [],
    cert: "valid",
    minq: 0,
    sort: "overall",
    tilt: "balanced",
    dir: "desc",
    view: "models",
    all: false,
  });
  const pool = useMemo(() => runs.filter((r) => isRanked(r.cert_level)), [runs]);
  const [qInput, setQInput] = useState("");
  const [sheet, setSheet] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreMetricsPref, setMoreMetricsPref] = useState<boolean | null>(null);
  const isWideDesktop = useSyncExternalStore(subscribeWideDesktop, getWideDesktop, () => false);
  const moreMetrics = moreMetricsPref ?? isWideDesktop;
  const setMoreMetrics = (v: boolean) => setMoreMetricsPref(v);
  const [overflow, setOverflow] = useState(false);
  const [inspected, setInspected] = useState<Run | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const mSearchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const tableSlotRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const touchY = useRef<number | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sheetTitleId = useId();
  const tableId = useId();

  // Reserve the tallest height the table slot has had at this width, so filtering never shrinks the page.
  useEffect(() => {
    const slots = [tableSlotRef.current].filter((e): e is HTMLDivElement => !!e);
    const lock = () => {
      for (const el of slots) {
        const prev = parseFloat(el.style.minHeight) || 0;
        el.style.minHeight = "0px";
        const h = el.getBoundingClientRect().height;
        el.style.minHeight = Math.max(prev, h) + "px";
      }
    };
    lock();
    let w = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === w) return;
      w = window.innerWidth;
      for (const el of slots) el.style.minHeight = "";
      lock();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  // Border and shadow on the filter bar only while it is stuck.
  useEffect(() => {
    const s = sentinelRef.current;
    const bar = filterRef.current;
    if (!s || !bar) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      const top = 0; // the header scrolls away; the filter bar sticks to the top of the viewport
      const stuck = s.getBoundingClientRect().top < top - 0.5;
      if (stuck) bar.setAttribute("data-stuck", "");
      else bar.removeAttribute("data-stuck");
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      const s = readState();
      setState(s);
      setQInput(s.q);
      if (s.sort === "c1_adv" || s.sort === "c8" || s.sort === "prefill_32k" || s.sort === "replay_32k") setMoreMetricsPref(true);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const set: SetFn = (patch) => {
    writeUrl(patch);
    setState(readState());
  };

  function onSearch(v: string) {
    setQInput(v);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => set({ q: v }), 200);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || t.closest("dialog[open]")) return;
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        if (window.matchMedia("(min-width: 1024px)").matches) searchRef.current?.focus();
        else setSearchOpen(true);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searchOpen) mSearchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const table = tableRef.current;
    if (!scroller || !table) return;
    const pins = Array.from(table.querySelectorAll("thead .pin-1, thead .pin-2"));
    const update = () => {
      const overflowing = scroller.scrollWidth > scroller.clientWidth + 1;
      setOverflow(overflowing);
      if (overflowing) {
        const width = pins.reduce((total, cell) => total + cell.getBoundingClientRect().width, 0);
        table.style.setProperty("--pin-3-left", width + "px");
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(scroller);
    ro.observe(table);
    pins.forEach((cell) => ro.observe(cell));
    return () => ro.disconnect();
  }, [moreMetrics, state]);

  useEffect(() => {
    if (!sheet) return;
    const dialog = sheetRef.current;
    const focusables = () => [...(dialog?.querySelectorAll<HTMLElement>('button, input, select, [href], [tabindex]:not([tabindex="-1"])') ?? [])];
    focusables()[0]?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSheet();
      } else if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [sheet]);

  function closeSheet() {
    setSheet(false);
    openerRef.current?.focus();
  }

  const sortDef = ALL_SORTS.find((s) => s.key === state.sort)!;
  const tiltDef = RANK_TILTS.find((t) => t.value === state.tilt)!;
  const rows = useMemo(
    () =>
      pool
        .filter((r) => matches(r, state))
        .sort((a, b) => {
          // Ranked runs always sort ahead of unreviewed Submitted runs.
          const ar = isRanked(a.cert_level) ? 0 : 1;
          const br = isRanked(b.cert_level) ? 0 : 1;
          if (ar !== br) return ar - br;
          const av = metricValue(a, sortDef, state.tilt, pool);
          const bv = metricValue(b, sortDef, state.tilt, pool);
          if (av == null && bv == null) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          return state.dir === "asc" ? av - bv : bv - av;
        }),
    [pool, state, sortDef],
  );

  const filterCount =
    (state.hw.length ? 1 : 0) +
    (state.engine.length ? 1 : 0) +
    (state.quant.length ? 1 : 0) +
    (state.fidelity.length ? 1 : 0) +
    (state.submitter.length ? 1 : 0) +
    (state.cert !== "valid" ? 1 : 0) +
    (state.minq > 0 ? 1 : 0);
  const activeCount = filterCount + (state.q.trim() ? 1 : 0);
  const hwSummary = summary(state.hw.map(hwLabelOf));
  const engineSummary = summary(state.engine.map((e) => engineLabel(e)));
  const quantSummary = summary(state.quant);
  const fidelitySummary = summary(state.fidelity.map((f) => FIDELITY_META[f as keyof typeof FIDELITY_META]?.label ?? f));
  const submitterSummary = summary(state.submitter.map((u) => "@" + u));
  const certSummary = { value: CERTS.find((c) => c.value === state.cert)!.short, active: state.cert !== "valid" };
  const countText = rows.length === 1 ? "1 run" : rows.length + " runs";

  function clearAll() {
    set({ q: "", hw: "", engine: "", quant: "", fidelity: "", submitter: "", cert: "", minq: "" });
    setQInput("");
  }

  function toggleSubmitter(handle: string) {
    const solo = state.submitter.length === 1 && state.submitter[0] === handle;
    set({ submitter: solo ? "" : handle });
  }

  const tableRows = useMemo(
    () => (state.all ? rows : dedupBestPerModel(rows)),
    [rows, state.all],
  );
  const hiddenDuplicates = rows.length - tableRows.length;
  const rankedRows = useMemo(() => tableRows.filter((r) => isRanked(r.cert_level)), [tableRows]);
  const frontierSet = useMemo(() => (tableRows.length >= 2 ? frontierIds(tableRows) : new Set<string>()), [tableRows]);
  const rankMap = useMemo(() => {
    if (sortDef.field === "overall") {
      const measured = rankedRows.filter((r) => overallScore(r, state.tilt, pool) !== null);
      const ranks = rankOverallWithTies(measured, state.tilt, pool);
      return new Map(measured.map((r, i) => [r.run_id, ranks[i]]));
    }
    const field = sortDef.field;
    const measured = rankedRows.filter((r) => typeof r.metrics[field] === "number");
    const ranks = rankWithTies(measured, field);
    return new Map(measured.map((r, i) => [r.run_id, ranks[i]]));
  }, [rankedRows, sortDef.field, state.tilt, pool]);
  // Single best value in every other column (ranked runs only).
  const bestOf = useMemo(() => {
    const out = new Map<SortKey, number | null>();
    for (const def of ALL_SORTS) {
      const vals = rankedRows
        .map((r) => metricValue(r, def, state.tilt, pool))
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      out.set(def.key, vals.length > 1 ? (def.best === "asc" ? Math.min(...vals) : Math.max(...vals)) : null);
    }
    return out;
  }, [rankedRows, state.tilt, pool]);
  const cell = (r: Run, def: SortDef) => {
    const v = metricValue(r, def, state.tilt, pool);
    const replaySuffix =
      def.key === "replay_32k" && typeof v === "number" && typeof r.metrics.replay_32k_speedup_x === "number"
        ? <span className="ml-1 text-xs text-muted">({num(r.metrics.replay_32k_speedup_x, 0)}x)</span>
        : null;
    const wrap = (inner: React.ReactNode) =>
      def.key === "overall" ? <IndexScoreCell run={r} tilt={state.tilt} pool={pool}>{inner}</IndexScoreCell> : inner;
    if (!isRanked(r.cert_level)) return wrap(<><Value v={v} digits={def.digits} />{replaySuffix}</>);
    if (def.key === sortDef.key) {
      const rank = rankMap.get(r.run_id)?.rank;
      return wrap(
        rank && rank <= 3
          ? <span className={"medal medal-" + rank}><Value v={v} digits={def.digits} />{replaySuffix}</span>
          : <><Value v={v} digits={def.digits} />{replaySuffix}</>,
      );
    }
    return wrap(<Best on={typeof v === "number" && bestOf.get(def.key) === v}><Value v={v} digits={def.digits} />{replaySuffix}</Best>);
  };

  const modelGroups = useMemo(() => {
    const by = new Map<string, Run[]>();
    for (const r of rows) {
      const key = modelFamilyKey(r.model_repo) || r.model_repo.toLowerCase();
      const arr = by.get(key) ?? [];
      arr.push(r);
      by.set(key, arr);
    }
    return [...by.entries()]
      .map(([familyKey, items]) => {
        const rep = items[0];
        const title = modelFamilyTitle(rep.model_repo) || modelName(rep);
        const base = modelBaseFamily(rep.model_repo);
        const bestQuality = items.reduce<number | null>((acc, r) => {
          const q = r.metrics.quality_score;
          if (typeof q !== "number" || !Number.isFinite(q)) return acc;
          return acc === null ? q : Math.max(acc, q);
        }, null);
        const bestC1 = items.reduce<number | null>((acc, r) => {
          const v = r.metrics.c1_draftable_toks;
          if (typeof v !== "number" || !Number.isFinite(v)) return acc;
          return acc === null ? v : Math.max(acc, v);
        }, null);
        const bestOverall = items.reduce<number | null>((acc, r) => {
          const s = overallScore(r, state.tilt, pool);
          if (s === null) return acc;
          return acc === null ? s : Math.max(acc, s);
        }, null);
        const rankedItems = items.filter((r) => isRanked(r.cert_level));
        let groupRanks: Map<string, { rank: number; tied: boolean }>;
        if (sortDef.field === "overall") {
          const measured = rankedItems.filter((r) => overallScore(r, state.tilt, pool) !== null);
          const rk = rankOverallWithTies(measured, state.tilt, pool);
          groupRanks = new Map(measured.map((r, i) => [r.run_id, rk[i]]));
        } else {
          const field = sortDef.field;
          const measured = rankedItems.filter((r) => typeof r.metrics[field] === "number");
          const rk = rankWithTies(measured, field);
          groupRanks = new Map(measured.map((r, i) => [r.run_id, rk[i]]));
        }
        return { familyKey, title, base, runs: items, bestQuality, bestC1, bestOverall, groupRanks };
      })
      .sort((a, b) => {
        const qa = a.bestQuality ?? -1;
        const qb = b.bestQuality ?? -1;
        if (qb !== qa) return qb - qa;
        const oa = a.bestOverall ?? -1;
        const ob = b.bestOverall ?? -1;
        if (ob !== oa) return ob - oa;
        return a.title.localeCompare(b.title);
      });
  }, [rows, sortDef.field, state.tilt, pool]);

  const newest = rows.length ? [...rows].sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())[0] : null;
  const rigCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of pool) c.set(r.hardware.hardware_class, (c.get(r.hardware.hardware_class) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || hardwareLabel(a[0]).localeCompare(hardwareLabel(b[0]))).slice(0, 6);
  }, [pool]);

  function sortBy(key: SortKey) {
    const def = ALL_SORTS.find((s) => s.key === key)!;
    const dir = state.sort === key ? (state.dir === "desc" ? "asc" : "desc") : def.best;
    if (key === "c1_adv" || key === "c8" || key === "prefill_32k" || key === "replay_32k") setMoreMetrics(true);
    set({ sort: key, dir });
  }

  return (
    <div className="results">
      <div ref={sentinelRef} className="h-px" aria-hidden="true" />
      <div ref={filterRef} className="filterbar">
        <div className="fbar-d">
          <div className="search fbar-search">
            <Icon name="search" />
            <input ref={searchRef} type="search" aria-label="Search model, rig, or submitter" placeholder="Search model, rig, or @user" value={qInput} onChange={(e) => onSearch(e.target.value)} />
            <kbd aria-hidden="true">/</kbd>
          </div>
          <Dropdown name="Hardware" value={hwSummary.value} active={hwSummary.active}>
            <FilterGroups part="hw" runs={pool} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Engine" value={engineSummary.value} active={engineSummary.active}>
            <FilterGroups part="engine" runs={pool} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Quant" value={quantSummary.value} active={quantSummary.active}>
            <FilterGroups part="quant" runs={pool} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Fidelity" value={fidelitySummary.value} active={fidelitySummary.active}>
            <FilterGroups part="fidelity" runs={pool} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Submitter" value={submitterSummary.value} active={submitterSummary.active}>
            <FilterGroups part="submitter" runs={pool} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Cert" value={certSummary.value} active={certSummary.active} wide>
            <FilterGroups part="cert" runs={pool} state={state} set={set} />
          </Dropdown>
          <button type="button" className="btn-ghost clear-slot" style={{ visibility: activeCount ? "visible" : "hidden" }} onClick={clearAll}>Clear all</button>
          <SortControl className="sort-d" state={state} set={set} onRevealExtra={() => setMoreMetrics(true)} />
          <p className="run-count run-count-d num" aria-live="polite">{countText}</p>
        </div>

        <div className="fbar-m">
          {searchOpen ? (
            <div className="search min-w-0 flex-1">
              <Icon name="search" />
              <input ref={mSearchRef} type="search" aria-label="Search model or rig" placeholder="Search model or rig" value={qInput} onChange={(e) => onSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setSearchOpen(false); }} />
              <button type="button" className="search-close" aria-label="Close search" onClick={() => setSearchOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
          ) : (
            <>
              <button type="button" className="icon-btn" data-active={!!state.q.trim()} aria-label={state.q.trim() ? "Search: " + state.q.trim() : "Search model or rig"} title="Search" onClick={() => setSearchOpen(true)}>
                <Icon name="search" size={18} />
              </button>
              <button ref={openerRef} type="button" className="ctl min-w-0 flex-1 justify-center" data-active={filterCount > 0} onClick={() => setSheet(true)} aria-haspopup="dialog">
                <Icon name="sliders" />
                Filters
                <span className="count-badge" style={{ visibility: filterCount ? "visible" : "hidden" }}>{filterCount}</span>
              </button>
              <SortControl className="sort-m" state={state} set={set} onRevealExtra={() => setMoreMetrics(true)} />
              <p className="run-count num" aria-live="polite">{countText}</p>
            </>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="quickpicks mt-0 min-w-0 flex-1" role="group" aria-label="Hardware scope">
          <button type="button" className="quickpick" aria-pressed={state.hw.length === 0} onClick={() => set({ hw: "" })}>
            All rigs <span className="quickpick-count">{pool.length}</span>
          </button>
          {rigCounts.map(([cls, n]) => {
            const on = state.hw.length === 1 && state.hw[0] === cls;
            return (
              <button key={cls} type="button" className="quickpick" aria-pressed={on} onClick={() => set({ hw: on ? "" : cls })}>
                {hardwareLabel(cls)} <span className="quickpick-count">{n}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {submittedCount > 0 ? (
            <Link href="/submit#status" className="ctl h-10 px-3 text-sm">
              <Icon name="upload" size={14} />
              <span>Legacy unranked</span>
              <span className="quickpick-count">{submittedCount}</span>
            </Link>
          ) : null}

          <div className="inline-flex" role="group" aria-label="Leaderboard view">
            <button
              type="button"
              className="quickpick"
              aria-pressed={state.view === "models"}
              onClick={() => set({ view: "models" })}
            >
              By model
            </button>
            <button
              type="button"
              className="quickpick"
              aria-pressed={state.view === "table"}
              onClick={() => set({ view: "table" })}
            >
              Table
            </button>
            <button
              type="button"
              className="quickpick"
              aria-pressed={state.view === "chart"}
              onClick={() => set({ view: "chart" })}
            >
              Frontier chart
            </button>
          </div>
          {state.view === "table" ? (
            <button
              type="button"
              className="quickpick"
              aria-pressed={!state.all}
              title="Show only the top-ranked configuration per model family so one model cannot occupy multiple podium ranks"
              onClick={() => set({ all: state.all ? "" : "1" })}
            >
              {state.all ? `All configs (${rows.length})` : `Best per model (${tableRows.length})`}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Index tilt</span>
          <div className="inline-flex" role="group" aria-label="ReceiptIndex ranking tilt">
            {RANK_TILTS.map((t) => {
              const active = state.sort === "overall" && state.tilt === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  className="quickpick seg-sm"
                  aria-pressed={active}
                  title={`${t.label} (${t.splitLabel}): ${t.summary}`}
                  onClick={() => set({ tilt: t.value, sort: "overall", dir: "desc" })}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <Link href="/standard#ranking" className="prose-link text-xs">
            How Index works
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Min Tool-Eval</span>
          <div className="inline-flex" role="group" aria-label="Minimum Tool-Eval score">
            <button
              type="button"
              className="quickpick seg-sm"
              aria-pressed={state.minq === 0}
              onClick={() => set({ minq: "" })}
            >
              Any
            </button>
            {MIN_QUALITY_OPTIONS.map((q) => (
              <button
                key={q}
                type="button"
                className="quickpick seg-sm font-mono"
                aria-pressed={state.minq === q}
                onClick={() => set({ minq: state.minq === q ? "" : String(q) })}
              >
                {q}+
              </button>
            ))}
          </div>
        </div>
      </div>

      {newest ? (
        <p className="newest mt-2">
          <Icon name="receipt" className="shrink-0 text-muted" />
          <span className="shrink-0 font-semibold text-ink">Newest:</span>
          <Link href={"/run/" + encodeURIComponent(newest.run_id)} title={newest.model_repo} className="prose-link min-w-0 truncate"><ModelLabel repo={newest.model_repo} /></Link>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{hardwareLabel(newest.hardware.hardware_class)}</span>
          <span aria-hidden="true">·</span>
          <button type="button" className="prose-link whitespace-nowrap font-mono" onClick={() => toggleSubmitter(newest.submitter)} title={"Filter by @" + newest.submitter}>
            by @{newest.submitter}
          </button>
          <span aria-hidden="true">·</span>
          <RelativeTime iso={newest.submitted_at} />
        </p>
      ) : null}

      {sheet ? (
        <div className="sheet-backdrop lg:hidden" onClick={closeSheet}>
          <div ref={sheetRef} role="dialog" aria-modal="true" aria-label="Filters" aria-labelledby={sheetTitleId} className="sheet" onClick={(e) => e.stopPropagation()}>
            <div
              className="flex shrink-0 flex-col"
              onTouchStart={(e) => {
                touchY.current = e.touches[0].clientY;
              }}
              onTouchEnd={(e) => {
                if (touchY.current !== null && e.changedTouches[0].clientY - touchY.current > 80) closeSheet();
                touchY.current = null;
              }}
            >
              <div className="mx-auto mt-2 h-1 w-10 rounded-[2px] bg-line-strong" aria-hidden="true" />
              <div className="flex items-center justify-between px-4 py-2">
                <h2 id={sheetTitleId} className="text-xl font-semibold">Filters</h2>
                <button type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] hover:bg-panel2" onClick={closeSheet} aria-label="Close filters">
                  <Icon name="x" size={20} />
                </button>
              </div>
            </div>
            <div className="sheet-body">
              {(["hw", "engine", "quant", "fidelity", "submitter", "minq", "cert"] as const).map((part) => {
                const heading =
                  part === "hw"
                    ? "Hardware"
                    : part === "engine"
                      ? "Engine"
                      : part === "quant"
                        ? "Quant"
                        : part === "fidelity"
                          ? "Fidelity"
                          : part === "submitter"
                            ? "Submitter"
                            : part === "minq"
                              ? "Min Tool-Eval"
                              : "Certification";
                return (
                  <section key={part} className="border-b border-line py-3" aria-label={heading}>
                    <h3 className="mb-1 text-sm font-semibold text-muted">{heading}</h3>
                    <FilterGroups part={part} runs={pool} state={state} set={set} inSheet />
                  </section>
                );
              })}
            </div>
            <div className="sheet-foot">
              <button type="button" className="btn-ghost" onClick={clearAll}>Clear all</button>
              <button type="button" className="btn-primary ml-auto min-h-12 flex-1" onClick={closeSheet}>Show {countText}</button>
            </div>
          </div>
        </div>
      ) : null}

      <div ref={tableSlotRef} className="stable-slot anchor mt-3">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-panel p-8 text-left">
            <p role="status" className="text-xl font-semibold text-ink">
              {activeCount ? "No runs match these filters." : "No ranked runs yet."}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {activeCount ? <button type="button" className="btn-secondary" onClick={clearAll}>Clear all</button> : null}
              {submittedCount > 0 ? (
                <Link href="/submit#status" className="btn-ghost text-sm">
                  {submittedCount} legacy unranked {submittedCount === 1 ? "receipt" : "receipts"}
                </Link>
              ) : null}
            </div>
          </div>
        ) : state.view === "chart" ? (
          <FrontierChart runs={rows} onInspect={setInspected} tilt={state.tilt} />
        ) : state.view === "models" ? (
          <div className="space-y-6">
            <p className="text-sm text-muted">
              Grouped by model family (highest Tool-Eval first) so rigs, engines, and quants compete apples-to-apples without small models distorting larger ones. Switch to <button type="button" className="prose-link" onClick={() => set({ view: "table" })}>Table</button> for cross-model rankings.
            </p>
            {modelGroups.map((g) => (
              <section key={g.familyKey} className="card space-y-3" aria-label={g.title}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold tracking-tight text-ink">{g.title}</h2>
                    {g.base ? (
                      <span
                        className="rounded border border-line bg-panel2 px-2 py-0.5 font-mono text-xs text-muted"
                        title={"Base model: " + g.base.baseModel}
                      >
                        {g.base.label}
                      </span>
                    ) : null}
                    <span className="font-mono text-xs text-muted">{g.runs.length} {g.runs.length === 1 ? "run" : "runs"}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                    {g.bestQuality !== null ? (
                      <span className="rounded bg-panel2 px-2 py-0.5 text-ink">
                        Tool-Eval <strong className="text-gold">{num(g.bestQuality, 1)}</strong>
                      </span>
                    ) : null}
                    {g.bestC1 !== null ? (
                      <span className="rounded bg-panel2 px-2 py-0.5 text-muted">
                        Peak C1 <strong className="text-ink">{num(g.bestC1, 0)} tok/s</strong>
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <caption className="sr-only">{g.title} runs</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="th w-10">#</th>
                        <th scope="col" className="th text-left">Engine &amp; Quant</th>
                        <th scope="col" className="th text-left">Hardware</th>
                        <th scope="col" className="th text-right">Index</th>
                        <th scope="col" className="th text-right">C1 tok/s</th>
                        <th scope="col" className="th text-right">C4 tok/s</th>
                        <th scope="col" className="th text-right">TTFT ms</th>
                        <th scope="col" className="th text-right">Tool-Eval</th>
                        <th scope="col" className="th"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="num">
                      {g.runs.map((r, idx) => {
                        const fid = resolveFidelity(r);
                        const dnll = computeDeltaNll(r, pool);
                        const rk = g.groupRanks.get(r.run_id) ?? { rank: idx + 1, tied: false };
                        return (
                          <tr
                            key={r.run_id}
                            className="lb-row cursor-pointer"
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest("a,button")) return;
                              if (window.getSelection()?.toString()) return;
                              router.push("/run/" + encodeURIComponent(r.run_id));
                            }}
                          >
                            <td className="td font-mono font-semibold text-muted">
                              <RankMark rank={rk.rank} tied={rk.tied} />
                            </td>
                            <th scope="row" className="td text-left font-normal">
                              <Link href={"/run/" + encodeURIComponent(r.run_id)} className="row-link font-semibold text-ink">
                                {engineLabel(r.software.engine, r.software.engine_version)} · <span className="font-mono">{r.quant}</span>
                              </Link>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <FidelityBadge tier={fid.tier} inferred={fid.inferred} deltaNll={dnll} />
                                {r.hardware.start_state === "cold" ? (
                                  <span
                                    className="rounded border border-line bg-panel2 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-500"
                                    title="Cold-start run (self-reported fresh cache / cold GPU start)"
                                  >
                                    Cold ✓
                                  </span>
                                ) : null}
                                <Badge level={r.cert_level} />
                                {r.recipe_url ? (
                                  <a
                                    href={r.recipe_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={"Recipe: " + r.recipe_url}
                                    className="relative z-10 inline-flex max-w-full items-center gap-1 rounded bg-gold/10 px-1.5 py-0.5 font-mono text-xs font-medium text-gold hover:underline"
                                  >
                                    <Icon name="folder-git-2" size={12} className="shrink-0" />
                                    <span className="truncate">{recipeLabel(r.recipe_url)}</span>
                                  </a>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => toggleSubmitter(r.submitter)}
                                  className="relative z-10 font-mono text-xs text-muted hover:text-ink hover:underline"
                                  title={"Filter by @" + r.submitter}
                                >
                                  by @{r.submitter}
                                </button>
                              </div>
                            </th>
                            <td className="td whitespace-nowrap">{hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)}</td>
                            <td className="td text-right font-mono font-semibold">
                              <IndexScoreCell run={r} tilt={state.tilt} pool={pool}>
                                <Value v={overallScore(r, state.tilt, pool)} digits={1} />
                              </IndexScoreCell>
                            </td>
                            <td className="td text-right font-mono"><Value v={r.metrics.c1_draftable_toks} digits={0} /></td>
                            <td className="td text-right font-mono"><Value v={r.metrics.c4_agg_toks} digits={0} /></td>
                            <td className="td text-right font-mono"><Value v={r.metrics.ttft_ms_p50} digits={0} /></td>
                            <td className="td text-right font-mono"><Value v={r.metrics.quality_score} digits={1} /></td>
                            <td className="td">
                              <div className="relative z-10 flex items-center justify-end gap-2">
                                <button type="button" className="btn-ghost min-h-9 px-2 text-xs" onClick={() => setInspected(r)}>
                                  Inspect
                                </button>
                                <Link href={"/compare?a=" + encodeURIComponent(r.run_id)} className="compare-link prose-link text-xs">Compare</Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        ) : (
          <>
            {hiddenDuplicates > 0 ? (
              <p className="mb-2 text-xs text-muted">
                Showing best configuration per model ({hiddenDuplicates} other {hiddenDuplicates === 1 ? "config" : "configs"} collapsed).{" "}
                <button type="button" className="prose-link" onClick={() => set({ all: "1" })}>Show all configs</button>
              </p>
            ) : null}
            <div className="lg:hidden">
              <ol className="space-y-3" aria-label="Runs">
                {tableRows.map((r) => {
                  const rk = rankMap.get(r.run_id);
                  const onFrontier = frontierSet.has(r.run_id);
                  const fid = resolveFidelity(r);
                  const dnll = computeDeltaNll(r, pool);
                  const overallDef = PRIMARY_SORTS[0];
                  const cardRawSorts = PRIMARY_SORTS.slice(1);
                  const activeExtraDef = EXTRA_SORTS.find((x) => x.key === state.sort);
                  return (
                    <li key={r.run_id} className={"lb-row hw-" + r.hardware.hardware_class + " rounded-xl border border-line bg-panel p-4"}>
                      <div className="flex items-start justify-between gap-2">
                        <span className="rank-cell num font-mono text-xl font-bold text-muted">
                          {rk ? <RankMark rank={rk.rank} tied={rk.tied} lg /> : <span aria-label="Unranked">—</span>}
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {onFrontier ? <FrontierTag /> : null}
                          <FidelityBadge tier={fid.tier} inferred={fid.inferred} deltaNll={dnll} />
                          <Badge level={r.cert_level} />
                        </div>
                      </div>
                      <Link href={"/run/" + encodeURIComponent(r.run_id)} title={r.model_repo} className="row-link mt-2 block text-base font-semibold text-ink"><ModelLabel repo={r.model_repo} stacked /></Link>
                      <p className="text-sm text-muted">
                        {hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)} · {engineLabel(r.software.engine, r.software.engine_version)} · {r.quant} ·{" "}
                        <button
                          type="button"
                          onClick={() => toggleSubmitter(r.submitter)}
                          className="relative z-10 font-mono text-ink hover:underline"
                          title={"Filter runs by @" + r.submitter}
                        >
                          by @{r.submitter}
                        </button>
                      </p>
                      <dl className="num mt-3 grid grid-cols-2 gap-2 text-center">
                        <div className="col-span-2 flex items-center justify-between rounded-lg bg-panel2 px-3 py-2 text-left">
                          <dt className="text-xs font-semibold text-muted">Index ({tiltDef.short})</dt>
                          <dd className={"font-mono text-base" + (state.sort === "overall" ? " font-bold" : "")}>{cell(r, overallDef)}</dd>
                        </div>
                        {cardRawSorts.map((s) => (
                          <div key={s.key} className="rounded-lg bg-panel2 p-2">
                            <dt className="text-xs text-muted">{s.label}</dt>
                            <dd className={"font-mono text-base" + (s.key === state.sort ? " font-bold" : "")}>{cell(r, s)}</dd>
                          </div>
                        ))}
                        {activeExtraDef ? (
                          <div className="col-span-2 flex items-center justify-between rounded-lg bg-panel2 px-3 py-2 text-left">
                            <dt className="text-xs font-semibold text-muted">{activeExtraDef.label}</dt>
                            <dd className="font-mono text-base font-bold">{cell(r, activeExtraDef)}</dd>
                          </div>
                        ) : null}
                      </dl>
                      <div className="relative z-10 mt-3 flex flex-wrap items-center gap-3">
                        <button type="button" className="btn-secondary min-h-11 px-3 text-sm" onClick={() => setInspected(r)}>
                          <Icon name="receipt" size={14} />
                          Inspect<span className="sr-only">{" " + modelName(r)}</span>
                        </button>
                        {r.recipe_url ? (
                          <a href={r.recipe_url} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-11 max-w-full px-3 text-sm text-gold" title={r.recipe_url}>
                            <Icon name="folder-git-2" size={14} className="shrink-0" />
                            <span className="truncate">{recipeLabel(r.recipe_url)}</span>
                          </a>
                        ) : null}
                        <Link href={"/compare?a=" + encodeURIComponent(r.run_id)} className="compare-link prose-link inline-flex min-h-11 items-center text-sm">Compare<span className="sr-only">{" " + modelName(r)}</span></Link>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="hidden lg:block">
              {overflow && <span className="scroll-chevron" aria-hidden="true"><Icon name="chevron-right" /></span>}
              <div ref={scrollRef} className="table-scroll" data-overflow={overflow} role="region" aria-labelledby={tableId} tabIndex={overflow ? 0 : undefined}>
                <table ref={tableRef} className={"lb-table w-full border-collapse" + (moreMetrics ? " lb-dense" : "")}>
                  <Cols moreMetrics={moreMetrics} />
                  <caption id={tableId} className="sr-only">
                    {countText}, ranked by {sortDef.key === "overall" ? `ReceiptIndex (${tiltDef.label})` : sortDef.label}, {state.dir === "asc" ? "low to high" : "high to low"}
                  </caption>
                  <thead>
                    <HeadRow moreMetrics={moreMetrics} state={state} onSort={sortBy} />
                  </thead>
                  <tbody className="num">
                    {tableRows.map((r) => {
                      const rk = rankMap.get(r.run_id);
                      const onFrontier = frontierSet.has(r.run_id);
                      const fid = resolveFidelity(r);
                      const dnll = computeDeltaNll(r, pool);
                      const base = modelBaseFamily(r.model_repo);
                      return (
                        <tr
                          key={r.run_id}
                          className={"lb-row hw-" + r.hardware.hardware_class + " cursor-pointer" + (rk && rk.rank <= 3 ? " place-row-" + rk.rank : "")}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest("a,button")) return;
                            if (window.getSelection()?.toString()) return;
                            router.push("/run/" + encodeURIComponent(r.run_id));
                          }}
                        >
                          <td className="td pin-1 rank-cell font-mono font-semibold text-muted">
                            {rk ? <RankMark rank={rk.rank} tied={rk.tied} /> : <span aria-label="Unranked">—</span>}
                          </td>
                          <th scope="row" className="td pin-2 whitespace-normal text-left font-normal">
                            <Link href={"/run/" + encodeURIComponent(r.run_id)} title={r.model_repo} className="row-link block font-semibold text-ink"><ModelLabel repo={r.model_repo} stacked /></Link>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {base ? (
                                <span
                                  className="relative z-10 inline-flex items-center rounded border border-line bg-panel2 px-1.5 py-0.5 font-mono text-[11px] text-muted"
                                  title={"Base model: " + base.baseModel}
                                >
                                  {base.label}
                                </span>
                              ) : null}
                              {onFrontier ? <FrontierTag /> : null}
                              {r.recipe_url ? (
                                <a
                                  href={r.recipe_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={"Recipe: " + r.recipe_url}
                                  className="relative z-10 inline-flex max-w-full items-center gap-1 rounded bg-gold/10 px-1.5 py-0.5 font-mono text-xs font-medium text-gold hover:underline"
                                >
                                  <Icon name="folder-git-2" size={12} className="shrink-0" />
                                  <span className="truncate">{recipeLabel(r.recipe_url)}</span>
                                </a>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => toggleSubmitter(r.submitter)}
                                title={"Filter runs submitted by @" + r.submitter}
                                className={
                                  "relative z-10 inline-flex max-w-full items-center rounded px-1.5 py-0.5 font-mono text-xs hover:underline " +
                                  (state.submitter.includes(r.submitter)
                                    ? "bg-panel2 font-semibold text-ink ring-1 ring-line-strong"
                                    : "bg-panel2 text-muted hover:text-ink")
                                }
                              >
                                <span className="truncate">by @{r.submitter}</span>
                              </button>
                              {independentVerifierCount(r) > 0 ? (
                                <span
                                  className="relative z-10 inline-flex items-center rounded bg-panel2 px-1.5 py-0.5 font-mono text-xs font-medium text-gold"
                                  title="Independently verified by another contributor with a different signing key"
                                >
                                  +{independentVerifierCount(r)} verified
                                </span>
                              ) : null}
                            </div>
                            <span className="fold-sub">{engineLabel(r.software.engine, r.software.engine_version)} · {r.quant}</span>
                          </th>
                          <td className="td pin-3"><Badge level={r.cert_level} /></td>
                          <td className="td">{hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)}</td>
                          <td className="td col-wide whitespace-normal">
                            <span className="block font-medium leading-snug text-ink">{engineLabel(r.software.engine, r.software.engine_version)}</span>
                            <span className="sr-only"> · </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs leading-snug text-muted">
                              <span>{r.quant}</span>
                              <FidelityBadge tier={fid.tier} inferred={fid.inferred} deltaNll={dnll} />
                              {r.hardware.start_state === "cold" ? (
                                <span
                                  className="rounded border border-line bg-panel2 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-500"
                                  title="Cold-start run (self-reported fresh cache / cold GPU start)"
                                >
                                  Cold ✓
                                </span>
                              ) : null}
                            </span>
                          </td>
                          {PRIMARY_SORTS.map((s) => (
                            <td key={s.key} className={"td text-right font-mono" + (s.key === state.sort ? " font-semibold" : "")}>{cell(r, s)}</td>
                          ))}
                          {moreMetrics ? EXTRA_SORTS.map((x) => (
                            <td key={x.key} className={"td text-right font-mono" + (x.key === state.sort ? " font-semibold" : "")}>{cell(r, x)}</td>
                          )) : null}
                          <td className="td">
                            <div className="relative z-10 flex items-center justify-end gap-2">
                              <button type="button" className="btn-ghost min-h-9 px-2 text-sm" onClick={() => setInspected(r)}>
                                Inspect<span className="sr-only">{" receipt for " + modelName(r)}</span>
                              </button>
                              <Link href={"/compare?a=" + encodeURIComponent(r.run_id)} className="compare-link prose-link text-sm">Compare<span className="sr-only">{" " + modelName(r)}</span></Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn-ghost mt-3" aria-expanded={moreMetrics} onClick={() => setMoreMetrics(!moreMetrics)}>
                <Icon name="columns-3" />
                {moreMetrics ? `Hide ${EXTRA_SORTS.length} metrics` : `+${EXTRA_SORTS.length} metrics`}
                <span className="sr-only">: C1 adversarial, C8, 32K Prefill, and 32K Replay</span>
              </button>
              <p className="mt-3 text-sm text-muted">
                Submitters declare the model, hardware, engine and quant. Tool-Eval measures results from the submitted harness reports. ReceiptIndex scores runs 0-100 across Quality &amp; Fidelity, Decode, Concurrency, and Latency, 32K Context &amp; Stability (<Link href="/standard#ranking" className="prose-link">ranking method</Link>). Ties marked = fall within the runs&apos; repeat noise.
              </p>
            </div>
          </>
        )}
      </div>
      <ReceiptDrawer key={inspected?.run_id} run={inspected} pool={pool} tilt={state.tilt} datasetBase={datasetBase} onClose={() => setInspected(null)} />
    </div>
  );
}

function FrontierTag() {
  return (
    <span
      className="frontier-tag relative z-10"
      title="Speed vs. Tool-Eval Pareto frontier: no visible run beats this on both C1 speed and Tool-Eval"
    >
      <Icon name="star" size={11} filled />
      Frontier
    </span>
  );
}

function RankMark({ rank, tied, lg = false }: { rank: number; tied: boolean; lg?: boolean }) {
  const label = (tied ? "=" : "") + rank;
  return (
    <>
      {rank <= 3 ? <span className={"rank-tile" + (lg ? " rank-tile-lg" : "") + " rank-tile-" + rank} aria-hidden="true">{label}</span> : <span aria-hidden="true">{label}</span>}
      <span className="sr-only">{(tied ? "Tied for rank " : "Rank ") + rank + (tied ? ", within noise" : "")}</span>
    </>
  );
}

function FilterGroups({ part, runs, state, set, inSheet = false }: { part: "hw" | "engine" | "quant" | "fidelity" | "submitter" | "minq" | "cert"; runs: Run[]; state: State; set: SetFn; inSheet?: boolean }) {
  const id = useId();
  const count = (skip: "hw" | "engine" | "quant" | "fidelity" | "submitter" | "minq", pred: (r: Run) => boolean) => runs.filter((r) => matches(r, state, skip) && pred(r)).length;
  if (part === "hw") return <HardwareList runs={runs} state={state} set={set} count={count} inSheet={inSheet} />;
  if (part === "fidelity") {
    const sel = state.fidelity;
    return (
      <fieldset>
        <legend className="sr-only">Fidelity tier</legend>
        {FIDELITY_ORDER.map((tier) => {
          const c = count("fidelity", (r) => resolveFidelity(r).tier === tier);
          const meta = FIDELITY_META[tier];
          return (
            <CheckRow
              key={tier}
              label={`${meta.glyph} ${meta.label}`}
              checked={sel.includes(tier)}
              count={c}
              disabled={c === 0}
              onChange={() => set({ fidelity: toggleIn(sel, tier).join(",") })}
            />
          );
        })}
      </fieldset>
    );
  }
  if (part === "engine" || part === "quant" || part === "submitter") {
    const key = part;
    const get = (r: Run) => (key === "engine" ? r.software.engine : key === "quant" ? r.quant : r.submitter);
    const values = [...new Set(runs.map(get))].sort();
    const sel = state[key];
    return (
      <fieldset>
        <legend className="sr-only">{key === "engine" ? "Engine" : key === "quant" ? "Quant" : "Submitter"}</legend>
        {values.map((v) => {
          const c = count(key, (r) => get(r) === v);
          const lbl = key === "engine" ? engineLabel(v) : key === "submitter" ? "@" + v : v;
          return <CheckRow key={v} label={lbl} checked={sel.includes(v)} count={c} disabled={c === 0} onChange={() => set({ [key]: toggleIn(sel, v).join(",") })} />;
        })}
      </fieldset>
    );
  }
  if (part === "minq") {
    return (
      <fieldset role="radiogroup" aria-label="Minimum Tool-Eval score">
        <legend className="sr-only">Min Tool-Eval</legend>
        <CheckRow
          type="radio"
          name={id + "-minq"}
          label="Any Tool-Eval"
          checked={state.minq === 0}
          count={count("minq", () => true)}
          onChange={() => set({ minq: "" })}
        />
        {MIN_QUALITY_OPTIONS.map((q) => {
          const c = count("minq", (r) => typeof r.metrics.quality_score === "number" && r.metrics.quality_score >= q);
          return (
            <CheckRow
              key={q}
              type="radio"
              name={id + "-minq"}
              label={`${q}+ pts`}
              checked={state.minq === q}
              count={c}
              disabled={c === 0}
              onChange={() => set({ minq: String(q) })}
            />
          );
        })}
      </fieldset>
    );
  }
  return (
    <fieldset role="radiogroup" aria-label="Certification">
      <legend className="sr-only">Certification</legend>
      {CERTS.map((c) => (
        <CheckRow key={c.value} type="radio" name={id + "-cert"} label={c.label} checked={state.cert === c.value} count={runs.filter((r) => matches(r, { ...state, cert: c.value })).length} onChange={() => set({ cert: c.value })} />
      ))}
    </fieldset>
  );
}

function HardwareList({ runs, state, set, count, inSheet }: { runs: Run[]; state: State; set: SetFn; count: (skip: "hw" | "engine" | "quant", pred: (r: Run) => boolean) => number; inSheet: boolean }) {
  // Only rigs that have at least one ranked run. Parents and children always show, never collapse.
  const present = (v: string) => runs.some((r) => hwMatches(r.hardware.hardware_class, [v]));
  const nodes = HW_TREE.filter((n) => present(n.value) || state.hw.includes(n.value));
  return (
    <fieldset className={inSheet ? "" : "hw-list"}>
      <legend className="sr-only">Hardware</legend>
      {nodes.map((full) => {
        // Children without runs are left out of the toggle too, so ticking never adds empty rigs.
        const n: HwNode = full.children ? { ...full, children: full.children.filter((k) => present(k) || state.hw.includes(k)) } : full;
        const kids = n.children ?? [];
        const all = kids;
        const parentOn = state.hw.includes(n.value) || (all.length > 0 && all.every((k) => state.hw.includes(k)));
        const someKids = all.some((k) => state.hw.includes(k));
        const pc = count("hw", (r) => hwMatches(r.hardware.hardware_class, [n.value]));
        return (
          <div key={n.value}>
            {kids.length === 1 ? (
              <CheckRow label={hwLabelOf(kids[0])} checked={parentOn || state.hw.includes(kids[0])} count={count("hw", (r) => r.hardware.hardware_class === kids[0])} disabled={count("hw", (r) => r.hardware.hardware_class === kids[0]) === 0} onChange={() => set({ hw: toggleHw(state.hw, n, kids[0]).join(",") })} />
            ) : kids.length ? (
              <ParentRow label={hwLabelOf(n.value)} checked={parentOn} mixed={!parentOn && someKids} count={pc} onChange={() => set({ hw: toggleHw(state.hw, n).join(",") })} />
            ) : (
              <CheckRow label={hwLabelOf(n.value)} checked={parentOn} count={pc} disabled={pc === 0} onChange={() => set({ hw: toggleHw(state.hw, n).join(",") })} />
            )}
            {(kids.length > 1 ? kids : []).map((k) => {
              const on = parentOn || state.hw.includes(k);
              const kc = count("hw", (r) => r.hardware.hardware_class === k);
              return <CheckRow key={k} nested label={hwLabelOf(k)} checked={on} count={kc} disabled={kc === 0} onChange={() => set({ hw: toggleHw(state.hw, n, k).join(",") })} />;
            })}
          </div>
        );
      })}
    </fieldset>
  );
}
