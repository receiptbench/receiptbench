export function num(v: number | null | undefined, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function shortSha(s: string | undefined | null, n = 7) {
  return s ? s.slice(0, n) : "";
}

export function day(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

export function spreadPct(values: number[] | undefined) {
  if (!values || values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (!mean) return null;
  return Math.max(...values.map((v) => Math.abs(v - mean))) / mean;
}

export function modelName(r: { model_repo: string }) {
  return r.model_repo.split("/").pop() || r.model_repo;
}

export function modelParts(r: { model_repo: string }) {
  const i = r.model_repo.indexOf("/");
  return i > 0 ? { org: r.model_repo.slice(0, i), name: r.model_repo.slice(i + 1) } : { org: null, name: r.model_repo };
}

export function recipeLabel(url: string | undefined | null) {
  if (!url) return "";
  try {
    const u = new URL(url);
    const parts = u.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
    if (parts.length >= 2) return parts[1];
    if (parts.length === 1) return parts[0];
    return u.hostname;
  } catch {
    return url;
  }
}
