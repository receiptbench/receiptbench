import type { MetadataRoute } from "next";
import { getRuns } from "@/lib/data";
import { SITE } from "@/lib/site";

export const revalidate = 600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE.url.replace(/\/$/, "");
  const pages = ["", "/about", "/standard", "/submit", "/compare", "/changelog", "/credits"].map((p) => ({ url: base + p }));
  const runs = (await getRuns()).filter((r) => !r.example);
  return [...pages, ...runs.map((r) => ({ url: base + "/run/" + encodeURIComponent(r.run_id), lastModified: r.submitted_at }))];
}
