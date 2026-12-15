import { UVX } from "./site.ts";
import { QUANT_RE, REPO_RE, SHA40_RE, commandValuesOk, portableCommandValue, shellQuote, validEngineUrl } from "./rowcheck.ts";

export type RunFields = {
  baseUrl: string;
  modelRepo: string;
  servedModel: string;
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
  { key: "servedModel", flag: "--served-model", label: "Served model ID", placeholder: "Exact ID from /v1/models", tokenPlaceholder: "<served-model>", hint: "for aliases or multiple models", optional: true },
  { key: "revision", flag: "--revision", label: "Revision", placeholder: "Optional 40-character commit SHA", tokenPlaceholder: "<40-char-revision>", optional: true },
  { key: "engine", flag: "--engine", label: "Engine", placeholder: "vllm", tokenPlaceholder: "<engine>" },
  { key: "quant", flag: "--quant", label: "Quant", placeholder: "Q4_K_M", tokenPlaceholder: "<quant>" },
  { key: "cooling", flag: "--cooling", label: "Cooling", placeholder: "stock air", tokenPlaceholder: "<cooling>", hint: "required for an explicit submission" },
];

export function editField(values: RunFields, key: keyof RunFields, value: string): RunFields {
  const changedRepo = key === "modelRepo" && values.modelRepo.trim() && value.trim() !== values.modelRepo.trim();
  return { ...values, [key]: value, ...(changedRepo ? { revision: "", servedModel: "" } : {}) };
}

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

export function fieldError(key: keyof RunFields, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (key === "baseUrl" && !validEngineUrl(v)) return "Enter an HTTP or HTTPS server URL without credentials, query parameters or a fragment.";
  if (v.startsWith("-")) return "Start this value with a letter or number so the CLI can read it as a value.";
  if (!portableCommandValue(v)) return "Use plain text without shell punctuation, or leave the field blank if optional.";
  if (key === "modelRepo" && !REPO_RE.test(v)) return "Use org/model format (letters, digits, dot, dash, underscore).";
  if (key === "servedModel" && !/^[A-Za-z0-9._+:/@-]+$/.test(v)) return "Use the exact server ID with letters, digits or . _ + : / @ -";
  if (key === "revision" && !SHA40_RE.test(v)) return "Leave blank or enter a 40-character hex commit SHA.";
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
