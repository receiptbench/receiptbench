"use client";
import { useEffect, useRef, useState } from "react";
import { matchesModel, matchesSearch, name, ref, rig, runTitle } from "@/lib/board";
import { day, shortSha } from "@/lib/format";
import type { Run } from "@/lib/types";
import { Glyph, Mark, ModelFilter } from "./BoardControls";

export const column = (i: number) => "ABC"[i];

export function RunPicker({
  slot,
  runs,
  selections,
  choose,
  close,
}: {
  slot: number;
  runs: Run[];
  selections: (Run | undefined)[];
  choose: (id: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
  }, []);
  const matches = runs
    .filter((r) => matchesModel(r, model) && matchesSearch(r, search))
    .sort((a, b) => name(a).localeCompare(name(b)) || b.submitted_at.localeCompare(a.submitted_at));
  return (
    <dialog
      className="rb-dialog rb-run-picker"
      ref={dialog}
      aria-labelledby="choose-run"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="rb-pad rb-stack">
        <div className="rb-row spread">
          <h2 id="choose-run">Choose run {column(slot)}</h2>
          <button className="rb-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
            <Mark k="close" />
          </button>
        </div>
        <div className="rb-row">
          <ModelFilter value={model} runs={runs} onChange={setModel} />
          <input
            className="rb-input"
            aria-label="Search runs"
            type="search"
            ref={input}
            placeholder="Model, setup or contributor"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <p className="rb-small" role="status">
          {matches.length
            ? matches.length + (matches.length === 1 ? " run" : " runs") + " · Speed for one user"
            : "No matching runs."}
        </p>
        {!matches.length && (
          <button
            className="rb-link"
            onClick={() => {
              setSearch("");
              setModel("");
            }}
          >
            Clear filters
          </button>
        )}
        <div className="rb-choices">
          {matches.map((r) => {
            const used = selections.indexOf(r);
            const swap = used >= 0 && used !== slot && !!selections[slot];
            const speed = r.metrics.c1_draftable_toks;
            return (
              <button
                key={r.run_id}
                className="rb-choice"
                disabled={used >= 0 && !swap}
                onClick={() => {
                  dialog.current?.close();
                  choose(r.run_id);
                }}
              >
                <Glyph r={r} />
                <span>
                  <strong>
                    {r.example && "Example · "}
                    {runTitle(r)}
                  </strong>
                  <span className="rb-choice-info">
                    <span>{r.quant}</span>
                    <span>
                      {rig(r)}
                      {speed != null && " · " + speed + " tok/s"}
                    </span>
                  </span>
                  <small className="rb-choice-info">
                    <span>@{r.submitter}</span>
                    <span>{day(r.submitted_at)}</span>
                    <span>
                      rev {shortSha(r.model_revision)} · {ref(r)}
                    </span>
                  </small>
                </span>
                {used >= 0 ? (
                  <b>
                    {swap ? "Swap " : "Run "}
                    {column(used)}
                  </b>
                ) : (
                  <Mark k="right" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
