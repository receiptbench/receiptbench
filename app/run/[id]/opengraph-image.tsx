import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getRun } from "@/lib/data";
import { hardwareLabel } from "@/lib/hardware";
import { modelName, num } from "@/lib/format";
import { LEVELS, isRanked } from "@/lib/levels";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "ReceiptBench run card";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const found = await getRun((await params).id);
  // A4: Submitted runs are not shown on share cards until a maintainer promotes them.
  const run = found && (found.example || isRanked(found.cert_level)) ? found : null;
  const svg = await readFile(path.join(process.cwd(), "public/mark-dark.svg"));
  const mark = "data:image/svg+xml;base64," + svg.toString("base64");
  const val = (n: number | null | undefined, d = 0) => num(n, d) ?? "not recorded";
  const stats: [string, string][] = run
    ? [
        ["C1 tok/s", val(run.metrics.c1_draftable_toks)],
        ["Est. C4 tok/s", val(run.metrics.c4_agg_toks)],
        ["TTFT ms", val(run.metrics.ttft_ms_p50)],
        ["Tool grade · off", val(run.metrics.quality_score, 1)],
      ]
    : [];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0a0c0f", color: "#e9ecf0", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <img src={mark} width={72} height={72} alt="" />
          <div style={{ fontSize: 36, fontWeight: 600 }}>ReceiptBench</div>
          {run?.example ? <div style={{ marginLeft: "auto", fontSize: 24, color: "#ffb224" }}>Example data</div> : null}
        </div>
        {run ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 48 }}>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.05 }}>{modelName(run)}</div>
            <div style={{ fontSize: 32, color: "#a6adb8", marginTop: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {hardwareLabel(run.hardware.hardware_class, run.hardware.gpus) + "  |  " + run.quant + "  |  " + LEVELS[run.cert_level].label}
            </div>
            <div style={{ display: "flex", gap: 48, marginTop: 56 }}>
              {stats.map(([k, v]) => (
                <div key={k} style={{ display: "flex", flexDirection: "column" }}>
                  <div style={{ fontSize: 60, fontWeight: 600, color: k.startsWith("C1") ? "#d4b06a" : "#e9ecf0" }}>{v}</div>
                  <div style={{ fontSize: 24, color: "#a6adb8" }}>{k}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 56, marginTop: 80 }}>Run not found</div>
        )}
        <div style={{ marginTop: "auto", fontSize: 26, color: "#a6adb8" }}>{run ? "receiptbench.dev · @"+run.submitter+" · CC BY 4.0" : "receiptbench.dev"}</div>
      </div>
    ),
    size,
  );
}
