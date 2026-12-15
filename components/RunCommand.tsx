"use client";

import { useId, useState } from "react";
import { UVX } from "@/lib/site";
import { Command } from "./Command";
import { QUANT_RE, REPO_RE, SHA40_RE, commandValuesOk, ENGINES, portableCommandValue, shellQuote, validEngineUrl } from "@/lib/rowcheck";

export type RunFields = {
  baseUrl: string;
  modelRepo: string;
  revision: string;
  engine: string;
  quant: string;
  cooling: string;
};

type Field = {
  key: keyof RunFields;
  flag: string;
  label: string;
  placeholder: string;
  tokenPlaceholder: string;
  hint?: string;
  optional?: boolean;
};

const FIELDS: Field[] = [
  { key: "baseUrl", flag: "--base-url", label: "Engine URL", placeholder: "http://localhost:8000", tokenPlaceholder: "<engine-url>", hint: "leave blank for local detection", optional: true },
  { key: "modelRepo", flag: "--model-repo", label: "Model repo", placeholder: "Qwen/Qwen3-32B", tokenPlaceholder: "<model-repo>" },
  { key: "revision", flag: "--revision", label: "Revision", placeholder: "auto-resolved from HF HEAD", tokenPlaceholder: "<40-char-revision>", hint: "optional 40-char SHA", optional: true },
  { key: "engine", flag: "--engine", label: "Engine", placeholder: "vllm", tokenPlaceholder: "<engine>" },
  { key: "quant", flag: "--quant", label: "Quant", placeholder: "Q4_K_M", tokenPlaceholder: "<quant>" },
  { key: "cooling", flag: "--cooling", label: "Cooling", placeholder: "stock air", tokenPlaceholder: "<cooling>", hint: "required for an explicit submission" },
];

const QUANT_PRESETS = ["BF16", "FP8", "Q8_0", "Q4_K_M", "EXL3-3.0bpw", "AWQ-4bit"];

export function buildRunCommand(values: RunFields, submit: boolean, extra: string[] = []) {
  const head = UVX + " receiptbench run" + (submit ? " --submit" : "");
  const lines: string[] = [];
  for (const f of FIELDS) {
    if (f.key === "cooling" && !submit && !values.cooling.trim()) continue;
    const v = values[f.key].trim();
    if (f.optional && !v) continue;
    lines.push(f.flag + " " + (portableCommandValue(v) ?? shellQuote(f.tokenPlaceholder)));
  }
  return [head, ...lines, ...extra].join(" ");
}

function fieldError(key: keyof RunFields, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (key === "baseUrl" && !validEngineUrl(v)) return "Enter an HTTP or HTTPS server URL without credentials, query parameters or a fragment.";
  if (v.startsWith("-")) return "Start this value with a letter or number so the CLI can read it as a value.";
  if (!portableCommandValue(v)) return "Use plain text without shell punctuation, or leave the field blank if optional.";
  if (key === "modelRepo" && !REPO_RE.test(v)) return "Use org/model format (letters, digits, dot, dash, underscore).";
  if (key === "revision" && !SHA40_RE.test(v)) return "Leave blank to auto-resolve HEAD, or enter a 40-character hex commit SHA.";
  if (key === "quant" && !QUANT_RE.test(v)) return "Use 1–32 letters, digits, dots, dashes, underscores, or plus signs (no spaces).";
  return null;
}

export function runFieldStatus(values: RunFields, submit: boolean) {
  const visibleFields = submit ? FIELDS : FIELDS.filter((f) => f.key !== "cooling");
  const missing = visibleFields.filter((f) => !f.optional && !values[f.key].trim()).map((f) => f.label.toLowerCase());
  const invalid = visibleFields.filter(f => fieldError(f.key, values[f.key]));
  const ok = !invalid.length && commandValuesOk({
    modelRepo: values.modelRepo.trim(),
    revision: values.revision.trim(),
    engine: values.engine.trim(),
    quant: values.quant.trim(),
  });
  return { visibleFields, missing, invalid, ok };
}

export function RunCommand({
  submit = true,
  initial,
  value,
  extra = [],
  keygen = false,
  onChange,
}: {
  submit?: boolean;
  initial?: Partial<RunFields>;
  value?: RunFields;
  extra?: string[];
  keygen?: boolean;
  onChange?: (values: RunFields) => void;
}) {
  const id = useId();
  const [internal, setInternal] = useState<RunFields>({
    baseUrl: "",
    modelRepo: "",
    revision: "",
    engine: "",
    quant: "",
    cooling: "",
    ...initial,
  });
  const values = value ?? internal;

  const { visibleFields, missing, ok } = runFieldStatus(values, submit);
  const revTrim = values.revision.trim();
  const body = buildRunCommand(values, submit, extra);
  const text = keygen ? UVX + " receiptbench keygen\n" + body : body;
  const readyNote = revTrim
    ? "Ready to run"
    : "Ready to run · Revision auto-resolves from HF HEAD";

  const set = (k: keyof RunFields, v: string) => {
    const next = { ...values, [k]: v };
    if (!value) setInternal(next);
    onChange?.(next);
  };

  return (
    <div className="min-w-0 space-y-3">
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
                <p className="mt-1 text-xs text-muted">Leave blank and the CLI auto-resolves the latest Hugging Face commit SHA.</p>
              ) : null}
              {err ? (
                <p id={errId} role="alert" className="mt-1 text-xs text-red">{err}</p>
              ) : null}
            </div>
          );
        })}
      </div>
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
