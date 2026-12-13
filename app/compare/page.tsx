import type { Metadata } from "next";
import { connection } from "next/server";
import { Comparison } from "@/components/Comparison";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";
import { datasetUrl } from "@/lib/site";

export const metadata: Metadata = { title: "Compare receipts" };

export default async function Compare() {
  await connection();
  const runs = (await getRuns()).filter((r) => isRanked(r.cert_level));
  return <Comparison runs={runs} dataset={datasetUrl()} />;
}
