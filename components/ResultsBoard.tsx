"use client";
import { useState, useRef, useLayoutEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  board,
  compareHref,
  display,
  buildLabel,
  label,
  isCyberFrost,
  low,
  needsHistory,
  methodHref,
  runTitle,
  parseView,
  query,
  ref,
  rig,
  scoreHeading,
  totals,
  type Result,
  type View,
} from "@/lib/board";
import { hardwareKey, hardwareLabel } from "@/lib/hardware";
import { useActiveView } from "./ViewNavigation";
import type { Run } from "@/lib/types";
import {
  Glyph,
  Mark,
  ModelFilter,
  Pop,
  RunSource,
  Select,
  Toggle,
  Workload,
  type Controls,
} from "./BoardControls";
import { ChartPanel, detail, Ticket } from "./BoardCharts";
import { IndexTools, IndexTable } from "./IndexTable";
import { BuildScope } from "./BuildHistory";
import { Share } from "./BoardShare";
import { FilterForm } from "./BoardFilters";
import { boardChange, chips, filterPatch, resetFilters } from "@/lib/filters";

const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
function ReceiptTable({ s, c, change, runs }: Controls & { c: Result; runs: Run[] }) {
  const col = (k: View["sort"], n: string) => {
    const asc = (k === "name" || k === "warnings" || (k === "rank" && low(s))) !== s.reverse;
    return (
      <th scope="col" aria-sort={s.sort !== k ? "none" : s.group ? "other" : asc ? "ascending" : "descending"}>
        <button onClick={() => change({ sort: k, reverse: k === s.sort ? !s.reverse : false })}>
          {n} <span aria-hidden="true">{s.sort === k ? (asc ? "↑" : "↓") : "↕"}</span>
          {s.group && s.sort === k && (
            <span className="sr-only">, {asc ? "ascending" : "descending"} within each model</span>
          )}
        </button>
      </th>
    );
  };
  return (
    <div className="rb-stack">
      <div className="rb-row" role="group" aria-label="Detailed receipt filters">
        <Toggle
          title="Group results"
          options={[
            ["all", "Flat list"],
            ["model", "By model"],
          ]}
          value={s.group ? "model" : "all"}
          onChange={(k) => change({ group: k === "model" })}
        />
        <ModelFilter runs={runs} value={s.model} onChange={(model) => change({ model, sel: "" })} />
        {s.group && <small>{count(c.sections.length, "model")} · Sorted within each model.</small>}
        {(s.reverse || s.sort !== "rank") && (
          <span className="rb-small">
            Sorting changes the order in both views. Ranks stay the same.{" "}
            <button className="rb-link" onClick={() => change({ sort: "rank", reverse: false })}>
              Restore order
            </button>
          </span>
        )}
      </div>
      <div className="rb-card rb-scroll" role="region" aria-label="Detailed receipts" tabIndex={0}>
        <div className="rb-mobile-sort rb-row">
          <Select
            title="Table order"
            value={s.sort}
            onChange={(sort) => change({ sort: sort as View["sort"], reverse: false })}
            options={{
              rank: "Ranking order",
              name: "Model name",
              points: "Tool points",
              warnings: "Warnings",
            }}
          />
          <button className="rb-btn" aria-pressed={s.reverse} onClick={() => change({ reverse: !s.reverse })}>
            Reverse
          </button>
        </div>
        <table className="rb-table rb-receipts">
          <thead>
            <tr>
              <th>{s.group ? "Overall rank" : "Rank"}</th>
              {col("name", "Model & recipe")}
              <th>Hardware</th>
              {col("rank", scoreHeading(s))}
              {s.m === "points" ? <th>Points earned</th> : col("points", "Tool points")}
              {col("warnings", "Warnings")}
              <th>Actions</th>
            </tr>
          </thead>
          {c.sections.map(({ key, title, items }) => (
            <tbody key={key} aria-label={title || undefined}>
              {s.group && (
                <tr>
                  <th scope="rowgroup" colSpan={7} className="col-span-full">
                    <div className="flex flex-wrap items-center gap-2 whitespace-normal [overflow-wrap:anywhere]">
                      <span role="heading" aria-level={3} className="text-base font-semibold">{title}</span>
                      <span className="rb-small">{count(items.length, "run")}</span>
                    </div>
                  </th>
                </tr>
              )}
              {items.map((r) => {
                const t = totals(r, s),
                  pinned = c.pins.includes(r);
                return (
                  <tr key={r.run_id} data-selected={r === c.pick} data-run={r.run_id}>
                    <td>
                      <span className="rb-compact">Rank </span>
                      {c.rank(r) ?? "—"}
                    </td>
                    <td>
                      <button
                        className={"rb-row rb-model-select" + (s.group ? " min-w-0! text-left" : "")}
                        title={s.group ? runTitle(r) + " · " + r.quant : runTitle(r)}
                        aria-pressed={r === c.pick}
                        aria-label={runTitle(r) + (s.group ? " · " + r.quant : "") + " · Receipt " + ref(r)}
                        onClick={() => change({ sel: r.run_id })}
                      >
                        {r === c.pick ? <Mark k="tick" /> : <Glyph r={r} />}
                        {s.group ? (
                          <span className="whitespace-normal! [overflow-wrap:anywhere]">{runTitle(r, r.quant)}</span>
                        ) : (
                          <span>{runTitle(r, isCyberFrost(r) ? "Qwen4 35B" : undefined)}</span>
                        )}
                      </button>
                      <small>
                        {r.example && "Example · "}
                        Receipt {ref(r)} · {!s.group && isCyberFrost(r) && "Cyber-Frost · "}
                        {r.latest_run_id && "Earlier · "}
                        {s.group ? "@" + r.submitter : r.quant} · {r.model_revision.slice(0, 9)}
                      </small>
                    </td>
                    <td>
                      {rig(r)}
                      <small className="[overflow-wrap:anywhere] whitespace-normal!">{buildLabel(r)}</small>
                    </td>
                    <td>
                      <span className="rb-compact">{scoreHeading(s)} </span>
                      <strong className="rb-result-number">{display(c.score(r), s)}</strong>
                    </td>
                    <td>
                      <span className="rb-compact">{s.m === "points" ? "Points earned " : "Tool points "}</span>
                      {t ? (
                        <>
                          {s.m === "points" ? t.earned + " / " + 2 * t.graded : t.points.toFixed(2) + "%"}
                          <small>{s.m !== "points" && t.earned + "/" + 2 * t.graded + " · "}{t.graded} graded</small>
                        </>
                      ) : (
                        "Unknown"
                      )}
                    </td>
                    <td>
                      <span className="rb-compact">Warnings </span>
                      <Link href={detail(r, s) + "#warnings"} className="rb-link">
                        {t?.warnings ?? "Unknown"}
                        <span className="sr-only"> Tool-Eval warnings for {ref(r)}</span>
                      </Link>
                    </td>
                    <td>
                      <div className="rb-row">
                        <Link className="rb-btn" href={detail(r, s)}>
                          Inspect
                        </Link>
                        <button
                          className="rb-icon"
                          aria-label={"Pin " + ref(r)}
                          aria-pressed={pinned}
                          disabled={!pinned && c.pins.length >= 3}
                          onClick={() =>
                            change({
                              pins: (pinned ? c.pins.filter((x) => x !== r) : c.pins.concat(r))
                                .map((x) => x.run_id)
                                .join(","),
                            })
                          }
                        >
                          <Mark k="pin" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      <small>
        Tool points and warnings cover all 109 tasks for the selected mode. Unavailable measurements
        appear last{s.group && " within each model"}.
      </small>
    </div>
  );
}

export function ResultsBoard({ runs, dataset }: { runs: Run[]; dataset: string }) {
  const params = useSearchParams();
  const s = parseView(new URLSearchParams(params), runs);
  if (s.m === "index" && s.table) s.set = "all";
  const [undo, setUndo] = useState<Partial<View> | null>(null);
  const c = board(runs, s),
    { pool, measured, excluded, pick, pins } = c;
  // Old links can include removed receipts. Use the same picks everywhere.
  s.pins = pins.map(r => r.run_id).join(",");
  useActiveView("/", query(s));
  const unmeasured = c.rows.length - c.chartRows.length;
  const intro = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (searchField.current) searchField.current.value = s.q;
  }, [s.q]);
  const pending = useRef(false);
  useLayoutEffect(() => {
    if (pending.current && document.activeElement === document.body)
      intro.current?.focus({ preventScroll: true });
    pending.current = false;
  }, [params]);
  const filters = chips(s).map(({ k, label }) => ({
    k,
    label: k === "clean" || k === "complete" || (k === "floor" && s.base !== "grade")
      ? label + (s.mode === "think" ? " · thinking on" : " · thinking off")
      : label,
  }));
  const change = (patch: Partial<View>, save = true) => {
    const { next, undo: previous } = boardChange(s, patch, undo);
    setUndo(save ? previous : null);
    pending.current = true;
    window.history.replaceState(null, "", "/?" + query(next));
  };
  const props = { s, change, c };
  const hardware = Object.fromEntries([...new Set(runs.map(r => r.hardware.hardware_class))]
    .sort().map(h => [h, hardwareLabel(h).replace(/^(\d+)x /, "$1× ")]));
  const hardwareOptions: Record<string, string> = { all: "All hardware", ...hardware };
  const outside = runs.find((r) => r.run_id === s.sel && !pool.includes(r));
  const overview = s.m === "index" && s.table;
  const undoButton = undo && (
    <button className="rb-link" onClick={() => change(undo, false)}>Undo</button>
  );
  const clear = () => change(filterPatch(s, { ...s, ...resetFilters, base: "points" }));
  const search = (form: HTMLFormElement) => {
    const next = { q: String(new FormData(form).get("q")).trim(), ids: "", sel: "" };
    change({ ...next, history: s.history || needsHistory(runs, next) });
  };
  const show = s.table || !measured.length;
  const reason = excluded.length ? (
    <Pop
      title={excluded.length + " excluded · Why receipts were excluded"}
      style="rb-link"
      button={excluded.length + " excluded"}
    >
      {excluded.map(({ r, why }) => (
        <div key={r.run_id}>
          <Link className="rb-link" href={detail(r, s)}>
            {ref(r)} {runTitle(r)}
          </Link>{" "}
          · {why.join(" · ")}
        </div>
      ))}
    </Pop>
  ) : null;
  return (
    <div className="rb rb-stack rb-home">
      <div className="rb-row spread rb-intro">
        <div>
          <h1 tabIndex={-1} ref={intro}>Local AI leaderboard</h1>
          <RunSource runs={pool} total={runs.filter(r => !r.example).length} dataset={dataset}
            matched={!s.history && c.histories.size > 0 ? c.matchCount : undefined} />
        </div>
        <div className={"rb-row rb-tools" + (overview ? " overview-tools" : "")}>
          <Select
            title="Hardware"
            value={s.hw}
            options={hardwareOptions}
            onChange={(hw) => change({ hw, sel: "" })}
          />
          <ModelFilter runs={runs} value={s.model} onChange={(model) => change({ model, sel: "" })} />
          {overview ? (
            <form role="search" className="board-search" onSubmit={e => { e.preventDefault(); search(e.currentTarget); }}>
              <button aria-label="Search receipts"><Mark k="search" /></button>
              <input ref={searchField} name="q" type="search" maxLength={160} defaultValue={s.q}
                onChange={e => { if (!e.target.value && s.q) search(e.currentTarget.form!); }}
                aria-label="Search models, builds or receipts" placeholder="Build or #" />
            </form>
          ) : <Pop
            title="Search receipts"
            button={
              <>
                <Mark k="search" />
                <span className="rb-hide-small">Search</span>
              </>
            }
          >
            <form
              method="dialog"
              className="rb-stack"
              onSubmit={e => search(e.currentTarget)}
            >
              <label>
                Model, recipe, hardware, contributor or receipt number
                <input
                  className="rb-input"
                  type="search"
                  autoFocus
                  name="q"
                  maxLength={160}
                  placeholder="Try #12 or 2x Spark"
                  defaultValue={s.q}
                />
              </label>
              <button className="rb-btn primary">Search</button>
            </form>
          </Pop>}
          <Pop
            panel="filters-dialog"
            heading="Filters"
            subtitle={Object.hasOwn(hardwareOptions, s.hw) ? hardwareOptions[s.hw] : s.hw}
            title={filters.length ? "Filters " + filters.length : "Filters"}
            button={
              <>
                <Mark k="filter" />
                Filters {filters.length > 0 && <span className="filter-count">{filters.length}</span>}
              </>
            }
          >
            <FilterForm {...{ s, change, runs }} />
          </Pop>
          <Share s={s} runs={c.rows} matches={c.all} score={c.score} rank={c.rank} dataset={dataset} />
        </div>
      </div>
      {overview ? <IndexTools {...props} /> : <>
        <div className="rb-row spread">
          <button className="rb-link" onClick={()=>change(s.m==="index"?{table:true}:{m:"index",table:true,mode:"no_think",sort:"rank",reverse:false,sel:""})}>← Leaderboard overview</button>
          <BuildScope {...props} />
        </div>
        <Workload {...props} />
      </>}
      {(s.group || filters.length > 0 || (undo && !pins.length)) && (
        <div className="rb-row rb-chips result-active">
          {s.group && (
            <button className="rb-chip" aria-label="Grouped by model · Remove grouping" onClick={() => change({ group: false })}>
              Grouped by model <Mark k="close" size={14} />
            </button>
          )}
          {filters.map((x) => (
            <button
              key={x.k}
              className="rb-chip"
              aria-label={"Remove " + x.label}
              onClick={() => change(filterPatch(s, { ...s, [x.k]: resetFilters[x.k] }))}
            >
              {x.label}
              <Mark k="close" size={14} />
            </button>
          ))}
          {filters.length > 1 && (
            <button className="rb-link" onClick={clear}>
              Clear filters
            </button>
          )}
          {!pins.length && undoButton}
        </div>
      )}
      {pins.length > 0 && (
        <div className="rb-row rb-chips rb-pins">
          {pins.map((r) => (
            <button
              className="rb-chip"
              key={r.run_id}
              onClick={() =>
                change({
                  pins: pins
                    .filter((x) => x !== r)
                    .map((x) => x.run_id)
                    .join(","),
                })
              }
              aria-label={"Unpin " + runTitle(r) + " · " + buildLabel(r) + " · " + ref(r)}
            >
              <Mark k="pin" size={14} />
              {ref(r)} <span className="rb-pin-name">{buildLabel(r)} · {runTitle(r)}</span>{" "}
              {!c.rows.includes(r) ? " · outside view" : ""} <Mark k="close" size={14} />
            </button>
          ))}
          <Link className="rb-btn primary" href={compareHref(pins, s)}>
            {pins.length === 1 ? "Pick a second receipt" : "Compare " + pins.length}
          </Link>
          {pins.length > 1 && <button className="rb-link" onClick={() => change({ pins: "" })}>Clear picks</button>}
          {pins.length === 3 && <small>Limit reached. Remove a pick to choose another.</small>}
          {undoButton}
        </div>
      )}
      {outside && (
        <p className="rb-small">
          Selected {ref(outside)} is outside this view.{" "}
          <Link href={detail(outside, s)} className="rb-link">
            Inspect
          </Link>{" "}
          ·{" "}
          <button className="rb-link" onClick={() => change({ sel: "" })}>
            Dismiss
          </button>
        </p>
      )}
      {new Set(pool.map(hardwareKey)).size > 1 && (
        <p className="rb-small">
          Mixed or unknown hardware · exploratory results. Compare receipts with matching setups.
        </p>
      )}
      <div role="status" className="sr-only">
        {count(pool.length, "matching receipt")}. {s.group && "Grouped by model. "}{label(s)}.{" "}
        {pick && ref(pick) + " selected · " + display(c.score(pick), s)} {count(pins.length, "pin")}.
      </div>
      {overview && pool.length>0 ? <IndexTable {...props} runs={runs} /> : !!measured.length ? (
        <div className="rb-hero">
          <ChartPanel {...props} />
          <Ticket {...props} />
        </div>
      ) : (
        <div className="rb-card rb-pad rb-stack">
          <h2>{pool.length ? "No measurements for this view" : "No matching receipts"}</h2>
          <p>
            {!pool.length
              ? c.matchCount ? "Only earlier runs match your filters." : "Review the exclusions or broaden your filters."
              : s.m === "index"
                ? "ReceiptIndex needs validated task times (both thinking modes for v0.8), repeat measurements and speed results. You can still inspect these runs."
              : s.m === "strict"
                ? "No recorded prompt has exactly 32,768 tokens."
                : "These receipts remain available. Missing measurements have no rank."}
          </p>
          <div className="rb-row">
            {!pool.length ? (
              <>
                {!!c.matchCount && <button className="rb-btn primary" onClick={() => change({ history: true })}>Show earlier runs</button>}
                {reason}
                {filters.length > 0 && <button className="rb-btn primary" onClick={clear}>
                  Clear filters
                </button>}
                {s.hw !== "all" && <button className="rb-btn" onClick={() => change({ hw: "all", sel: "" })}>
                  Show all hardware
                </button>}
              </>
            ) : (
              <button className="rb-btn" onClick={() => change({ m: s.m === "strict" ? "replay" : "c1" })}>
                {s.m === "strict" ? "View reported lengths" : "View one-user speed"}
              </button>
            )}
          </div>
        </div>
      )}
      {(overview || s.m === "index") && pool.length>0 && reason && <div>{reason}</div>}
      {s.m !== "index" && pool.length > 0 && (
        <>
          <div className="rb-row spread">
            <div className="rb-row">
              <button
                className="rb-more"
                aria-expanded={show}
                aria-controls="rb-results"
                disabled={!measured.length}
                onClick={() => change({ table: !s.table })}
              >
                <Mark k={show ? "down" : "right"} /> Detailed receipts <span>{c.rows.length}</span>
              </button>
              {reason}
              {!!unmeasured && <small>{unmeasured} unmeasured</small>}
            </div>
            <Link className="rb-link" href={methodHref(s)}>
              How ranking works
            </Link>
          </div>
          <div hidden={!show} id="rb-results">
            {show && <ReceiptTable {...props} runs={runs} />}
          </div>
        </>
      )}
    </div>
  );
}
