"use client";

import { rankWithTies } from "@/lib/stats";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { FAMILIES, HARDWARE, engineLabel, hardwareLabel } from "@/lib/hardware";
import { LEVELS, isRanked } from "@/lib/levels";
import { modelName, num, recipeLabel } from "@/lib/format";
import type { HardwareClass, Level, Run } from "@/lib/types";
import { Badge } from "./Badge";
import { FrontierChart } from "./FrontierChart";
import { Icon } from "./Icon";
import { ModelLabel } from "./ModelLabel";
import { RelativeTime } from "./Podium";
import { ReceiptDrawer } from "./ReceiptDrawer";

type Key = "q" | "hw" | "engine" | "quant" | "cert" | "sort" | "dir" | "view";
type State = { q: string; hw: string[]; engine: string[]; quant: string[]; cert: string; sort: SortKey; dir: "asc" | "desc"; view: "table" | "chart" };
type SetFn = (patch: Partial<Record<Key, string>>) => void;
type SortKey = "c4" | "c1" | "quality" | "ttft";
type HwNode = { value: string; children?: string[] };
type MetricField = "c4_agg_toks" | "c1_draftable_toks" | "quality_score" | "c1_adversarial_toks" | "c8_agg_toks" | "ttft_ms_p50";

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

const SORTS: { key: SortKey; label: string; short: string; unit: string; field: MetricField; best: "asc" | "desc"; tip: string }[] = [
  { key: "c1", label: "C1 tok/s", short: "C1", unit: "tok/s", field: "c1_draftable_toks", best: "desc", tip: "C1: single-user speed on the draftable workload (text that speculative decoding can guess), tokens per second, higher is better. See C1 adversarial for the hard case" },
  { key: "c4", label: "C4 tok/s", short: "C4", unit: "tok/s", field: "c4_agg_toks", best: "desc", tip: "C4: total speed with 4 users at once, tokens per second, higher is better" },
  { key: "ttft", label: "TTFT ms", short: "TTFT", unit: "ms", field: "ttft_ms_p50", best: "asc", tip: "TTFT: time to first token, median, milliseconds, lower is better" },
  { key: "quality", label: "Tool-Eval", short: "Tool-Eval", unit: "pts", field: "quality_score", best: "desc", tip: "Tool-Eval (self-reported): tool-eval-bench Hard Mode score from the submitter's own bundle, not re-run by us, higher is better" },
];

const EXTRA: { label: string; field: MetricField; tip: string }[] = [
  { label: "C1 adversarial", field: "c1_adversarial_toks", tip: "C1 adversarial: single-user speed on text that defeats speculative decoding, higher is better" },
  { label: "C8 tok/s", field: "c8_agg_toks", tip: "C8: total speed with 8 users at once, tokens per second, higher is better" },
];

const DEFAULTS: Record<Key, string> = { q: "", hw: "", engine: "", quant: "", cert: "valid", sort: "c1", dir: "desc", view: "table" };

function readState(): State {
  const p = new URLSearchParams(window.location.search);
  const list = (k: string) => (p.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  let hw = list("hw");
  if (!hw.length && p.get("rig")) hw = [p.get("rig") as string];
  if (!hw.length && p.get("family")) hw = [p.get("family") === "rtx-pro" ? "rtx-pro-blackwell" : (p.get("family") as string)];
  const sort = (SORTS.find((s) => s.key === p.get("sort"))?.key ?? "c1") as SortKey;
  const dir = p.get("dir") === "asc" ? "asc" : p.get("dir") === "desc" ? "desc" : SORTS.find((s) => s.key === sort)!.best;
  const cert = CERTS.some((c) => c.value === p.get("cert")) ? (p.get("cert") as string) : "valid";
  const view = p.get("view") === "chart" ? "chart" : "table";
  return { q: p.get("q") ?? "", hw, engine: list("engine"), quant: list("quant"), cert, sort, dir, view };
}

/** URL is the source of truth. history.replaceState only, so nothing remounts and focus stays on the control. */
function writeUrl(patch: Partial<Record<Key, string>>) {
  const p = new URLSearchParams(window.location.search);
  p.delete("rig");
  p.delete("family");
  for (const [k, v] of Object.entries(patch)) {
    if (!v || v === DEFAULTS[k as Key]) p.delete(k);
    else p.set(k, v);
  }
  const qs = p.toString();
  window.history.replaceState(window.history.state, "", qs ? window.location.pathname + "?" + qs : window.location.pathname);
}

const family = (cls: string) => HARDWARE[cls as HardwareClass]?.family ?? cls;

function hwMatches(cls: string, sel: string[]) {
  return !sel.length || sel.includes(cls) || sel.includes(family(cls));
}

function matches(r: Run, s: State, skip?: "hw" | "engine" | "quant") {
  if (skip !== "hw" && !hwMatches(r.hardware.hardware_class, s.hw)) return false;
  if (skip !== "engine" && s.engine.length && !s.engine.includes(r.software.engine)) return false;
  if (skip !== "quant" && s.quant.length && !s.quant.includes(r.quant)) return false;
  if (LEVELS[r.cert_level].tier < (LEVELS[s.cert as Level]?.tier ?? 1)) return false;
  if (s.q.trim()) {
    const hay = [modelName(r), r.model_repo, hardwareLabel(r.hardware.hardware_class), engineLabel(r.software.engine, r.software.engine_version), r.quant, recipeLabel(r.recipe_url)].join(" ").toLowerCase();
    if (!hay.includes(s.q.trim().toLowerCase())) return false;
  }
  return true;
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

const sortOptions = SORTS.flatMap((s) => [
  { value: s.key + ":" + s.best, label: "Sort by " + s.label + (s.best === "desc" ? ", high to low" : ", low to high") },
  { value: s.key + ":" + (s.best === "desc" ? "asc" : "desc"), label: "Sort by " + s.label + (s.best === "desc" ? ", low to high" : ", high to low") },
]);

/** A native select (full labels for assistive tech) under a short visible face: icon, "C1 tok/s" and an arrow. */
function SortControl({ className, state, set, id }: { className?: string; state: State; set: SetFn; id?: string }) {
  const def = SORTS.find((s) => s.key === state.sort)!;
  return (
    <div className={"sort-ctl " + (className ?? "")}>
      <span className="sort-face" aria-hidden="true">
        <Icon name="arrow-down-wide-narrow" className={state.dir === "asc" ? "-scale-y-100" : ""} />
        <span className="sort-face-text">
          {def.short}
          <span className="sort-unit"> {def.unit}</span> {state.dir === "asc" ? "\u2191" : "\u2193"}
        </span>
        <Icon name="chevron-down" className="ml-auto" />
      </span>
      <select
        id={id}
        aria-label="Sort runs"
        value={state.sort + ":" + state.dir}
        onChange={(e) => {
          const [sort, dir] = e.target.value.split(":");
          set({ sort, dir });
        }}
      >
        {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Tip({ text, label }: { text: string; label: string }) {
  const id = useId();
  return (
    <span className="tip">
      <button type="button" className="tip-btn" aria-label={"About " + label} aria-describedby={id}>
        <Icon name="info" size={14} />
      </button>
      <span role="tooltip" id={id} className="tip-body">{text}</span>
    </span>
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
      {SORTS.map((s) => <col key={s.key} className="c-metric" />)}
      {moreMetrics ? EXTRA.map((x) => <col key={x.field} className="c-extra" />) : null}
      <col className="c-compare" />
    </colgroup>
  );
}

function HeadRow({ moreMetrics, state, onSort, clone = false }: { moreMetrics: boolean; state: State; onSort: (k: SortKey) => void; clone?: boolean }) {
  return (
    <tr>
      <th scope="col" className={"th pin-1 w-14" + (clone ? " clone-pin" : "")}>Rank</th>
      <th scope="col" className={"th pin-2" + (clone ? " clone-pin" : "")}>Model <span className="sr-only">(declared by the submitter)</span></th>
      <th scope="col" className={"th pin-3" + (clone ? " clone-pin" : "")}>Cert</th>
      <th scope="col" className="th">Hardware</th>
      <th scope="col" className="th col-wide">Engine</th>
      {SORTS.map((s) => <SortHeader key={s.key} k={s.key} label={s.label} tip={s.tip} state={state} onSort={onSort} clone={clone} />)}
      {moreMetrics ? EXTRA.map((x) => (
        <th key={x.field} scope="col" className="th th-metric text-right">
          <span className="inline-flex items-center justify-end gap-1">
            {x.label}
            {clone ? <Tip text={x.tip} label={x.label} /> : <span className="tip-spacer" aria-hidden="true" />}
          </span>
        </th>
      )) : null}
      <th scope="col" className="th"><span className="sr-only">Actions</span></th>
    </tr>
  );
}

function SortHeader({ k, label, tip, state, onSort, clone = false }: { k: SortKey; label: string; tip: string; state: State; onSort: (k: SortKey) => void; clone?: boolean }) {
  return (
    <th scope="col" aria-sort={state.sort === k ? (state.dir === "asc" ? "ascending" : "descending") : "none"} className="th th-metric text-right">
      <span className="inline-flex items-center justify-end gap-1">
        <button type="button" tabIndex={clone ? -1 : undefined} className="sort-btn" data-sorted={state.sort === k} onClick={() => onSort(k)}>
          {label}
          <Icon name={state.sort === k && state.dir === "asc" ? "chevron-up" : "chevron-down"} className={state.sort === k ? "" : "opacity-40"} />
        </button>
        {clone ? <Tip text={tip} label={label} /> : <span className="tip-spacer" aria-hidden="true" />}
      </span>
    </th>
  );
}

type MedalPlace = 1 | 2 | 3 | null;
const PLACE_WORDS = ["1st", "2nd", "3rd"];

/** Rank column only: gold, silver and bronze outlines on the top 3. */
function Medal({ m, children }: { m: MedalPlace; children: React.ReactNode }) {
  if (!m) return <>{children}</>;
  return <span className={"medal medal-" + m}>{children}<span className="sr-only">{" (" + PLACE_WORDS[m - 1] + " on this sort)"}</span></span>;
}

/** Every other metric column: a small gold crown on the single best value. */
function Best({ on, children }: { on: boolean; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  return <span className="best"><Icon name="crown" size={12} className="best-icon" />{children}<span className="sr-only"> (best in this column)</span></span>;
}

function Value({ v, digits = 0 }: { v: number | null | undefined; digits?: number }) {
  const s = num(v, digits);
  return s === null ? <span className="text-muted">not recorded</span> : <>{s}</>;
}

export function Leaderboard({ runs, submittedCount = 0, datasetBase }: { runs: Run[]; submittedCount?: number; datasetBase: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ q: "", hw: [], engine: [], quant: [], cert: "valid", sort: "c1", dir: "desc", view: "table" });
  const pool = useMemo(() => runs.filter((r) => isRanked(r.cert_level)), [runs]);
  const [qInput, setQInput] = useState("");
  const [sheet, setSheet] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreMetrics, setMoreMetrics] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [inspected, setInspected] = useState<Run | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const mSearchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const headInnerRef = useRef<HTMLDivElement>(null);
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
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [moreMetrics, state]);

  // Sticky header clone: copy widths from the real table and follow its horizontal scroll.
  useEffect(() => {
    const scroller = scrollRef.current;
    const table = tableRef.current;
    const inner = headInnerRef.current;
    if (!scroller || !table || !inner || !headRef.current) return;
    const cloneTable = inner.querySelector("table");
    const source = [...table.querySelectorAll<HTMLElement>("thead th")];
    const target = [...inner.querySelectorAll<HTMLElement>("thead th")];
    // Columns never get narrower while you filter at one width, so cells don't slide sideways.
    const lockKey = window.innerWidth + ":" + moreMetrics;
    if (table.dataset.lock !== lockKey) {
      source.forEach((th) => (th.style.minWidth = ""));
      table.dataset.lock = lockKey;
    }
    const syncWidths = () => {
      source.forEach((th) => {
        const w = th.getBoundingClientRect().width;
        if (w > (parseFloat(th.style.minWidth) || 0)) th.style.minWidth = w + "px";
      });
      source.forEach((th, i) => {
        const w = th.getBoundingClientRect().width + "px";
        if (target[i]) {
          target[i].style.width = w;
          target[i].style.minWidth = w;
          target[i].style.maxWidth = w;
        }
      });
      if (cloneTable) cloneTable.style.width = table.getBoundingClientRect().width + "px";
      const p1 = table.querySelector<HTMLElement>("tbody .pin-1");
      const p2 = table.querySelector<HTMLElement>("tbody .pin-2");
      if (p1 && p2) document.documentElement.style.setProperty("--pin-3-left", p1.getBoundingClientRect().width + p2.getBoundingClientRect().width + "px");
    };
    const syncX = () => {
      const x = scroller.scrollLeft;
      inner.style.transform = "translateX(" + -x + "px)";
      inner.querySelectorAll<HTMLElement>(".clone-pin").forEach((c) => {
        c.style.transform = "translateX(" + x + "px)";
      });
    };
    const all = () => {
      syncWidths();
      syncX();
    };
    all();
    scroller.addEventListener("scroll", syncX, { passive: true });
    const ro = new ResizeObserver(all);
    ro.observe(table);
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", syncX);
      ro.disconnect();
    };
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

  const sortDef = SORTS.find((s) => s.key === state.sort)!;
  const rows = pool
    .filter((r) => matches(r, state))
    .sort((a, b) => {
      // Ranked runs always sort ahead of unreviewed Submitted runs.
      const ar = isRanked(a.cert_level) ? 0 : 1;
      const br = isRanked(b.cert_level) ? 0 : 1;
      if (ar !== br) return ar - br;
      const av = a.metrics[sortDef.field] as number | null | undefined;
      const bv = b.metrics[sortDef.field] as number | null | undefined;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return state.dir === "asc" ? av - bv : bv - av;
    });

  const filterCount = (state.hw.length ? 1 : 0) + (state.engine.length ? 1 : 0) + (state.quant.length ? 1 : 0) + (state.cert !== "valid" ? 1 : 0);
  const activeCount = filterCount + (state.q.trim() ? 1 : 0);
  const hwSummary = summary(state.hw.map(hwLabelOf));
  const engineSummary = summary(state.engine.map((e) => engineLabel(e)));
  const quantSummary = summary(state.quant);
  const certSummary = { value: CERTS.find((c) => c.value === state.cert)!.short, active: state.cert !== "valid" };
  const countText = rows.length === 1 ? "1 run" : rows.length + " runs";

  function clearAll() {
    set({ q: "", hw: "", engine: "", quant: "", cert: "" });
    setQInput("");
  }

  const better = (f: MetricField): "asc" | "desc" => (f === "ttft_ms_p50" ? "asc" : "desc");
  const rankedRows = useMemo(() => rows.filter((r) => isRanked(r.cert_level)), [rows]);
  const rankMap = useMemo(() => {
    const computed = rankWithTies(rankedRows, sortDef.field);
    const m = new Map<string, { rank: number; tied: boolean }>();
    rankedRows.forEach((r, i) => m.set(r.run_id, computed[i]));
    return m;
  }, [rankedRows, sortDef.field]);

  // Top 3 places on the column that decides rank (ranked runs only).
  const placeOf = useMemo(() => {
    const m = new Map<string, MedalPlace>();
    const vals = [...new Set(rankedRows.map((r) => r.metrics[sortDef.field]).filter((v): v is number => typeof v === "number"))].sort((a, b) => (sortDef.best === "asc" ? a - b : b - a));
    for (const r of rankedRows) {
      const v = r.metrics[sortDef.field];
      const i = typeof v === "number" ? vals.indexOf(v) : -1;
      m.set(r.run_id, i >= 0 && i < 3 ? ((i + 1) as MedalPlace) : null);
    }
    return m;
  }, [rankedRows, sortDef]);
  // Single best value in every other column (ranked runs only).
  const bestOf = useMemo(() => {
    const out = new Map<MetricField, number | null>();
    for (const f of [...SORTS.map((s) => s.field), ...EXTRA.map((x) => x.field)]) {
      const vals = rankedRows.map((r) => r.metrics[f]).filter((v): v is number => typeof v === "number");
      out.set(f, vals.length > 1 ? (better(f) === "asc" ? Math.min(...vals) : Math.max(...vals)) : null);
    }
    return out;
  }, [rankedRows]);
  const cell = (r: Run, f: MetricField, digits = 0) => {
    const v = r.metrics[f];
    if (!isRanked(r.cert_level)) return <Value v={v} digits={digits} />;
    if (f === sortDef.field) return <Medal m={placeOf.get(r.run_id) ?? null}><Value v={v} digits={digits} /></Medal>;
    return <Best on={typeof v === "number" && bestOf.get(f) === v}><Value v={v} digits={digits} /></Best>;
  };

  const newest = rows.length ? [...rows].sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())[0] : null;
  const rigCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of pool) c.set(r.hardware.hardware_class, (c.get(r.hardware.hardware_class) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || hardwareLabel(a[0]).localeCompare(hardwareLabel(b[0]))).slice(0, 6);
  }, [pool]);

  function sortBy(key: SortKey) {
    const def = SORTS.find((s) => s.key === key)!;
    const dir = state.sort === key ? (state.dir === "desc" ? "asc" : "desc") : def.best;
    set({ sort: key, dir });
  }

  return (
    <div className="results">
      <div ref={sentinelRef} className="h-px" aria-hidden="true" />
      <div ref={filterRef} className="filterbar">
        <div className="fbar-d">
          <div className="search fbar-search">
            <Icon name="search" />
            <input ref={searchRef} type="search" aria-label="Search model or rig" placeholder="Search model or rig" value={qInput} onChange={(e) => onSearch(e.target.value)} />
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
          <Dropdown name="Cert" value={certSummary.value} active={certSummary.active} wide>
            <FilterGroups part="cert" runs={pool} state={state} set={set} />
          </Dropdown>
          <button type="button" className="btn-ghost clear-slot" style={{ visibility: activeCount ? "visible" : "hidden" }} onClick={clearAll}>Clear all</button>
          <SortControl className="sort-d" state={state} set={set} />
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
              <SortControl className="sort-m" state={state} set={set} />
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
              <span>In review</span>
              <span className="quickpick-count">{submittedCount}</span>
            </Link>
          ) : null}

          <div className="inline-flex" role="group" aria-label="Leaderboard view">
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
              {(["hw", "engine", "quant", "cert"] as const).map((part) => (
                <section key={part} className="border-b border-line py-3" aria-label={part === "hw" ? "Hardware" : part === "engine" ? "Engine" : part === "quant" ? "Quant" : "Certification"}>
                  <h3 className="mb-1 text-sm font-semibold text-muted">{part === "hw" ? "Hardware" : part === "engine" ? "Engine" : part === "quant" ? "Quant" : "Certification"}</h3>
                  <FilterGroups part={part} runs={pool} state={state} set={set} inSheet />
                </section>
              ))}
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
                  {submittedCount} {submittedCount === 1 ? "submission" : "submissions"} waiting review
                </Link>
              ) : null}
            </div>
          </div>
        ) : state.view === "chart" ? (
          <FrontierChart runs={rows} onInspect={setInspected} />
        ) : (
          <>
            <div className="lg:hidden">
              <ol className="space-y-3" aria-label="Runs">
                {rows.map((r) => {
                  const rk = rankMap.get(r.run_id);
                  return (
                    <li key={r.run_id} className={"lb-row hw-" + r.hardware.hardware_class + " rounded-xl border border-line bg-panel p-4"}>
                      <div className="flex items-start justify-between gap-3">
                        <span className="rank-cell num font-mono text-xl font-bold text-muted">
                          {rk ? <RankMark rank={rk.rank} tied={rk.tied} lg /> : <span aria-label="Unranked">—</span>}
                        </span>
                        <Badge level={r.cert_level} />
                      </div>
                      <Link href={"/run/" + encodeURIComponent(r.run_id)} title={r.model_repo} className="row-link mt-2 block text-base font-semibold text-ink"><ModelLabel repo={r.model_repo} stacked /></Link>
                      <p className="text-sm text-muted">{hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)} · {engineLabel(r.software.engine, r.software.engine_version)} · {r.quant}</p>
                      <dl className="num mt-3 grid grid-cols-2 gap-2 text-center">
                        {SORTS.map((s) => (
                          <div key={s.key} className="rounded-lg bg-panel2 p-2">
                            <dt className="text-xs text-muted">{s.label}</dt>
                            <dd className={"font-mono text-base" + (s.key === state.sort ? " font-bold" : "")}>{cell(r, s.field, s.key === "quality" ? 1 : 0)}</dd>
                          </div>
                        ))}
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
              <div ref={headRef} className="head-stick" data-overflow={overflow}>
                <div ref={headInnerRef}>
                  <table className={"lb-table w-full border-collapse" + (moreMetrics ? " lb-dense" : "")}>
                    <Cols moreMetrics={moreMetrics} />
                    <thead>
                      <HeadRow clone moreMetrics={moreMetrics} state={state} onSort={sortBy} />
                    </thead>
                  </table>
                </div>
              </div>
              {overflow && <span className="scroll-chevron" aria-hidden="true"><Icon name="chevron-right" /></span>}
              <div ref={scrollRef} className="table-scroll" data-overflow={overflow} role="region" aria-labelledby={tableId} tabIndex={overflow ? 0 : undefined}>
                <table ref={tableRef} className={"lb-table w-full border-collapse" + (moreMetrics ? " lb-dense" : "")}>
                  <Cols moreMetrics={moreMetrics} />
                  <caption id={tableId} className="sr-only">{countText}, ranked by {sortDef.label}, {state.dir === "asc" ? "low to high" : "high to low"}</caption>
                  <thead className="sr-only-head" aria-hidden="true">
                    <HeadRow moreMetrics={moreMetrics} state={state} onSort={sortBy} />
                  </thead>
                  <tbody className="num">
                    {rows.map((r) => {
                      const rk = rankMap.get(r.run_id);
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
                            {r.recipe_url ? (
                              <a
                                href={r.recipe_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={"Recipe: " + r.recipe_url}
                                className="relative z-10 mt-1 inline-flex max-w-full items-center gap-1 rounded bg-gold/10 px-1.5 py-0.5 font-mono text-xs font-medium text-gold hover:underline"
                              >
                                <Icon name="folder-git-2" size={12} className="shrink-0" />
                                <span className="truncate">{recipeLabel(r.recipe_url)}</span>
                              </a>
                            ) : null}
                            <span className="fold-sub">{engineLabel(r.software.engine, r.software.engine_version)} · {r.quant}</span>
                          </th>
                          <td className="td pin-3"><Badge level={r.cert_level} /></td>
                          <td className="td">{hardwareLabel(r.hardware.hardware_class, r.hardware.gpus)}</td>
                          <td className="td col-wide whitespace-normal">
                            <span className="block font-medium text-ink">{engineLabel(r.software.engine, r.software.engine_version)}</span>
                            <span className="block font-mono text-xs text-muted">{r.quant}</span>
                          </td>
                          {SORTS.map((s) => (
                            <td key={s.key} className={"td text-right font-mono" + (s.key === state.sort ? " font-semibold" : "")}>{cell(r, s.field, s.key === "quality" ? 1 : 0)}</td>
                          ))}
                          {moreMetrics ? EXTRA.map((x) => <td key={x.field} className="td text-right font-mono">{cell(r, x.field)}</td>) : null}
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
                {moreMetrics ? "Hide 2 metrics" : "+2 metrics"}
                <span className="sr-only">: C1 adversarial and C8</span>
              </button>
              <p className="mt-3 text-sm text-muted">Model, hardware, engine and quant are declared by the submitter, and Tool-Eval is self-reported. A rank marked = is a tie: the gap is smaller than the runs&apos; own repeat spread.</p>
            </div>
          </>
        )}
      </div>
      <ReceiptDrawer run={inspected} datasetBase={datasetBase} onClose={() => setInspected(null)} />
    </div>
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

function FilterGroups({ part, runs, state, set, inSheet = false }: { part: "hw" | "engine" | "quant" | "cert"; runs: Run[]; state: State; set: SetFn; inSheet?: boolean }) {
  const id = useId();
  const count = (skip: "hw" | "engine" | "quant", pred: (r: Run) => boolean) => runs.filter((r) => matches(r, state, skip) && pred(r)).length;
  if (part === "hw") return <HardwareList runs={runs} state={state} set={set} count={count} inSheet={inSheet} />;
  if (part === "engine" || part === "quant") {
    const key = part === "engine" ? "engine" : "quant";
    const get = (r: Run) => (key === "engine" ? r.software.engine : r.quant);
    const values = [...new Set(runs.map(get))].sort();
    const sel = state[key];
    return (
      <fieldset>
        <legend className="sr-only">{key === "engine" ? "Engine" : "Quant"}</legend>
        {values.map((v) => {
          const c = count(key, (r) => get(r) === v);
          return <CheckRow key={v} label={key === "engine" ? engineLabel(v) : v} checked={sel.includes(v)} count={c} disabled={c === 0} onChange={() => set({ [key]: toggleIn(sel, v).join(",") })} />;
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
