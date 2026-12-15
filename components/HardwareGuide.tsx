"use client";
import { useState } from "react";
import Link from "next/link";
import { HARDWARE, hardwareLabel } from "@/lib/hardware";
import { name, runTitle, ref, rig, engine } from "@/lib/board";
import type { Run } from "@/lib/types";
import { Glyph, Mark, Select } from "./BoardControls";

export function HardwareGuide({ runs }: { runs: Run[] }) {
  const groups = [...new Set(runs.map((r) => r.hardware.hardware_class))]
    .map((hw) => ({ hw, rs: runs.filter((r) => r.hardware.hardware_class === hw) }))
    .sort((a, b) => b.rs.length - a.rs.length);
  const models = [...new Set(runs.map(name))].sort();
  const [model, setModel] = useState(models[0] ?? "");
  const [hw, setHw] = useState<string>(groups[0]?.hw ?? "custom");
  const hits = runs.filter((r) => r.hardware.hardware_class === hw && name(r) === model);
  return (
    <article className="rb rb-stack rb-home">
      <h1>What runs on my hardware?</h1>
      <p>
        Choose a tested setup to see its results. Check the exact model revision, quantization and server before
        trying it.
      </p>
      <div className="rb-pair">
        {groups.map(({ hw, rs }) => (
          <section key={hw} className="rb-card rb-pad rb-stack">
            <div className="rb-row spread">
              <h2 className="rb-row">
                <Mark k="server" size={22} />
                {hardwareLabel(hw)}
              </h2>
              <span className="rb-chip">Tested here</span>
            </div>
            <p>
              {rs.length === 1 ? "One observation. No head-to-head ranking." : rs.length + " receipts"} ·{" "}
              {new Set(rs.map((r) => r.submitter.toLowerCase())).size === 1
                ? "1 contributor"
                : new Set(rs.map((r) => r.submitter.toLowerCase())).size + " contributors"}
            </p>
            {rs.map((r) => (
              <Link className="rb-row spread rb-note" key={r.run_id} href={"/run/" + r.run_id + "?hw=" + hw}>
                <span className="rb-row">
                  <Glyph r={r} />
                  <strong>{runTitle(r)}</strong>
                  {ref(r)}
                </span>
                <span>
                  {hw === "custom" ? rig(r) + " · " : ""}
                  {engine(r)} · {r.quant} · {r.model_revision.slice(0, 9)} ›
                </span>
              </Link>
            ))}
            <Link className="rb-btn primary" style={{ marginTop: "auto" }} href={"/?hw=" + hw}>
              View results <Mark k="arrow" />
            </Link>
          </section>
        ))}
      </div>
      <section className="rb-card rb-pad rb-stack">
        <h2>Check another setup</h2>
        {!!models.length && (
          <div className="rb-row">
            <Select
              title="Hardware class"
              options={Object.fromEntries(Object.entries(HARDWARE).map(([k, x]) => [k, x.label]))}
              value={hw}
              onChange={setHw}
            />
            <Select
              title="Model family"
              options={Object.fromEntries(models.map((m) => [m, m]))}
              value={model}
              onChange={setModel}
            />
          </div>
        )}
        <p role="status">
          {hits.length && hw !== "custom"
            ? "Tested here · review the exact setup."
            : "Unknown · no confirmed match for this hardware. This does not rule out compatibility."}
        </p>
        <div className="rb-row">
          {hits.map((r) => (
            <Link key={r.run_id} className="rb-link" href={"/run/" + r.run_id + "?hw=" + hw + "#setup"}>
              {rig(r)} · Setup {ref(r)}
            </Link>
          ))}
        </div>
        <p className="rb-note">
          A tested configuration only confirms a reported run. Memory fit depends on weights, context, sessions,
          cache and runtime overhead. We have no memory fit estimates or energy per successful task.
        </p>
        <Link className="rb-link" href="/submit">
          Add your hardware
        </Link>
      </section>
    </article>
  );
}
