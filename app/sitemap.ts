import type { MetadataRoute } from "next";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";
import { SITE } from "@/lib/site";

export const revalidate = 60;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE.url.replace(/\/$/, "");
  const pages = ["", "/hardware", "/dual-spark", "/about", "/standard", "/submit", "/compare", "/scoring-preview", "/changelog", "/credits"].map((p) => ({ url: base + p }));
  const runs = (await getRuns()).filter((r) => !r.example && isRanked(r.cert_level));
  return [...pages, ...runs.map((r) => ({ url: base + "/run/" + encodeURIComponent(r.run_id), lastModified: r.submitted_at }))];
}
