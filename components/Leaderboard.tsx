"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { HARDWARE, engineLabel, hardwareLabel } from "@/lib/hardware";
import { LEVELS, isRanked } from "@/lib/levels";
import { modelName, num } from "@/lib/format";
import type { HardwareClass, Level, Run } from "@/lib/types";
import { Badge, ExampleTag } from "./Badge";
import { Icon } from "./Icon";
import { Podium } from "./Podium";

type Key = "q" | "hw" | "engine" | "quant" | "cert" | "sort" | "dir";
type State = { q: string; hw: string[]; engine: string[]; quant: string[]; cert: string; sort: SortKey; dir: "asc" | "desc" };
type SetFn = (patch: Partial<Record<Key, string>>) => void;
type SortKey = "c4" | "c1" | "quality" | "ttft";
type HwNode = { value: string; label: string; children?: { value: string; label: string }[] };

const HW_TREE: HwNode[] = [
  { value: "spark", label: "DGX Spark", children: [
    { value: "spark-1x", label: "Spark x1" },
    { value: "spark-2x", label: "Spark x2" },
    { value: "spark-3x", label: "Spark x3" },
    { value: "spark-4x", label: "Spark x4" },
  ] },
  { value: "rtx-3090", label: "3090" },
  { value: "rtx-4090", label: "4090" },
  { value: "rtx-5090", label: "5090" },
  { value: "rtx-pro-blackwell", label: "Blackwell" },
  { value: "mac", label: "Mac", children: [
    { value: "mac-m3-max", label: "Mac M3 Max" },
    { value: "mac-m4-max", label: "Mac M4 Max" },
    { value: "mac-m3-ultra", label: "Mac M3 Ultra" },
    { value: "mac-m4-pro", label: "Mac M4 Pro" },
  ] },
];

const CERTS = [
  { value: "valid", label: "Harness-valid and up" },
  { value: "verified", label: "Verified and up" },
  { value: "reference", label: "Reference only" },
];

const SORTS: { key: SortKey; label: string; field: keyof Run["metrics"]; best: "asc" | "desc" }[] = [
  { key: "c4", label: "C4 tok/s", field: "c4_agg_toks", best: "desc" },
  { key: "c1", label: "C1 tok/s", field: "c1_draftable_toks", best: "desc" },
  { key: "quality", label: "Quality", field: "quality_score", best: "desc" },
  { key: "ttft", label: "TTFT ms", field: "ttft_ms_p50", best: "asc" },
];

const DEFAULTS: Record<Key, string> = { q: "", hw: "", engine: "", quant: "", cert: "valid", sort: "c1", dir: "desc" };

function readState(): State {
  const p = new URLSearchParams(window.location.search);
  const list = (k: string) => (p.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  let hw = list("hw");
  if (!hw.length && p.get("rig")) hw = [p.get("rig") as string];
  if (!hw.length && p.get("family")) hw = [p.get("family") === "rtx-pro" ? "rtx-pro-blackwell" : (p.get("family") as string)];
  const sort = (SORTS.find((s) => s.key === p.get("sort"))?.key ?? "c1") as SortKey;
  const dir = p.get("dir") === "asc" ? "asc" : p.get("dir") === "desc" ? "desc" : SORTS.find((s) => s.key === sort)!.best;
  const cert = CERTS.some((c) => c.value === p.get("cert")) ? (p.get("cert") as string) : "valid";
  return { q: p.get("q") ?? "", hw, engine: list("engine"), quant: list("quant"), cert, sort, dir };
}

function writeUrl(patch: Partial<Record<Key, string>>, pathname: string, router: ReturnType<typeof useRouter>) {
  const p = new URLSearchParams(window.location.search);
  p.delete("rig");
  p.delete("family");
  for (const [k, v] of Object.entries(patch)) {
    if (!v || v === DEFAULTS[k as Key]) p.delete(k);
    else p.set(k, v);
  }
  const qs = p.toString();
  const url = qs ? pathname + "?" + qs : pathname;
  window.history.replaceState(null, "", url);
  router.replace(url, { scroll: false });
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
    const hay = [modelName(r), r.model_repo, hardwareLabel(r.hardware.hardware_class), engineLabel(r.software.engine), r.quant].join(" ").toLowerCase();
    if (!hay.includes(s.q.trim().toLowerCase())) return false;
  }
  return true;
}

function hwLabelOf(v: string) {
  for (const n of HW_TREE) {
    if (n.value === v) return n.label;
    const c = n.children?.find((c) => c.value === v);
    if (c) return c.label;
  }
  return v;
}

function summary(name: string, labels: string[]) {
  if (!labels.length) return { label: name + ":", value: "Any", active: false };
  return { label: name + ":", value: labels.length === 1 ? labels[0] : labels[0] + " +" + (labels.length - 1), active: true };
}

function toggleIn(list: string[], v: string) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function toggleHw(sel: string[], node: HwNode, child?: string) {
  const kids = node.children?.map((c) => c.value) ?? [];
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

function Dropdown({ name, value, active, children, open: openProp, onOpenChange }: { name: string; value: string; active: boolean; children: React.ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void }) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const setOpen = (o: boolean) => {
    setInnerOpen(o);
    onOpenChange?.(o);
  };
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useMemo(() => () => {
    setOpen(false);
    if (wrap.current?.contains(document.activeElement) && document.activeElement !== trigger.current) trigger.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onOpenChange]);
  useOutside(open, wrap, close);

  useEffect(() => {
    if (open) wrap.current?.querySelector<HTMLElement>(".popover input")?.focus();
  }, [open]);

  return (
    <div ref={wrap} className="relative">
      <button
        ref={trigger}
        type="button"
        className="ctl"
        data-active={active}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="ctl-label">{name}:</span>
        <span>{value}</span>
        <Icon name="chevron-down" className={open ? "rotate-180" : ""} />
      </button>
      {open ? (
        <div id={id} role="dialog" aria-label={name + " filter"} className="popover">
          {children}
          <div className="mt-1 flex justify-end border-t border-line pt-1">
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
    <label className="opt font-medium" aria-disabled={count === 0 && !checked && !mixed ? "true" : undefined}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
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
  { value: s.key + ":desc", label: "Sort: " + s.label + ", high to low" },
  { value: s.key + ":asc", label: "Sort: " + s.label + ", low to high" },
]);

function SortSelect({ className, state, set }: { className?: string; state: State; set: SetFn }) {
  return (
  <select
    aria-label="Sort runs"
    className={"sort-select " + (className ?? "")}
    value={state.sort + ":" + state.dir}
    onChange={(e) => {
      const [sort, dir] = e.target.value.split(":");
      set({ sort, dir });
    }}
  >
    {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
  );
}


function HeadRow({ moreMetrics, state, onSort, clone = false }: { moreMetrics: boolean; state: State; onSort: (k: SortKey) => void; clone?: boolean }) {
  return (
                  <tr>
    <th scope="col" className={"th pin-1 w-14" + (clone ? " clone-pin" : "")}>Rank</th>
    <th scope="col" className={"th pin-2" + (clone ? " clone-pin" : "")}>Model</th>
    <th scope="col" className={"th pin-3" + (clone ? " clone-pin" : "")}>Cert</th>
    <th scope="col" className="th">Hardware</th>
    <th scope="col" className="th">Engine</th>
    <SortHeader k="c1" label="C1 tok/s" state={state} onSort={onSort} clone={clone} />
    <SortHeader k="c4" label="C4 tok/s" state={state} onSort={onSort} clone={clone} />
    <SortHeader k="ttft" label="TTFT ms" state={state} onSort={onSort} clone={clone} />
    <SortHeader k="quality" label="Quality" state={state} onSort={onSort} clone={clone} />
    {moreMetrics ? <th scope="col" className="th text-right">C1 adversarial</th> : null}
    {moreMetrics ? <th scope="col" className="th text-right">C8 tok/s</th> : null}
    <th scope="col" className="th"><span className="sr-only">Compare</span></th>
                  </tr>
  );
}

function SortHeader({ k, label, className, state, onSort, clone = false }: { k: SortKey; label: string; className?: string; state: State; onSort: (k: SortKey) => void; clone?: boolean }) {
  return (
  <th scope="col" aria-sort={state.sort === k ? (state.dir === "asc" ? "ascending" : "descending") : "none"} className={"th text-right " + (className ?? "")}>
    <button type="button" tabIndex={clone ? -1 : undefined} className="sort-btn" data-sorted={state.sort === k} onClick={() => onSort(k)}>
      {label}
      <Icon name={state.sort === k && state.dir === "asc" ? "chevron-up" : "chevron-down"} className={state.sort === k ? "" : "opacity-40"} />
    </button>
  </th>
  );
}


type MedalPlace = 1 | 2 | 3 | null;
function Medal({ m, children }: { m: MedalPlace; children: React.ReactNode }) {
  if (!m) return <>{children}</>;
  return <span className={"medal medal-" + m}>{children}<span className="sr-only">{" (" + ["best", "2nd best", "3rd best"][m - 1] + " in this column)"}</span></span>;
}

function Value({ v, digits = 0 }: { v: number | null | undefined; digits?: number }) {
  const s = num(v, digits);
  return s === null ? <span className="text-muted"><span aria-hidden="true">not recorded</span></span> : <>{s}</>;
}

export function Leaderboard({ runs }: { runs: Run[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const ranked = useMemo(() => runs.filter((r) => isRanked(r.cert_level)), [runs]);
  const [state, setState] = useState<State>({ q: "", hw: [], engine: [], quant: [], cert: "valid", sort: "c1", dir: "desc" });
  const [qInput, setQInput] = useState("");
  const [sheet, setSheet] = useState(false);
  const [moreMetrics, setMoreMetrics] = useState(false);
  const [hwOpen, setHwOpen] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const headInnerRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const podiumSlotRef = useRef<HTMLDivElement>(null);
  const tableSlotRef = useRef<HTMLDivElement>(null);

  // Reserve the tallest height each slot has had, so filtering never shrinks the page.
  useEffect(() => {
    const slots = [podiumSlotRef.current, tableSlotRef.current].filter((e): e is HTMLDivElement => !!e);
    const lock = () => {
      for (const el of slots) {
        const prev = parseFloat(el.style.minHeight) || 0;
        el.style.minHeight = "0px";
        const h = el.getBoundingClientRect().height;
        el.style.minHeight = Math.max(prev, h) + "px";
      }
    };
    lock();
    const onResize = () => {
      for (const el of slots) el.style.minHeight = "";
      lock();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });
  const sheetRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const touchY = useRef<number | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sheetTitleId = useId();
  const tableId = useId();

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

  const set = (patch: Partial<Record<Key, string>>) => {
    writeUrl(patch, pathname, router);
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
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);


  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [moreMetrics, state]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const table = tableRef.current;
    const head = headRef.current;
    const inner = headInnerRef.current;
    if (!scroller || !table || !head || !inner) return;
    const cloneTable = inner.querySelector("table");
    const source = [...table.querySelectorAll<HTMLElement>("thead th")];
    const target = [...inner.querySelectorAll<HTMLElement>("thead th")];
    const syncWidths = () => {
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
      if (p1 && p2) {
        const left = p1.getBoundingClientRect().width + p2.getBoundingClientRect().width;
        document.documentElement.style.setProperty("--pin-3-left", left + "px");
      }
    };
    const syncX = () => {
      const x = scroller.scrollLeft;
      inner.style.transform = "translateX(" + -x + "px)";
      inner.querySelectorAll<HTMLElement>(".clone-pin").forEach((c) => {
        c.style.transform = "translateX(" + x + "px)";
      });
    };
    const syncHeights = () => {
      const f = filterRef.current;
      if (f) document.documentElement.style.setProperty("--filterbar-h", f.offsetHeight + "px");
    };
    const all = () => {
      syncHeights();
      syncWidths();
      syncX();
    };
    all();
    scroller.addEventListener("scroll", syncX, { passive: true });
    const ro = new ResizeObserver(all);
    ro.observe(table);
    ro.observe(scroller);
    if (filterRef.current) ro.observe(filterRef.current);
    const header = document.querySelector(".site-header");
    if (header) ro.observe(header);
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
  const rows = ranked
    .filter((r) => matches(r, state))
    .sort((a, b) => {
      const av = a.metrics[sortDef.field] as number | null | undefined;
      const bv = b.metrics[sortDef.field] as number | null | undefined;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return state.dir === "asc" ? av - bv : bv - av;
    });

  const activeCount = (state.hw.length ? 1 : 0) + (state.engine.length ? 1 : 0) + (state.quant.length ? 1 : 0) + (state.cert !== "valid" ? 1 : 0) + (state.q.trim() ? 1 : 0);
  const hwSummary = summary("Hardware", state.hw.map(hwLabelOf));
  const engineSummary = summary("Engine", state.engine.map(engineLabel));
  const quantSummary = summary("Quant", state.quant);
  const certSummary = { value: state.cert === "valid" ? "Any" : CERTS.find((c) => c.value === state.cert)!.label, active: state.cert !== "valid" };
  const countText = rows.length === 1 ? "1 run" : rows.length + " runs";

  function clearAll() {
    set({ q: "", hw: "", engine: "", quant: "", cert: "" });
    setQInput("");
  }

  type MetricField = "c4_agg_toks" | "c1_draftable_toks" | "quality_score" | "c1_adversarial_toks" | "c8_agg_toks" | "ttft_ms_p50";
  const medalMaps = useMemo(() => {
    const fields: [MetricField, "asc" | "desc"][] = [
      ["c4_agg_toks", "desc"], ["c1_draftable_toks", "desc"], ["quality_score", "desc"],
      ["c1_adversarial_toks", "desc"], ["c8_agg_toks", "desc"], ["ttft_ms_p50", "asc"],
    ];
    const out = new Map<string, Map<string, MedalPlace>>();
    for (const [f, better] of fields) {
      const vals = [...new Set(rows.map((r) => r.metrics[f]).filter((v): v is number => typeof v === "number"))].sort((a, b) => (better === "asc" ? a - b : b - a));
      const m = new Map<string, MedalPlace>();
      for (const r of rows) {
        const v = r.metrics[f];
        const i = typeof v === "number" ? vals.indexOf(v) : -1;
        m.set(r.run_id, i >= 0 && i < 3 ? ((i + 1) as MedalPlace) : null);
      }
      out.set(f, m);
    }
    return out;
  }, [rows]);
  const medal = (r: Run, f: MetricField): MedalPlace => medalMaps.get(f)?.get(r.run_id) ?? null;

  const newest = rows.length ? [...rows].sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())[0] : null;
  const rigCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of ranked) c.set(r.hardware.hardware_class, (c.get(r.hardware.hardware_class) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || hardwareLabel(a[0]).localeCompare(hardwareLabel(b[0]))).slice(0, 5);
  }, [ranked]);

  function sortBy(key: SortKey) {
    const def = SORTS.find((s) => s.key === key)!;
    const dir = state.sort === key ? (state.dir === "desc" ? "asc" : "desc") : def.best;
    set({ sort: key, dir });
  }

  return (
    <div>
      <div ref={podiumSlotRef} className="stable-slot">
      <Podium
        top={rows.slice(0, 3)}
        metricLabel={sortDef.label}
        metricField={sortDef.field}
        digits={state.sort === "quality" ? 1 : 0}
        newest={newest}
        empty={rows.length === 0 ? (activeCount ? "No runs on the podium match these filters." : "No certified runs yet.") : null}
        countUp
      />
      </div>

      <div ref={filterRef} className="filterbar">
        <div className="hidden flex-wrap items-center gap-2 lg:flex">
          <div className="search w-[260px] shrink-0">
            <Icon name="search" />
            <input ref={searchRef} type="search" aria-label="Search model or rig" placeholder="Search model or rig" value={qInput} onChange={(e) => onSearch(e.target.value)} />
            <kbd aria-hidden="true">/</kbd>
          </div>
          <Dropdown name="Hardware" value={hwSummary.value} active={hwSummary.active} open={hwOpen} onOpenChange={setHwOpen}>
            <FilterGroupsPart part="hw" runs={ranked} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Engine" value={engineSummary.value} active={engineSummary.active}>
            <FilterGroupsPart part="engine" runs={ranked} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Quant" value={quantSummary.value} active={quantSummary.active}>
            <FilterGroupsPart part="quant" runs={ranked} state={state} set={set} />
          </Dropdown>
          <Dropdown name="Certification" value={certSummary.value} active={certSummary.active}>
            <FilterGroupsPart part="cert" runs={ranked} state={state} set={set} />
          </Dropdown>
          <div className="ml-auto flex items-center gap-3">
          {activeCount ? <button type="button" className="btn-ghost" onClick={clearAll}>Clear all</button> : null}
            <SortSelect state={state} set={set} />
            <p className="num whitespace-nowrap font-mono text-sm text-muted" aria-live="polite">{countText}</p>
          </div>
        </div>

        <div className="search lg:hidden">
            <Icon name="search" />
            <input type="search" aria-label="Search model or rig" placeholder="Search model or rig" value={qInput} onChange={(e) => onSearch(e.target.value)} />
        </div>
        <div className="mt-2 flex items-center gap-2 lg:hidden">
          <button ref={openerRef} type="button" className="ctl" data-active={activeCount > 0} onClick={() => setSheet(true)} aria-haspopup="dialog">
            <Icon name="sliders" />
            Filters
            {activeCount ? <span className="count-badge">{activeCount}</span> : null}
          </button>
          <SortSelect className="min-w-0 flex-1" state={state} set={set} />
          {activeCount ? <button type="button" className="btn-ghost" onClick={clearAll}>Clear all</button> : null}
          <p className="num whitespace-nowrap font-mono text-sm text-muted" aria-live="polite">{countText}</p>
        </div>

        <div className="quickpicks" role="group" aria-label="Hardware quick picks">
          <button type="button" className="quickpick" aria-pressed={state.hw.length === 0} onClick={() => set({ hw: "" })}>
            All <span className="quickpick-count">{ranked.length}</span>
          </button>
          {rigCounts.map(([cls, n]) => {
            const on = state.hw.length === 1 && state.hw[0] === cls;
            return (
              <button key={cls} type="button" className="quickpick" aria-pressed={on} onClick={() => set({ hw: on ? "" : cls })}>
                {hardwareLabel(cls)} <span className="quickpick-count">{n}</span>
              </button>
            );
          })}
          <button
            type="button"
            className="quickpick quickpick-more"
            onClick={() => {
              if (window.matchMedia("(min-width: 1024px)").matches) setHwOpen(true);
              else setSheet(true);
            }}
          >
            More hardware
            <Icon name="chevron-down" />
          </button>
        </div>
      </div>

      {sheet ? (
        <div className="sheet-backdrop lg:hidden" onClick={closeSheet}>
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={sheetTitleId}
            className="sheet"
            onClick={(e) => e.stopPropagation()}
          >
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
                <h2 id={sheetTitleId} className="text-lg font-semibold">Filters</h2>
                <button type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] hover:bg-panel2" onClick={closeSheet} aria-label="Close filters">
                  <Icon name="x" size={20} />
                </button>
              </div>
            </div>
            <div className="sheet-body">
              {(["hw", "engine", "quant", "cert"] as const).map((part) => (
                <details key={part} className="disclosure border-b border-line py-1" open>
                  <summary>{part === "hw" ? "Hardware" : part === "engine" ? "Engine" : part === "quant" ? "Quant" : "Certification"}</summary>
                  <FilterGroupsPart part={part} runs={ranked} state={state} set={set} />
                </details>
              ))}
            </div>
            <div className="sheet-foot">
              <button type="button" className="btn-ghost" onClick={clearAll}>Clear all</button>
              <button type="button" className="btn-primary ml-auto min-h-12 flex-1" onClick={closeSheet}>Show {countText}</button>
            </div>
          </div>
        </div>
      ) : null}


      <div ref={tableSlotRef} className="stable-slot mt-4 min-h-[320px]">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-8 text-center">
            <p role="status" className="text-lg font-semibold text-ink">No ranked runs match these filters.</p>
            {activeCount ? <button type="button" className="btn-secondary mt-4" onClick={clearAll}>Clear all</button> : null}
          </div>
        ) : (
          <>
            <ol className="space-y-3 lg:hidden" aria-label="Ranked runs">
              {rows.map((r, i) => (
                <li key={r.run_id} className={"lb-row rounded-xl border border-line bg-panel p-4" + (i < 3 ? " place-card-" + (i + 1) : "")}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="num font-mono text-2xl font-bold text-muted" >{i < 3 ? <><span className={"rank-tile rank-tile-lg rank-tile-" + (i + 1)} aria-hidden="true">{i + 1}</span><span className="sr-only">Rank {i + 1}</span></> : i + 1}</span>
                    <Badge level={r.cert_level} />
                  </div>
                  <Link href={"/run/" + encodeURIComponent(r.run_id)} className="row-link mt-2 block text-lg font-semibold text-ink">
                    {modelName(r)}
                  </Link>
                  <p className="text-sm text-muted">
                    {hardwareLabel(r.hardware.hardware_class)} · {engineLabel(r.software.engine)} {r.quant} {r.example ? <ExampleTag /> : null}
                  </p>
                  <dl className="num mt-3 grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">C1 tok/s</dt><dd className="font-mono text-lg font-semibold"><Medal m={medal(r, "c1_draftable_toks")}><Value v={r.metrics.c1_draftable_toks} /></Medal></dd></div>
                    <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">C4 tok/s</dt><dd className="font-mono text-lg"><Medal m={medal(r, "c4_agg_toks")}><Value v={r.metrics.c4_agg_toks} /></Medal></dd></div>
                    <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">TTFT ms</dt><dd className="font-mono text-lg"><Medal m={medal(r, "ttft_ms_p50")}><Value v={r.metrics.ttft_ms_p50} /></Medal></dd></div>
                    <div className="rounded-lg bg-panel2 p-2"><dt className="text-xs text-muted">Quality</dt><dd className="font-mono text-lg"><Medal m={medal(r, "quality_score")}><Value v={r.metrics.quality_score} digits={1} /></Medal></dd></div>
                  </dl>
                  <Link href={"/compare?a=" + encodeURIComponent(r.run_id)} className="compare-link prose-link relative z-10 mt-3 inline-flex min-h-11 items-center text-sm">Compare<span className="sr-only">{" " + modelName(r)}</span></Link>
                </li>
              ))}
            </ol>

            <div className="hidden lg:block">
              <div ref={headRef} className="head-stick" data-overflow={overflow} >
                <div ref={headInnerRef}>
                  <table className={"w-full border-collapse text-[15px]" + (moreMetrics ? " lb-dense" : "")}>
                    <thead>
                      <HeadRow clone moreMetrics={moreMetrics} state={state} onSort={sortBy} />
                    </thead>
                  </table>
                </div>
              </div>
              {overflow && <span className="scroll-chevron" aria-hidden="true"><Icon name="chevron-right" /></span>}
              <div ref={scrollRef} className="table-scroll" data-overflow={overflow} role="region" aria-labelledby={tableId} tabIndex={overflow ? 0 : undefined}>
                <table ref={tableRef} className={"w-full border-collapse text-[15px]" + (moreMetrics ? " lb-dense" : "")}>
                  <caption id={tableId} className="sr-only">Ranked runs, sorted by {sortDef.label}, {state.dir === "asc" ? "low to high" : "high to low"}</caption>
                  <thead className="sr-only-head" aria-hidden="true">
                    <HeadRow moreMetrics={moreMetrics} state={state} onSort={sortBy} />
                  </thead>
                  <tbody className="num">
                    {rows.map((r, i) => (
                      <tr
                        key={r.run_id}
                        className={"lb-row cursor-pointer" + (i < 3 ? " place-row-" + (i + 1) : "")}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("a,button")) return;
                          if (window.getSelection()?.toString()) return;
                          router.push("/run/" + encodeURIComponent(r.run_id));
                        }}
                      >
                        <td className="td pin-1 font-mono font-semibold text-muted">{i < 3 ? <span className={"rank-tile rank-tile-" + (i + 1)}>{i + 1}</span> : i + 1}</td>
                        <th scope="row" className="td pin-2 min-w-56 whitespace-normal text-left font-normal">
                          <Link href={"/run/" + encodeURIComponent(r.run_id)} className="row-link font-semibold text-ink">{modelName(r)}</Link>{" "}
                          {r.example ? <ExampleTag /> : null}
                        </th>
                        <td className="td pin-3"><Badge level={r.cert_level} /></td>
                        <td className="td">{hardwareLabel(r.hardware.hardware_class)}</td>
                        <td className="td">{engineLabel(r.software.engine)} <span className="text-sm text-muted">{r.quant}</span></td>
                        <td className="td text-right font-mono font-semibold"><Medal m={medal(r, "c1_draftable_toks")}><Value v={r.metrics.c1_draftable_toks} /></Medal></td>
                        <td className="td text-right font-mono"><Medal m={medal(r, "c4_agg_toks")}><Value v={r.metrics.c4_agg_toks} /></Medal></td>
                        <td className="td text-right font-mono"><Medal m={medal(r, "ttft_ms_p50")}><Value v={r.metrics.ttft_ms_p50} /></Medal></td>
                        <td className="td text-right font-mono"><Medal m={medal(r, "quality_score")}><Value v={r.metrics.quality_score} digits={1} /></Medal></td>
                        {moreMetrics ? <td className="td text-right font-mono"><Medal m={medal(r, "c1_adversarial_toks")}><Value v={r.metrics.c1_adversarial_toks} /></Medal></td> : null}
                        {moreMetrics ? <td className="td text-right font-mono"><Medal m={medal(r, "c8_agg_toks")}><Value v={r.metrics.c8_agg_toks} /></Medal></td> : null}
                        <td className="td"><Link href={"/compare?a=" + encodeURIComponent(r.run_id)} className="compare-link prose-link relative z-10 text-sm">Compare<span className="sr-only">{" " + modelName(r)}</span></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn-ghost mt-3" aria-expanded={moreMetrics} onClick={() => setMoreMetrics(!moreMetrics)}>
                <Icon name={moreMetrics ? "chevron-down" : "chevron-right"} />
                {moreMetrics ? "Hide extra metrics" : "Show extra metrics: C1 adversarial, C8"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function FilterGroupsPart({ part, runs, state, set }: { part: "hw" | "engine" | "quant" | "cert"; runs: Run[]; state: State; set: (patch: Partial<Record<Key, string>>) => void }) {
  return <FilterGroupsOnly part={part} runs={runs} state={state} set={set} />;
}

function FilterGroupsOnly({ part, runs, state, set }: { part: "hw" | "engine" | "quant" | "cert"; runs: Run[]; state: State; set: (patch: Partial<Record<Key, string>>) => void }) {
  const id = useId();
  const count = (skip: "hw" | "engine" | "quant", pred: (r: Run) => boolean) => runs.filter((r) => matches(r, state, skip) && pred(r)).length;
  if (part === "hw") {
    return <HardwareList runs={runs} state={state} set={set} count={count} />;
  }
  if (part === "engine") {
    const engines = [...new Set(runs.map((r) => r.software.engine))].sort();
    return (
      <fieldset>
        <legend className="sr-only">Engine</legend>
        {engines.map((e) => {
          const c = count("engine", (r) => r.software.engine === e);
          return <CheckRow key={e} label={engineLabel(e)} checked={state.engine.includes(e)} count={c} disabled={c === 0} onChange={() => set({ engine: toggleIn(state.engine, e).join(",") })} />;
        })}
      </fieldset>
    );
  }
  if (part === "quant") {
    const quants = [...new Set(runs.map((r) => r.quant))].sort();
    return (
      <fieldset>
        <legend className="sr-only">Quant</legend>
        {quants.map((q) => {
          const c = count("quant", (r) => r.quant === q);
          return <CheckRow key={q} label={q} checked={state.quant.includes(q)} count={c} disabled={c === 0} onChange={() => set({ quant: toggleIn(state.quant, q).join(",") })} />;
        })}
      </fieldset>
    );
  }
  return (
    <fieldset>
      <legend className="sr-only">Certification</legend>
      {CERTS.map((c) => (
        <CheckRow key={c.value} type="radio" name={id + "-cert"} label={c.label} checked={state.cert === c.value} count={runs.filter((r) => matches(r, { ...state, cert: c.value })).length} onChange={() => set({ cert: c.value })} />
      ))}
    </fieldset>
  );
}

function HardwareList({ runs, state, set, count }: { runs: Run[]; state: State; set: SetFn; count: (skip: "hw" | "engine" | "quant", pred: (r: Run) => boolean) => number }) {
  const [showAll, setShowAll] = useState(false);
  const present = (v: string) => runs.some((r) => hwMatches(r.hardware.hardware_class, [v]));
  const selected = (n: HwNode) => state.hw.includes(n.value) || (n.children ?? []).some((k) => state.hw.includes(k.value));
  const nodes = HW_TREE.filter((n) => showAll || present(n.value) || selected(n));
  const hiddenCount = HW_TREE.length - nodes.length;
  return (
    <fieldset>
      <legend className="sr-only">Hardware</legend>
      {nodes.map((n) => {
        const kids = (n.children ?? []).filter((k) => showAll || present(k.value) || state.hw.includes(k.value) || state.hw.includes(n.value));
        const allKids = n.children ?? [];
        const parentOn = state.hw.includes(n.value) || (allKids.length > 0 && allKids.every((k) => state.hw.includes(k.value)));
        const someKids = allKids.some((k) => state.hw.includes(k.value));
        const pc = count("hw", (r) => hwMatches(r.hardware.hardware_class, [n.value]));
        return (
          <div key={n.value}>
            <ParentRow label={n.label} checked={parentOn} mixed={!parentOn && someKids} count={pc} onChange={() => set({ hw: toggleHw(state.hw, n).join(",") })} />
            {kids.map((k) => {
              const on = parentOn || state.hw.includes(k.value);
              const kc = count("hw", (r) => r.hardware.hardware_class === k.value);
              return <CheckRow key={k.value} nested label={k.label} checked={on} count={kc} disabled={kc === 0} onChange={() => set({ hw: toggleHw(state.hw, n, k.value).join(",") })} />;
            })}
          </div>
        );
      })}
      {hiddenCount > 0 || showAll ? (
        <button type="button" className="btn-ghost mt-1" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show only hardware with runs" : "Show all hardware"}
        </button>
      ) : null}
    </fieldset>
  );
}
