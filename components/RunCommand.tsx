"use client";

import { useId } from "react";
import { Command } from "./Command";
import { ENGINES } from "@/lib/rowcheck";
import { buildRunCommand, editField, fieldError, runFieldStatus, type RunFields } from "@/lib/run-command";

const QUANT_PRESETS = ["BF16", "FP8", "Q8_0", "Q4_K_M", "EXL3-3.0bpw", "AWQ-4bit"];

type Inputs = {
  value: RunFields;
  onChange: (values: RunFields) => void;
  submit?: boolean;
  quick?: boolean;
};

export function RunInputs({ value: values, onChange, submit = false, quick = false }: Inputs) {
  const id = useId();
  const { visibleFields } = runFieldStatus(values, submit);
  const set = (k: keyof RunFields, v: string) => onChange(editField(values, k, v));

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {visibleFields.map((f) => {
        const err = fieldError(f.key, values[f.key]);
        const inputId = id + f.key;
        const errId = inputId + "-err";
        return (
          <div key={f.key} className={"min-w-0" + (f.key === "quant" ? " sm:col-span-2" : "")}>
            <label htmlFor={inputId} className="block text-sm font-semibold text-ink">
              {f.label}
              {f.hint ? <span className="font-normal text-muted"> ({f.hint})</span> : null}
            </label>
            {f.key === "engine" ? (
              <select id={inputId} required data-missing={!values.engine.trim()} value={values.engine} onChange={(e) => set("engine", e.target.value)} className="sort-select mt-1 w-full">
                <option value="">Choose an engine</option>
                {ENGINES.map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
            ) : (
              <input
                id={inputId}
                required={!f.optional}
                data-missing={!f.optional && !values[f.key].trim()}
                value={values[f.key]}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={f.placeholder}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={err ? "true" : undefined}
                aria-describedby={err ? errId : undefined}
                className="mt-1 h-10 w-full rounded-[10px] border border-line-strong bg-panel px-3 font-mono text-sm text-ink placeholder:text-muted"
              />
            )}
            {f.key === "quant" ? (
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common quant presets">
                {QUANT_PRESETS.map((q) => {
                  const active = values.quant.trim() === q;
                  return (
                    <button
                      key={q}
                      type="button"
                      onClick={() => set("quant", q)}
                      aria-pressed={active}
                      className="quant-chip"
                      data-active={active}
                    >
                      {q}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {f.key === "revision" && !err ? (
              <p className="mt-1 text-xs text-muted">{quick ? "An empty revision stays unverified." : "Enter a commit to pin the weights. Otherwise the CLI resolves the revision."}</p>
            ) : null}
            {err ? (
              <p id={errId} role="alert" className="mt-1 text-xs text-red">{err}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function RunCommand({ value, onChange, extra = [] }: Pick<Inputs, "value" | "onChange"> & { extra?: string[] }) {
  const { missing, ok } = runFieldStatus(value, true);
  const text = buildRunCommand(value, true, extra);
  const readyNote = value.revision.trim() ? "Command prepared" : "Command prepared · Uses the detected or latest revision";

  return (
    <div className="min-w-0 space-y-3">
      <RunInputs submit value={value} onChange={onChange} />
      {ok ? (
        <Command text={text} missing={missing} primaryWhenReady readyNote={readyNote} />
      ) : (
        <p role="alert" className="rounded-lg border border-red/40 bg-panel2 px-3 py-2 text-sm text-ink">
          Fix the highlighted field above to generate a safe shell command.
        </p>
      )}
    </div>
  );
}
