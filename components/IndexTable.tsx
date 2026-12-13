import Link from "next/link";
import { Fragment } from "react";
import {
  reasons,
  engineId,
  modelFamily,
  modelOptions,
  name,
  ref,
  rig,
  type Result,
  type View,
} from "@/lib/board";
import { engineLabel } from "@/lib/hardware";
import { highlights, peer, type Summary } from "@/lib/highlights";
import type { Run } from "@/lib/types";
import { indexMethod, INDEX_MAX, INDEX_PENDING } from "@/lib/receipt-index";
import { Mark, Select, Toggle, type Controls } from "./BoardControls";
import { detail } from "./BoardCharts";
import { Breakdown, Limit, Tags } from "./RunSummary";

type Props = Controls & { c: Result; runs: Run[] };
type Metric = keyof Summary["metrics"];
export function IndexTools({ s, change, runs }: Props) {
  const available = runs.filter((r) => !reasons(r, { ...s, model: "" }).length);
  const families = modelOptions(available, s.model);
  return (
    <div className="rb-row spread result-tools">
      <div className="rb-row" role="group" aria-label="Model family">
        {["", ...families].map((model) => (
          <button
            className="rb-btn"
            key={model}
            aria-pressed={s.model === model}
            onClick={() => change({ model, sel: "" })}
          >
            {model || "All"}{" "}
            <small>{model ? available.filter((r) => modelFamily(r) === model).length : available.length}</small>
          </button>
        ))}
      </div>
      <div className="rb-row">
        <Toggle
          title="Group results"
          value={s.group ? "model" : "all"}
          options={[
            ["all", "Overall rank"],
            ["model", "By model"],
          ]}
          onChange={(x) => change({ group: x === "model" })}
        />
        <Limit {...{ s, change }} />
        <button className="rb-btn" onClick={() => change({ table: false })}>
          Charts &amp; presets
        </button>
      </div>
    </div>
  );
}

export function IndexTable({ s, c, change, runs }: Props) {
  const hw = c.rows[0].hardware.hardware_class;
  const mixed = c.rows.some((r) => r.hardware.hardware_class !== hw);
  const summarize = highlights(mixed ? [] : runs.filter((r) => r.hardware.hardware_class === hw).map(peer), s);
  const columns: [Metric, string, string, number, number?][] = [
    ["rank", "ReceiptIndex", "out of " + INDEX_MAX, 2, INDEX_MAX],
    ["correct", "Correct", "of 109 tasks", 0, 109],
    ["hard", "Hard tasks", "of 40", 0, 40],
    ["met", s.limit ? "Within " + s.limit + " s" : "Any time", "of 109 tasks", 0, 109],
    ["solo", "Single chat", "tokens/s", 1],
    ["eight", "8 chats", "total tokens/s", 1],
    ["first", "First token", "ms · lower", 0],
    ["replay", "Long replay", "seconds", 2],
    ["warnings", "Warnings", "Tool-Eval", 0],
  ];
  const sort = (key: View["sort"]) => change({ sort: key, reverse: key === s.sort && !s.reverse });
  const asc = ["first", "replay", "warnings", "name"].includes(s.sort) !== s.reverse;
  function heading(k: View["sort"], label: string, unit: string) {
    return (
      <th
        key={k}
        scope="col"
        aria-sort={s.sort !== k ? undefined : s.group ? "other" : asc ? "ascending" : "descending"}
      >
        <button onClick={() => sort(k)}>
          {label}
          <small>
            {unit}
            {s.sort === k && (asc ? " ↑" : " ↓")}
          </small>
        </button>
      </th>
    );
  }
  const title = s.group ? "Quantization & contributor" : "Model & recipe";
  return (
    <div className="result-board">
      <div className="rb-row spread rb-small result-key">
        <span>
          <Link href={indexMethod(s.indexVersion)} className="rb-link">
            ReceiptIndex v{s.indexVersion}
          </Link>{" "}
          · Provisional /{INDEX_MAX} · {INDEX_PENDING} pending · Thinking{" "}
          {s.mode === "think" ? "on for task columns" : "off"}{" · "}
          <button className="rb-link" onClick={()=>change({indexVersion:s.indexVersion==="0.4"?"0.5":"0.4"})}>
            {s.indexVersion === "0.4" ? "Use v0.5" : "View v0.4"}
          </button>
        </span>
        <div className="rb-row">
          {!mixed && (
            <>
              <b className="result-best">✓ Best on this hardware</b>
              <b className="result-near">−1 or −2 tasks behind</b>
            </>
          )}
          <b className="rb-warning">⚠ Review</b> <span>— Not recorded</span>
        </div>
      </div>
      <div className="rb-row result-sort">
        <Select
          title="Sort results"
          value={s.sort}
          options={Object.fromEntries([["name", title], ...columns.map(([k, l]) => [k, l])])}
          onChange={(k) => sort(k as View["sort"])}
        />
        <button className="rb-btn" onClick={() => sort(s.sort)}>
          Reverse {asc ? "↑" : "↓"}
        </button>
      </div>
      <table className="result-grid">
        <caption className="sr-only">
          ReceiptIndex and measurements. Pick up to three runs to compare. Select a recipe for its breakdown.
        </caption>
        <thead>
          <tr>
            <th scope="col">Pick</th>
            <th scope="col">Rig rank</th>
            {heading("name", title, "Select a score for details")}
            {columns.map(([k, l, u]) => heading(k, l, u))}
          </tr>
        </thead>
        {c.sections.map(({ key, title, items }) => (
          <tbody key={key}>
            {s.group && (
              <tr className="result-family">
                <th scope="rowgroup" colSpan={12}>
                  {title}{" "}
                  <small>
                    · {items.length} {items.length === 1 ? "run" : "runs"}
                  </small>
                </th>
              </tr>
            )}
            {items.map((r) => {
              const data = summarize(r),
                url = detail(r, s),
                pinned = c.pins.includes(r),
                expanded = s.sel === r.run_id;
              const label = name(r) + " · " + r.quant + " · " + ref(r);
              return (
                <Fragment key={r.run_id}>
                  <tr data-run={r.run_id} data-open={expanded} className="result-line">
                    <td>
                      <label className="result-pick">
                        <input
                          type="checkbox"
                          checked={pinned}
                          disabled={!pinned && c.pins.length >= 3}
                          aria-label={"Compare " + label}
                          onChange={() =>
                            change({
                              pins: (pinned ? c.pins.filter((x) => x !== r) : [...c.pins, r])
                                .map((x) => x.run_id)
                                .join(","),
                            })
                          }
                        />
                      </label>
                    </td>
                    <td>
                      <span className="result-mobile">Rig rank </span>
                      {mixed ? "—" : (c.rank(r) ?? "—")}
                    </td>
                    <th scope="row">
                      <button
                        className="result-recipe"
                        aria-label={
                          "Breakdown for " +
                          label +
                          (data.tags.length ? " · " + data.tags.map((t) => t.label).join(", ") : "")
                        }
                        aria-expanded={expanded}
                        onClick={() => change({ sel: expanded ? "" : r.run_id })}
                      >
                        <Mark k={expanded ? "down" : "right"} />
                        <span>
                          {r.example && "Example · "}
                          {s.group ? r.quant : name(r)}
                          <small>
                            {!s.group && r.quant + " · "}
                            {mixed && rig(r) + " · "}
                            {engineLabel(engineId(r))} · @{r.submitter}
                            {c.variant(r) !== r.quant && " · rev " + r.model_revision.slice(0, 8)}
                          </small>
                          <Tags data={data} />
                        </span>
                      </button>
                    </th>
                    {columns.map(([k, l, u, d, max]) => {
                      const n = data.metrics[k],
                        gap = k === "warnings" || k === "replay" ? undefined : data.marks[k];
                      const cap =
                        max ?? (k === "solo" ? data.maxSolo : k === "eight" ? data.maxEight : undefined);
                      const number = (
                        <>
                          {gap === 0 && (
                            <>
                              <span aria-hidden="true">✓ </span>
                              <span className="sr-only">Best </span>
                            </>
                          )}
                          {n == null ? "—" : n.toFixed(d)}
                          {!!gap && <em> (−{gap})</em>}
                        </>
                      );
                      return (
                        <td key={k} data-key={k} data-tone={gap === 0 ? "best" : gap ? "near" : undefined}>
                          <span className="result-mobile">
                            {l} <small>{u}</small>
                          </span>
                          {k === "rank" ? (
                            <Link
                              aria-label={label + " · Full details · " + (n?.toFixed(d) ?? "Unscored")}
                              href={url}
                            >
                              {n == null ? "Inspect" : number}
                            </Link>
                          ) : k === "warnings" ? (
                            <Link
                              href={url + "#warnings"}
                              className={n ? "rb-warning" : ""}
                              aria-label={label + " · " + (n ?? "Unknown") + " warnings"}
                            >
                              {!!n && "⚠ "}
                              {number}
                            </Link>
                          ) : (
                            number
                          )}
                          {!!cap && n != null && (
                            <span className="result-bar" aria-hidden="true">
                              <i style={{ width: Math.min(100, (n / cap) * 100) + "%" }} />
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {expanded && (
                    <tr className="result-expanded">
                      <td colSpan={12}>
                        <div className="rb-row spread">
                          <strong>
                            {name(r)} · {r.quant}
                          </strong>
                          {data.position && (
                            <span>
                              Same model on this hardware · #{data.position} of {data.count}
                            </span>
                          )}
                          <Link className="rb-link" href={url}>
                            Full details →
                          </Link>
                        </div>
                        <Breakdown data={data} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        ))}
      </table>
      <p className="rb-small">
        Rig rank compares scored runs on the same hardware across models. The time limit changes the task count
        only. Pick up to three runs to compare.
      </p>
    </div>
  );
}
