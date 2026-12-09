"use client";

import { useId, useState } from "react";
import { UVX } from "@/lib/site";
import { Command } from "./Command";
import { commandValuesOk, shellQuote } from "@/lib/rowcheck";

export type RunFields = { baseUrl: string; modelRepo: string; revision: string; engine: string; quant: string };
type Field = { key: keyof RunFields; flag: string; label: string; placeholder: string; hint?: string };

const FIELDS: Field[] = [
  { key: "baseUrl", flag: "--base-url", label: "Engine URL", placeholder: "<engine-url>", hint: "Your engine's URL" },
  { key: "modelRepo", flag: "--model-repo", label: "Model repo", placeholder: "<model-repo>" },
  { key: "revision", flag: "--revision", label: "Revision", placeholder: "<40-char-revision>", hint: "40-character commit" },
  { key: "engine", flag: "--engine", label: "Engine", placeholder: "<engine>" },
  { key: "quant", flag: "--quant", label: "Quant", placeholder: "<quant>" },
];

const ENGINES = ["vllm", "sglang", "llamacpp", "mlx", "other"];

export function buildRunCommand(values: RunFields, submit: boolean, extra: string[] = []) {
  const head = UVX + " receiptbench run" + (submit ? " --submit" : "");
  const lines = FIELDS.map((f) => {
    const v = values[f.key].trim();
    return "  " + f.flag + " " + (v ? shellQuote(v) : shellQuote(f.placeholder));
  });
  return [head, ...lines, ...extra.map((e) => "  " + e)].join(" \\\n");
}

export function RunCommand({ submit = true, initial, extra = [], keygen = false }: { submit?: boolean; initial?: Partial<RunFields>; extra?: string[]; keygen?: boolean }) {
  const id = useId();
  const [values, setValues] = useState<RunFields>({ baseUrl: "", modelRepo: "", revision: "", engine: "", quant: "", ...initial });
  const missing = FIELDS.filter((f) => !values[f.key].trim() || (f.key === "revision" && !/^[0-9a-f]{40}$/i.test(values.revision.trim())));
  const ok = commandValuesOk({ modelRepo: values.modelRepo.trim(), revision: values.revision.trim(), engine: values.engine.trim(), quant: values.quant.trim() });
  const body = buildRunCommand(values, submit, extra);
  const text = keygen ? UVX + " receiptbench keygen\n" + body : body;

  const set = (k: keyof RunFields, v: string) => setValues((prev) => ({ ...prev, [k]: v }));

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="min-w-0">
            <label htmlFor={id + f.key} className="block text-sm font-semibold text-muted">
              {f.label}
              {f.hint ? <span className="font-normal"> ({f.hint})</span> : null}
            </label>
            {f.key === "engine" ? (
              <select id={id + f.key} value={values.engine} onChange={(e) => set("engine", e.target.value)} className="sort-select mt-1 w-full">
                <option value="">Choose an engine</option>
                {ENGINES.map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
            ) : (
              <input
                id={id + f.key}
                value={values[f.key]}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={f.placeholder}
                spellCheck={false}
                autoComplete="off"
                className="mt-1 h-10 w-full rounded-[10px] border border-line-strong bg-panel px-3 font-mono text-sm text-ink placeholder:text-gold"
              />
            )}
          </div>
        ))}
      </div>
      {ok ? (
        <Command text={text} missing={missing.map((f) => f.label.toLowerCase())} />
      ) : (
        <p role="alert" className="text-sm text-muted">The command is hidden because a value has characters that are not allowed. Use letters, digits, dot, dash, underscore (and one slash in the model repo), and a 40-character revision.</p>
      )}
    </div>
  );
}
