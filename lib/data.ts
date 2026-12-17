import { EXAMPLE_RUNS } from "./examples";
import {
  BUNDLE2_METRIC_KEYS,
  checkRow,
  resolvePublishedDivision,
  sanitizeBundle2Disclosure,
  sanitizeBundle2Telemetry,
  sanitizeDivisionEvidence,
  sanitizeVisionStatus,
} from "./rowcheck";
import { effectiveLevel } from "./levels";
import { datasetId, datasetUrl, DEFAULT_DATASET } from "./site";
import type { Run, Submission } from "./types";
import archive from "./archive-evidence.json";
import { readEvidence } from "./evidence";
import { inferFidelityTier } from "./fidelity";
import { inferDivision } from "./divisions";

/** Hub base URL. Tests may point it at a local fake, and never in production. */
const HF = (() => {
  const v = process.env.RECEIPTBENCH_HF_BASE;
  return v && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(v) && process.env.VERCEL_ENV !== "production" ? v : "https://huggingface.co";
})();
const REVALIDATE = 60;

export function examplesEnabled() {
  return process.env.RECEIPTBENCH_EXAMPLES === "1" && process.env.VERCEL_ENV !== "production";
}

function get(url: string) {
  return fetch(url, { next: { revalidate: REVALIDATE }, signal: AbortSignal.timeout(8000) });
}

function isRun(x: unknown): x is Run {
  return checkRow(x) && !(x as { hidden?: boolean }).hidden;
}

async function getDatasetRuns(): Promise<Run[]> {
  const res = await get(`${HF}/datasets/${datasetId()}/resolve/main/runs.jsonl`);
  if (res.status === 404 && res.headers.get("x-error-code") === "EntryNotFound") return [];
  // A failed regeneration keeps the last good ISR page. An empty response would overwrite it.
  if (!res.ok) throw new Error(`Results dataset unavailable (${res.status})`);
  const rows: Run[] = [];
  const seen = new Set<string>();
  for (const line of (await res.text()).split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (isRun(row) && !seen.has(row.run_id)) {
        seen.add(row.run_id);
        // Free text and derived client fields are dropped here so they are never shipped raw or spoofed.
        const rawRow = row as Run & {
          notes?: string;
          v08_telemetry?: unknown;
        };
        const {
          notes,
          inferred_division: _inferredDivision,
          division_reason: _divisionReason,
          division: rawDivision,
          division_evidence: rawDivisionEvidence,
          disclosure: rawDisclosure,
          bundle2_telemetry: rawBundle2Telemetry,
          v08_telemetry: _v08Telemetry,
          vision_status: rawVisionStatus,
          probed_context_window: _rawProbedCtx,
          native_context_window: rawNativeCtx,
          setup_completeness: _rawSetupComp,
          model_total_params_b: rawTotalParams,
          model_active_params_b: rawActiveParams,
          single_mode_model: _rawSingleMode,
          ...rest
        } = rawRow;
        const { cooling: _cooling, ...hardware } = rest.hardware as Run["hardware"] & { cooling?: string };
        void _inferredDivision;
        void _divisionReason;
        void _v08Telemetry;
        void _rawProbedCtx;
        void _rawSetupComp;
        void _rawSingleMode;
        void _cooling;
        const isDefault = datasetId() === DEFAULT_DATASET;
        const isV2 = row.bundle_format === "receiptbench-bundle/2";
        const bundle2_telemetry = isV2 ? sanitizeBundle2Telemetry(rawBundle2Telemetry) : undefined;
        const disclosure = isV2 ? sanitizeBundle2Disclosure(rawDisclosure, bundle2_telemetry, row.hardware) : undefined;
        const division_evidence = isV2 && disclosure ? sanitizeDivisionEvidence(rawDivisionEvidence) : undefined;
        const vision_status = isV2 ? sanitizeVisionStatus(rawVisionStatus) : undefined;
        const probed_context_window =
          isV2 && bundle2_telemetry?.probed_ctx_source === "usage" && typeof bundle2_telemetry.probed_context_window === "number"
            ? bundle2_telemetry.probed_context_window
            : undefined;
        const native_context_window = isV2
          ? (typeof bundle2_telemetry?.native_context_window === "number"
              ? bundle2_telemetry.native_context_window
              : (typeof rawNativeCtx === "number" ? rawNativeCtx : undefined))
          : undefined;
        const setup_completeness = isV2 && disclosure ? (disclosure.setup_completeness ?? undefined) : undefined;
        const model_total_params_b = isV2 && typeof rawTotalParams === "number" ? rawTotalParams : undefined;
        const model_active_params_b = isV2 && typeof rawActiveParams === "number" &&
          (model_total_params_b === undefined || rawActiveParams <= model_total_params_b) ? rawActiveParams : undefined;
        const single_mode_model = isV2 && typeof disclosure?.single_mode_model === "boolean"
          ? disclosure.single_mode_model
          : undefined;
        const metrics = isV2 ? rest.metrics : (() => {
          const clean = { ...rest.metrics };
          for (const k of BUNDLE2_METRIC_KEYS) delete clean[k];
          return clean;
        })();
        // The original index lacks timing fields. Match validated historical projections
        // by both ID and bundle digest, only after the live listing passes visibility checks.
        const entry = isDefault && typeof row.bundle_sha256 === "string"
          ? (archive as Record<string, { id: string; data: unknown }>)[row.bundle_sha256] : undefined;
        const evidence = readEvidence(row, entry?.id === row.run_id ? entry.data : row.evidence);
        const { engine, engine_version, stack_hash, spec_decoding, launch_args } = row.software;
        const software = { engine, engine_version, stack_hash, spec_decoding };
        const inferred_fidelity = inferFidelityTier(row.quant, launch_args);
        const computed = inferDivision({ ...rest, disclosure, notes, software: row.software }, isDefault);
        const resolved = resolvePublishedDivision(isV2, rawDivision, computed);
        const inferred_division = resolved.division;
        const division_reason = resolved.reason;
        rows.push({
          ...rest,
          metrics,
          ...(disclosure ? { disclosure } : {}),
          ...(bundle2_telemetry ? { bundle2_telemetry } : {}),
          ...(division_evidence ? { division_evidence } : {}),
          ...(vision_status ? { vision_status } : {}),
          ...(probed_context_window !== undefined ? { probed_context_window } : {}),
          ...(native_context_window !== undefined ? { native_context_window } : {}),
          ...(setup_completeness ? { setup_completeness } : {}),
          ...(model_total_params_b !== undefined ? { model_total_params_b } : {}),
          ...(model_active_params_b !== undefined ? { model_active_params_b } : {}),
          ...(single_mode_model !== undefined ? { single_mode_model } : {}),
          evidence,
          hardware,
          software,
          inferred_fidelity,
          inferred_division,
          division_reason,
          example: false,
          cert_level: effectiveLevel(row),
        });
      }
    } catch {}
  }
  return rows;
}

/** Real rows from the dataset. On Preview with examples on, the example runs are added after them. */
export async function getRuns(): Promise<Run[]> {
  if (!examplesEnabled()) return getDatasetRuns();
  const rows = await getDatasetRuns().catch(() => [] as Run[]);
  const ids = new Set(rows.map((r) => r.run_id));
  return [...rows, ...EXAMPLE_RUNS.filter((r) => !ids.has(r.run_id))];
}

export async function getRun(id: string) {
  return (await getRuns()).find((r) => r.run_id === id) ?? null;
}

/** Untrusted text from the Hub: no control characters, one line, capped. React escapes it on render. */
function clip(s: unknown, max: number): string {
  const t = (typeof s === "string" ? s : "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 3).trimEnd() + "..." : t || "untitled";
}

function parseDiscussion(value: unknown): Submission | null {
  if (!value || typeof value !== "object") return null;
  const d = value as { num: number; title: unknown; isPullRequest: unknown; status: unknown; createdAt: unknown; author?: { name?: unknown } };
  if (d.isPullRequest !== true || !Number.isSafeInteger(d.num) || d.num < 1) return null;
  if (d.status !== "open" && d.status !== "closed" && d.status !== "merged" && d.status !== "draft") return null;
  const createdAt = typeof d.createdAt === "string" && Number.isFinite(Date.parse(d.createdAt)) ? d.createdAt : undefined;
  return { num: d.num, title: clip(d.title, 120), author: clip(d.author?.name ?? "unknown", 40), createdAt, status: d.status, url: `${datasetUrl()}/discussions/${d.num}` };
}

/** A PR lookup includes older submissions. The default view also shows open PRs outside the recent page. */
export async function getSubmissions(pr?: number): Promise<Submission[]> {
  const endpoint = `${HF}/api/datasets/${datasetId()}/discussions`;
  if (pr !== undefined) {
    const res = await get(`${endpoint}/${pr}`);
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Submission status unavailable (${res.status})`);
    const d = parseDiscussion(await res.json());
    return d?.num === pr ? [d] : [];
  }

  const load = async (query: string) => {
    const res = await get(endpoint + query);
    if (!res.ok) throw new Error(`Submission status unavailable (${res.status})`);
    const data = await res.json();
    if (!Array.isArray(data?.discussions)) throw new Error("Submission status response is invalid");
    return (data.discussions as unknown[]).map(parseDiscussion).filter((d): d is Submission => d !== null);
  };
  const [open, recent] = await Promise.all([load("?type=pull_request&status=open"), load("?type=pull_request")]);
  return [...new Map([...open, ...recent].map((d) => [d.num, d])).values()];
}
