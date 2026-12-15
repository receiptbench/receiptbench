"use client";

import { useEffect, useRef, useState } from "react";
import { CHECK_VERSIONS, MODEL_SOURCE_PROMPT, UVX } from "@/lib/site";
import { Command } from "./Command";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";
import { RunCommand } from "./RunCommand";
import { buildRunCommand, runFieldStatus, type RunFields } from "@/lib/run-command";

const EMPTY_FIELDS: RunFields = {
  baseUrl: "",
  modelRepo: "",
  servedModel: "",
  revision: "",
  engine: "",
  quant: "",
  cooling: "",
};

const EXAMPLE_FIELDS: RunFields = {
  baseUrl: "http://localhost:8000",
  modelRepo: "Qwen/Qwen3-32B",
  servedModel: "",
  revision: "",
  engine: "vllm",
  quant: "Q4_K_M",
  cooling: "stock air",
};

function buildAgentPrompt(values: RunFields, dsFlag: string, hasCustom: boolean) {
  const extra = dsFlag ? [dsFlag.trim()] : [];
  const cmd = hasCustom
    ? buildRunCommand(values, true, extra)
    : `${UVX} receiptbench run --submit${dsFlag}`;

  const step1 = hasCustom
    ? "1. Confirm the flags below with me (and ask for --cable if this is a multi-box rig)."
    : "1. Check which local OpenAI-compatible server is running (ports 8000, 8080, 11434, 1234, 30000) and confirm my model repo, engine, quant, and cooling (plus cable if multi-box).";

  return `Submit my local AI benchmark run to ReceiptBench (receiptbench.dev).
Follow https://receiptbench.dev/agents.md and verify the CLI and benchmark versions first.
${CHECK_VERSIONS}
${step1}
Confirm the exact served model ID from /v1/models. For aliases or multiple models, use --served-model with that ID. Pin the revision and confirm the context length matches the intended model.
2. Run this command in an interactive terminal with Python 3.11 or later.
${cmd}
3. If a Hugging Face sign-in code appears during preflight, stop and let me approve it. On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize. Never ask for, read or print tokens or keys.
4. ${MODEL_SOURCE_PROMPT}
5. Show me the validation checklist and the Markdown receipt table. If anything fails, tell me how to fix it and do not submit.
6. Pause for my review of the full archive and let me approve publication in the terminal. Never pass --yes. Send me the pull request link if approved.`;
}

export function SubmitFlow({ dsFlag }: { dsFlag: string }) {
  const [quick,setQuick]=useState(true);
  const [mode, setMode] = useState<"terminal" | "agent">("terminal");
  const [values, setValues] = useState<RunFields>(EMPTY_FIELDS);
  const [showFlags, setShowFlags] = useState(false);
  const builder = useRef<HTMLDivElement>(null);
  const focusProblem = useRef(false);
  useEffect(() => {
    if (!focusProblem.current || !builder.current) return;
    focusProblem.current = false;
    const field = builder.current.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      builder.current.querySelector<HTMLElement>('[data-missing="true"]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center" });
  }, [mode, showFlags]);

  const hasAny = Object.values(values).some((v) => v.trim().length > 0);
  const oneLineCmd = `${UVX} receiptbench run --submit${dsFlag}`;
  const { ok, missing, invalid } = runFieldStatus(values, true);
  const agentPrompt = hasAny && (!ok || missing.length) ? null : buildAgentPrompt(values, dsFlag, hasAny);
  const extra = dsFlag ? [dsFlag.trim()] : [];

  return (
    <section aria-label="Submission methods" className="space-y-6">
      <div className="rb rb-card rb-pad rb-stack">
        <div className="rb-switch" role="group" aria-label="Run type">
          <button aria-pressed={quick} onClick={()=>setQuick(true)}>Local test</button>
          <button aria-pressed={!quick} onClick={()=>setQuick(false)}>Certified run</button>
        </div>
        <div role="status">{quick?"About 2–3 minutes. This check stays local and cannot be submitted.":"Allow 20–35 minutes or longer. A signed bundle becomes public if you approve the upload."}</div>
        {!quick && <details><summary>Preview public fields</summary>
          <p>A public bundle includes your contributor name, model revision, hardware, software settings, metadata, benchmark outputs and logs. It can include upstream repository IDs and your model selection. Review the original files before you approve. The terminal preview can shorten large files.</p>
        </details>}
        {quick&&<>
          <p>Start the local model server, then run this command. Check the detected hardware and endpoint before starting a full run.</p>
          <Command text={UVX+" receiptbench run --quick"} label="Copy local command" />
        </>}
      </div>
      {!quick&&<div className="card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto" role="group" aria-label="Choose how to run ReceiptBench">
            <button
              type="button"
              aria-pressed={mode === "terminal"}
              data-active={mode === "terminal"}
              onClick={() => setMode("terminal")}
              className="quickpick justify-center"
            >
              <Icon name="terminal" size={15} />
              Terminal
            </button>
            <button
              type="button"
              aria-pressed={mode === "agent"}
              data-active={mode === "agent"}
              onClick={() => setMode("agent")}
              className="quickpick justify-center"
            >
              <Icon name="bot" size={15} />
              Coding agent
            </button>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted">
            <Icon name="calendar-clock" size={14} className="text-gold" />
            Certified run · timing depends on your setup
          </span>
        </div>

        {mode === "terminal" ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-ink">Run the full benchmark</h2>
              <p className="max-w-prose text-sm text-muted">
                Start your local model server first. Have the model repository, engine, quantization and cooling details ready. On a multi-box system, include the cable. Check the public files, logs and metadata for private information before approving an upload under CC BY 4.0.
              </p>
            </div>

            {!showFlags && !hasAny && <Command
              text={oneLineCmd}
              label="Copy Certified command"
              missing={[]}
              primaryWhenReady
              readyNote="Detect local settings and confirm missing details"
            />}

            <p className="text-sm text-muted">If prompted by Hugging Face, choose “Do not grant access to any of your organizations” before authorizing. Review warnings separately. Only approve a passing bundle that you want public. Keep your pull request number.</p>
            <ol className="grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
              <li className="rounded-lg bg-panel2 px-3.5 py-3">
                <span className="font-mono text-xs font-semibold text-gold">01 · PREFLIGHT</span>
                <p className="mt-1 text-ink">Checks sign-in, the model list, streaming chat and model source. If asked about the upstream model, choose one or press Enter for Unknown.</p>
              </li>
              <li className="rounded-lg bg-panel2 px-3.5 py-3">
                <span className="font-mono text-xs font-semibold text-gold">02 · BENCHMARK (~20–35m+)</span>
                <p className="mt-1 text-ink">Runs pinned <code className="font-mono text-xs">sparklab</code> (45s window × 3 repeats) + <code className="font-mono text-xs">tool-eval-bench</code> Hard Mode.</p>
              </li>
              <li className="rounded-lg bg-panel2 px-3.5 py-3">
                <span className="font-mono text-xs font-semibold text-gold">03 · RECEIPT &amp; PR</span>
                <p className="mt-1 text-ink">Signs one <code className="font-mono text-xs">.rbz</code> and shows your results. Approve the upload in the terminal to open a pull request.</p>
              </li>
            </ol>

            <div className="border-t border-line pt-4">
              <button
                type="button"
                aria-expanded={showFlags}
                onClick={() => setShowFlags((v) => !v)}
                className="btn-ghost whitespace-normal px-0 text-left text-sm"
              >
                <Icon name={showFlags ? "chevron-down" : "chevron-right"} size={16} />
                {showFlags ? "Hide explicit flags builder" : hasAny ? "Show your custom command" : "Need explicit flags for a script or headless rig?"}
              </button>

              {showFlags ? (
                <div ref={builder} className="mt-4 space-y-3 rounded-xl border border-line bg-panel2/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-muted">Use the exact served ID for aliases or multiple models. Pin the revision and check the context length on multi-model servers. Upload still requires confirmation.</p>
                    <div className="flex items-center gap-2">
                      {hasAny ? (
                        <button type="button" onClick={() => setValues(EMPTY_FIELDS)} className="quant-chip">
                          Clear
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setValues(EXAMPLE_FIELDS)}
                        className="quant-chip"
                        data-active={
                          values.baseUrl === EXAMPLE_FIELDS.baseUrl &&
                          values.modelRepo === EXAMPLE_FIELDS.modelRepo &&
                          values.engine === EXAMPLE_FIELDS.engine &&
                          values.quant === EXAMPLE_FIELDS.quant
                        }
                      >
                        Fill example
                      </button>
                    </div>
                  </div>
                  <RunCommand value={values} extra={extra} onChange={setValues} />
                </div>
              ) : null}
            </div>
          </div>
        ) : !agentPrompt ? (
          <div className="space-y-3">
            <p role="status">
              {invalid.length > 0 && "Check " + invalid.map(f => f.label).join(", ") + ". "}
              {missing.length > 0 && "Fill in " + missing.join(", ") + ". "}
              Then you can copy the agent prompt.
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => { focusProblem.current = true; setShowFlags(true); setMode("terminal"); }}>Edit flags</button>
              <button className="btn-secondary" onClick={() => setValues(EMPTY_FIELDS)}>Clear flags and use auto-detection</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-ink">Paste into Claude Code, Codex, or Hermes</h2>
              <p className="max-w-prose text-sm text-muted">
                Agents follow <a href="https://receiptbench.dev/agents.md" className="prose-link">AGENTS.md</a>. The validator checks every signed bundle.
              </p>
            </div>
            <div className="overflow-hidden rounded-[10px] border border-line bg-bg">
              <div className="flex items-center justify-between border-b border-line bg-panel2 px-3 py-1.5 text-xs">
                <span className="font-mono text-muted">agent-prompt.txt</span>
                <span className="font-medium text-good">{hasAny ? "Uses your flags" : "Auto-detect settings"}</span>
              </div>
              <pre className="agent-preview rounded-none border-0" tabIndex={0} role="region" aria-label="Agent prompt preview">
                <code>{agentPrompt}</code>
              </pre>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <CopyButton text={agentPrompt} label="Copy agent prompt" primary />
              <span className="text-xs text-muted">Inspect every instruction above before pasting</span>
            </div>
          </div>
        )}
      </div>}
      <details className="disclosure card">
          <summary>Already have a receipt? Retry the upload without rerunning</summary>
          <p className="mt-2 text-sm text-muted">
            If upload failed and you already have a signed Certified <code>.rbz</code> file with your Hugging Face username, use it here. Replace <code>your-receipt.rbz</code> below with its path.
            If an upload timed out, check for an existing pull request before retrying. If the bot rejected the evidence, follow its feedback; retrying the same file won’t fix it.
          </p>
          <div className="mt-3 grid gap-3">
            <Command text={`${UVX} receiptbench submit "your-receipt.rbz" --check${dsFlag}`} label="Copy receipt check" />
            <Command text={`${UVX} receiptbench submit "your-receipt.rbz"${dsFlag}`} label="Copy retry upload" />
          </div>
      </details>
    </section>
  );
}
