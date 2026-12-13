import type { Metadata } from "next";
import { HardwareGuide } from "@/components/HardwareGuide";
import { getRuns } from "@/lib/data";
import { isRanked } from "@/lib/levels";

export const metadata: Metadata = { title: "Tested hardware" };
export const revalidate = 60;

export default async function Hardware() {
  const runs = (await getRuns()).filter((r) => isRanked(r.cert_level));
  return <HardwareGuide runs={runs} />;
}
