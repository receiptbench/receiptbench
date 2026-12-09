import { EXAMPLE_RUNS } from "./examples";
import { checkRow } from "./rowcheck";
import { effectiveLevel } from "./levels";
import { datasetId, datasetUrl } from "./site";
import type { Run, Submission } from "./types";

/** Hub base URL. Tests may point it at a local fake, and never in production. */
const HF = (() => {
  const v = process.env.RECEIPTBENCH_HF_BASE;
  return v && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(v) && process.env.VERCEL_ENV !== "production" ? v : "https://huggingface.co";
})();
const REVALIDATE = 600;

export function examplesEnabled() {
  return process.env.RECEIPTBENCH_EXAMPLES === "1" && process.env.VERCEL_ENV !== "production";
}

async function get(url: string) {
  try {
    const res = await fetch(url, { next: { revalidate: REVALIDATE }, signal: AbortSignal.timeout(8000) });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

function isRun(x: unknown): x is Run {
  return checkRow(x) && !(x as { hidden?: boolean }).hidden;
}

async function getDatasetRuns(): Promise<Run[]> {
  const res = await get(`${HF}/datasets/${datasetId()}/resolve/main/runs.jsonl`);
  if (!res) return [];
  const rows: Run[] = [];
  const seen = new Set<string>();
  for (const line of (await res.text()).split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (isRun(row) && !seen.has(row.run_id)) {
        seen.add(row.run_id);
        // Free text the site never shows is dropped here, so it is not shipped to browsers in the page data either.
        const { notes: _notes, ...rest } = row as Run & { notes?: string };
        const { cooling: _cooling, ...hardware } = rest.hardware as Run["hardware"] & { cooling?: string };
        void _notes;
        void _cooling;
        rows.push({ ...rest, hardware, example: false, cert_level: effectiveLevel(row) });
      }
    } catch {}
  }
  return rows;
}

/** Real rows from the dataset. On Preview with examples on, the example runs are added after them. */
export async function getRuns(): Promise<Run[]> {
  const rows = await getDatasetRuns();
  if (!examplesEnabled()) return rows;
  const ids = new Set(rows.map((r) => r.run_id));
  return [...rows, ...EXAMPLE_RUNS.filter((r) => !ids.has(r.run_id))];
}

export async function getRun(id: string) {
  return (await getRuns()).find((r) => r.run_id === id) ?? null;
}

/** Untrusted text from the Hub: no control characters, one line, capped. React escapes it on render. */
function clip(s: unknown, max: number): string {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 3).trimEnd() + "..." : t || "untitled";
}

export async function getSubmissions(): Promise<Submission[]> {
  const res = await get(`${HF}/api/datasets/${datasetId()}/discussions`);
  if (!res) return [];
  try {
    const data = (await res.json()) as { discussions?: { num: number; title: string; isPullRequest: boolean; status: string; createdAt: string; author?: { name?: string } }[] };
    return (data.discussions ?? [])
      .filter((d) => d.isPullRequest && d.status === "open")
      .filter((d) => Number.isInteger(d.num) && d.num > 0)
      .map((d) => ({ num: d.num, title: clip(d.title, 120), author: clip(d.author?.name ?? "unknown", 40), createdAt: d.createdAt, url: datasetUrl() + "/discussions/" + d.num }));
  } catch {
    return [];
  }
}
