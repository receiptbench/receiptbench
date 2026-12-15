"use client";

import { useEffect, useRef, useState } from "react";
import { name, ref, rig } from "@/lib/board";
import { engineFullLabel } from "@/lib/hardware";
import { localFields, localRun, setupText } from "@/lib/local-run";
import { CLI_VERSION } from "@/lib/site";
import type { Run } from "@/lib/types";
import { CommandText } from "./Command";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";
import { RunInputs } from "./RunCommand";
import { SetupCheck } from "./TaskEvidence";

export function LocalRun({ run }: { run: Run }) {
  const [quick, setQuick] = useState(false);
  const [fields, setFields] = useState(() => localFields(run));
  const [editing, setEditing] = useState(!!run.example);
  const inputs = useRef<HTMLDivElement>(null);
  const focusError = useRef(false);
  useEffect(() => {
    if (!editing || !focusError.current) return;
    focusError.current = false;
    const target = inputs.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      inputs.current?.querySelector<HTMLElement>('[data-missing="true"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, [editing]);
  const { command, prompt, missing } = localRun(run, fields, quick);
  const original = localFields(run);
  const changed = (Object.keys(original) as (keyof typeof original)[]).some(k => fields[k] !== original[k]);
  const server = [rig(run), run.hardware.parallelism, engineFullLabel(run.software.engine, run.software.engine_version), run.quant];
  return (
    <section id="run-setup" tabIndex={-1} className="card rb local-run" aria-labelledby="local-run-title">
      <div className="rb-row spread">
        <h2 id="local-run-title">Run {ref(run)} locally</h2>
        <span className="local-tag"><Icon name="terminal" size={16} /> No upload</span>
      </div>
      <div>
        <strong>{name(run)}{changed && " · Original setup"}</strong>
        <p className="rb-small">{server.filter(Boolean).join(" · ")}</p>
      </div>
      {run.example ? (
        <p className="local-warning">Example only. Enter a real model repository and confirm your server settings.</p>
      ) : run.recipe_url ? (
        <p>Start a matching model server first. <a className="rb-link" href={run.recipe_url} target="_blank" rel="noopener noreferrer">
          Contributor’s setup guide ↗
        </a></p>
      ) : (
        <p className="local-warning"><strong>Partial setup · Start a matching model server first.</strong>{" "}
          The contributor didn’t share startup instructions.</p>
      )}
      <div className="local-modes" role="group" aria-label="Local run type">
        <button aria-pressed={!quick} onClick={() => setQuick(false)}>
          Full benchmark<small>20–35 min or more</small>
        </button>
        <button aria-pressed={quick} onClick={() => setQuick(true)}>
          Quick test<small>2–3 min · unranked</small>
        </button>
      </div>
      <div className="rb-row spread local-controls">
        <button className="rb-row" aria-expanded={editing} aria-controls="local-fields" onClick={() => setEditing(!editing)}>
          <Icon name="terminal" size={16} />{editing ? "Hide settings" : "Check or edit setup"}
        </button>
        <CopyButton text={setupText(run)} label={changed ? "Copy original setup" : "Copy setup"} />
      </div>
      <div id="local-fields" hidden={!editing} ref={inputs}>
        <div className="rb-stack">
          <p className="rb-small">
            On multi-model servers, pin the revision and check context length. CLI {CLI_VERSION} can read context from the first model.
            Match the engine build, cache precision, template and draft model separately.
            {" "}Interconnect · {run.hardware.interconnect || "Unknown"}. Original CLI · {run.cli_version || "Unknown"}.
            {" "}Command uses CLI {CLI_VERSION}.
          </p>
          {!run.example && <a className="rb-link" href={"https://huggingface.co/" + run.model_repo + "/tree/" + run.model_revision}>
            Original revision · {run.model_revision}
          </a>}
          <RunInputs value={fields} onChange={setFields} quick={quick} />
          {changed && <button className="rb-link self-start" onClick={() => setFields(original)}>Restore original settings</button>}
          <SetupCheck key={JSON.stringify(fields)} />
        </div>
      </div>
      <div role="status" className="rb-small">
        {!command ? "Fix the highlighted settings to prepare your command." : missing.length
          ? "Still needed · " + missing.join(", ") : (
          <>
            {changed && <strong>Using edited settings. </strong>}
            {!fields.servedModel.trim() && "For aliases or multiple models, set the served ID first. "}
            {quick ? "Quick tests cannot be submitted." : "Enter your cooling details when prompted."}
            {!fields.revision.trim() && (quick ? " Revision unverified." : " Revision will be resolved at run time.")}
          </>
        )}
      </div>
      {(!command || !!missing.length) && !editing &&
        <button className="rb-link self-start" onClick={() => {
          focusError.current = true;
          setEditing(true);
        }}>Edit missing or invalid settings</button>}
      {command && <>
        <div className="local-actions">
          <CopyButton text={command} label={prompt ? "Copy command" : "Copy template"} primary={!!prompt} />
          {prompt && <CopyButton text={prompt} label="Copy agent prompt" />}
        </div>
        <pre className="cmd" tabIndex={0} role="region" aria-label="Local benchmark command"><code><CommandText text={command} /></code></pre>
        {prompt && <details>
          <summary>Preview agent prompt</summary>
          <p className="rb-small whitespace-pre-wrap">{prompt}</p>
        </details>}
      </>}
    </section>
  );
}
