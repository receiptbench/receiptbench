import { EXAMPLE_RUNS } from "./examples";
import { effectiveLevel } from "./levels";
import { SITE } from "./site";
import type { Run, Submission } from "./types";

const HF = "https://huggingface.co";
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
  const r = x as Run;
  return !!r && typeof r.run_id === "string" && typeof r.model_repo === "string" && typeof r.submitter === "string" && !!r.hardware && !!r.software && !!r.metrics;
}

export async function getRuns(): Promise<Run[]> {
  if (examplesEnabled()) return EXAMPLE_RUNS;
  const res = await get(`${HF}/datasets/${SITE.dataset}/resolve/main/runs.jsonl`);
  if (!res) return [];
  const rows: Run[] = [];
  for (const line of (await res.text()).split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (isRun(row)) rows.push({ ...row, example: false, cert_level: effectiveLevel(row) });
    } catch {}
  }
  return rows;
}

export async function getRun(id: string) {
  return (await getRuns()).find((r) => r.run_id === id) ?? null;
}

export async function getSubmissions(): Promise<Submission[]> {
  if (examplesEnabled()) return [];
  const res = await get(`${HF}/api/datasets/${SITE.dataset}/discussions`);
  if (!res) return [];
  try {
    const data = (await res.json()) as { discussions?: { num: number; title: string; isPullRequest: boolean; status: string; createdAt: string; author?: { name?: string } }[] };
    return (data.discussions ?? [])
      .filter((d) => d.isPullRequest && d.status === "open")
      .map((d) => ({ num: d.num, title: d.title, author: d.author?.name ?? "unknown", createdAt: d.createdAt, url: `${SITE.datasetUrl}/discussions/${d.num}` }));
  } catch {
    return [];
  }
}
