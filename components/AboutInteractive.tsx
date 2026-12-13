"use client";

import { useState } from "react";
import { LEVEL_ORDER, LEVELS } from "@/lib/levels";
import type { Level } from "@/lib/types";
import { Badge } from "./Badge";
import { Icon, type IconName } from "./Icon";

const STAGE_META: Record<Level, { step: string; ranked: boolean; proves: string; notProven: string; icon: IconName }> = {
  submitted: {
    step: "01",
    ranked: false,
    proves: "A signed receipt accepted under the earlier submission checks.",
    notProven: "This historical level is unranked.",
    icon: "upload",
  },
  valid: {
    step: "02",
    ranked: true,
    proves: "The automated checks passed. They verify the signed files and recompute metrics from the benchmark evidence.",
    notProven: "Single-rig self-reported run; not independently re-run on another machine yet.",
    icon: "shield-check",
  },
  verified: {
    step: "03",
    ranked: true,
    proves: "Re-run by a different Hugging Face account & key within 5% tok/s, 10% TTFT, and 1.5 Tool-Eval pts.",
    notProven: "Account & key separation is enforced; physical hardware identity is not remotely attested.",
    icon: "user-check",
  },
  reference: {
    step: "04",
    ranked: true,
    proves: "Run on maintainer reference hardware and checked by an outside verifier.",
    notProven: "Baseline anchor for the rig class; other engines or quants may still outperform it.",
    icon: "star",
  },
};

const REDACT_SAMPLES = [
  {
    label: "Engine launch args",
    raw: "llama-server -m C:\\Users\\robert\\models\\Qwen3-32B-Q4_K_M.gguf --api-key sk-live99812 --cache-type-k q8_0 --flash-attn on -c 65536 -ngl 99",
    scrubbed: "--cache-type-k q8_0 --flash-attn on -c 65536 -ngl 99",
    note: "Allowlist keeps only known inference settings. File paths, API keys, and unknown flags are dropped.",
  },
  {
    label: "Kernel & network logs",
    raw: "2026-12-09 work-pc.ts.net kernel: nvrm ok | link/ether aa:bb:cc:dd:ee:ff | 192.168.1.42:8000",
    scrubbed: "2026-12-09 kernel: nvrm ok | link/ether <redacted> | listening port: 8000",
    note: "Hostnames, Tailscale/LAN domains, MAC addresses, GUIDs, and IPs are stripped before signing.",
  },
  {
    label: "Container provenance",
    raw: "registry.internal.corp/team/vllm-custom:nightly@sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    scrubbed: "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    note: "Only the immutable content digest is kept; registry hosts, orgs, and image tags are removed.",
  },
];

const NETWORK_CALLS = [
  { host: "github.com", why: "Clone pinned sparklab & tool-eval-bench commits", required: "Always" },
  { host: "pypi.org", why: "Install tool-eval-bench dependencies into an isolated venv", required: "First run" },
  { host: "huggingface.co", why: "Resolve HEAD SHA, fetch weight hashes/tokenizer, upload PR with --submit", required: "Always / submit" },
  { host: "Your local server", why: "Preflight /v1/models and run both benchmark harnesses", required: "Always" },
];

export function TrustLadderInteractive() {
  const [selected, setSelected] = useState<Level>("valid");
  const idx = LEVEL_ORDER.indexOf(selected);
  const meta = STAGE_META[selected];
  const info = LEVELS[selected];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" role="tablist" aria-label="Certification stages">
        {LEVEL_ORDER.map((lvl, i) => {
          const active = lvl === selected;
          const passed = i <= idx;
          const m = STAGE_META[lvl];
          return (
            <button
              key={lvl}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(lvl)}
              className="ladder-node text-left"
              data-active={active}
              data-passed={passed}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-gold">{m.step}</span>
                <Icon name={m.icon} size={16} className={active ? "text-gold" : "text-muted"} />
              </div>
              <div className="mt-2">
                <Badge level={lvl} />
              </div>
              <p className="mt-2 text-xs text-muted">{m.ranked ? "Ranked on leaderboard" : "Legacy level · unranked"}</p>
            </button>
          );
        })}
      </div>

      <div className="ladder-progress" aria-hidden="true">
        <div className="ladder-progress-fill" style={{ transform: `scaleX(${(idx + 1) / LEVEL_ORDER.length})` }} />
      </div>

      <div key={selected} className="about-panel-fade grid gap-4 rounded-xl border border-line bg-panel p-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-good">
            <Icon name="check" size={14} />
            <span>What {info.label} proves</span>
          </div>
          <p className="text-sm text-ink">{meta.proves}</p>
        </div>
        <div className="space-y-1.5 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold">
            <Icon name="info" size={14} />
            <span>What it does not prove</span>
          </div>
          <p className="text-sm text-muted">{meta.notProven}</p>
        </div>
      </div>
    </div>
  );
}

export function PrivacyInspector() {
  const [tab, setTab] = useState<"scrub" | "network">("scrub");
  const [sampleIdx, setSampleIdx] = useState(0);
  const sample = REDACT_SAMPLES[sampleIdx];

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Icon name="eye-off" size={18} className="text-gold" />
            Privacy &amp; network audit
          </h3>
          <p className="text-sm text-muted">
            These examples illustrate selected redactions. Raw Tool-Eval reports may include hostnames, local addresses, paths and prompts. Large files can be truncated in the preview. Review the full archive before consenting to a public upload.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:inline-flex sm:w-auto" role="tablist" aria-label="Privacy views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "scrub"}
            data-active={tab === "scrub"}
            onClick={() => setTab("scrub")}
            className="quickpick justify-center"
          >
            Live scrubber
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "network"}
            data-active={tab === "network"}
            onClick={() => setTab("network")}
            className="quickpick justify-center"
          >
            4 network calls
          </button>
        </div>
      </div>

      {tab === "scrub" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Scrubber examples">
            {REDACT_SAMPLES.map((s, i) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setSampleIdx(i)}
                aria-pressed={sampleIdx === i}
                className="quant-chip"
                data-active={sampleIdx === i}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div key={sample.label} className="about-panel-fade grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-line bg-bg p-3.5">
              <p className="mb-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-muted">
                <Icon name="terminal" size={13} />
                Example before redaction
              </p>
              <pre className="whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-muted">
                <code>{sample.raw}</code>
              </pre>
            </div>
            <div className="rounded-lg border border-gold/40 bg-bg p-3.5">
              <p className="mb-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-good">
                <Icon name="shield-check" size={13} />
                Example after redaction
              </p>
              <pre className="whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-ink">
                <code>{sample.scrubbed}</code>
              </pre>
            </div>
          </div>
          <p className="text-xs text-muted">{sample.note}</p>
        </div>
      ) : (
        <div className="about-panel-fade overflow-x-auto rounded-lg border border-line bg-bg">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Every network endpoint the ReceiptBench CLI contacts</caption>
            <thead>
              <tr>
                <th scope="col" className="th">Destination</th>
                <th scope="col" className="th">Purpose</th>
                <th scope="col" className="th text-right">When</th>
              </tr>
            </thead>
            <tbody>
              {NETWORK_CALLS.map((n) => (
                <tr key={n.host}>
                  <th scope="row" className="td text-left font-mono text-xs font-semibold text-ink">{n.host}</th>
                  <td className="td whitespace-normal text-sm text-muted">{n.why}</td>
                  <td className="td text-right font-mono text-xs text-muted">{n.required}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
