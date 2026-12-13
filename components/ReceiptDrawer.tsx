"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { day, num, recipeLabel, shortSha } from "@/lib/format";
import { engineFullLabel, engineLabel, hardwareLabel } from "@/lib/hardware";
import { FIDELITY_META, resolveFidelity } from "@/lib/fidelity";
import { LEVELS, isRanked } from "@/lib/levels";
import { overallScore, type RankTilt } from "@/lib/ranking";
import { UVX } from "@/lib/site";
import type { MetricKey, Run } from "@/lib/types";
import { Badge, ExampleTag, FidelityBadge } from "./Badge";
import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";
import { IndexBreakdownCard } from "./IndexBreakdown";
import { ModelLabel } from "./ModelLabel";

export function bundleDownloadUrl(run: Run, datasetBase: string): string | null {
  if (run.example) return null;
  const rel = run.bundle_path?.replace(/^\/+/, "") || "submissions/" + encodeURIComponent(run.run_id) + ".rbz";
  return datasetBase.replace(/\/$/, "") + "/resolve/main/" + rel;
}

function spreadText(run: Run, key: MetricKey) {
  const v = run.repeat_values?.[key];
  if (!v || v.length < 2) return null;
  return `${Math.min(...v).toFixed(1)} to ${Math.max(...v).toFixed(1)} tok/s (${v.length}x)`;
}

function PaperLeader({ k, v }: { k: string; v: string }) {
  return (
    <div className="leader">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

export function ReceiptDrawer({
  run,
  pool,
  tilt = "balanced",
  datasetBase,
  onClose,
}: {
  run: Run | null;
  pool?: Run[];
  tilt?: RankTilt;
  datasetBase: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"receipt" | "json" | "bundle">("receipt");

  useEffect(() => {
    const dialog = panelRef.current;
    if (!run || !dialog) return;
    const opener = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-drawer-close]")?.focus();

    return () => {
      dialog.close();
      document.body.style.overflow = prevOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [run]);

  if (!run) return null;

  const dlUrl = bundleDownloadUrl(run, datasetBase);
  const fid = resolveFidelity(run);
  const h = run.harnesses ?? {};
  const harnessPins = ["sparklab", "tool-eval-bench"]
    .map((n) => (h[n]?.head ? `${n} ${shortSha(h[n].head, 7)}` : null))
    .filter(Boolean)
    .join(", ");
  const receiptJson = JSON.stringify(
    {
      run_id: run.run_id,
      cert_level: run.cert_level,
      submitter: run.submitter,
      submitted_at: run.submitted_at,
      spec_version: run.spec_version,
      harness_version: run.harness_version,
      signer_key_id: run.signer_key_id ?? null,
      bundle_sha256: run.bundle_sha256 ?? null,
      harnesses: run.harnesses ?? null,
      model_repo: run.model_repo,
      model_revision: run.model_revision,
      quant: run.quant,
      fidelity_tier: run.fidelity_tier ?? null,
      hardware: run.hardware,
      software: run.software,
      metrics: run.metrics,
      repeat_values: run.repeat_values ?? null,
      thermal: run.thermal ?? null,
      verifications: run.verifications ?? [],
    },
    null,
    2,
  );
  const verifyCmd = dlUrl
    ? `${UVX} receiptbench validate ${run.run_id}.rbz`
    : `${UVX} receiptbench validate <bundle>.rbz`;

  return (
      <dialog
        ref={panelRef}
        aria-modal="true"
        aria-labelledby={titleId}
        className="drawer"
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) onClose();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]');
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <div className="drawer-head">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} title={run.model_repo} className="truncate text-lg font-bold text-ink">
                <ModelLabel repo={run.model_repo} />
              </h2>
              {run.example ? <ExampleTag /> : null}
              <FidelityBadge tier={fid.tier} inferred={fid.inferred} />
              <Badge level={run.cert_level} />
            </div>
            <p className="mt-1 text-sm text-muted">
              {hardwareLabel(run.hardware.hardware_class, run.hardware.gpus)} · {engineLabel(run.software.engine, run.software.engine_version)} · {run.quant} · {day(run.submitted_at)}
            </p>
          </div>
          <button
            type="button"
            data-drawer-close
            onClick={onClose}
            aria-label="Close receipt inspector"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-line-strong text-ink hover:bg-panel2"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="flex flex-wrap gap-2 border-b border-line pb-3" role="group" aria-label="Receipt views">
            <button
              type="button"
              aria-pressed={tab === "receipt"}
              onClick={() => setTab("receipt")}
              className={"ctl drawer-tab px-3 text-sm" + (tab === "receipt" ? "" : " opacity-80")}
              data-active={tab === "receipt"}
            >
              Thermal receipt
            </button>
            <button
              type="button"
              aria-pressed={tab === "json"}
              onClick={() => setTab("json")}
              className={"ctl drawer-tab px-3 text-sm" + (tab === "json" ? "" : " opacity-80")}
              data-active={tab === "json"}
            >
              Receipt JSON
            </button>
            <button
              type="button"
              aria-pressed={tab === "bundle"}
              onClick={() => setTab("bundle")}
              className={"ctl drawer-tab px-3 text-sm" + (tab === "bundle" ? "" : " opacity-80")}
              data-active={tab === "bundle"}
            >
              Raw .rbz &amp; verify
            </button>
          </div>

          {tab === "receipt" ? (
            <div className="mt-4 space-y-4">
              <IndexBreakdownCard run={run} tilt={tilt} pool={pool} compact />
              <div className="paper">
                <p className="paper-head">
                  RECEIPT #{run.run_id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase()} · {day(run.submitted_at).toUpperCase()}
                </p>
                <hr className="paper-rule" />
                <dl className="space-y-1">
                  <PaperLeader k="Index (bal)" v={overallScore(run, "balanced", pool) != null ? `${num(overallScore(run, "balanced", pool), 1)} / 100` : "not recorded"} />
                  <PaperLeader k="C1 tok/s" v={num(run.metrics.c1_draftable_toks, 1) ?? "not recorded"} />
                  {typeof run.metrics.c1_adversarial_toks === "number" ? (
                    <PaperLeader k="C1 adv tok/s" v={num(run.metrics.c1_adversarial_toks, 1) ?? "not recorded"} />
                  ) : null}
                  <PaperLeader k="C4 tok/s" v={num(run.metrics.c4_agg_toks, 1) ?? "not recorded"} />
                  {typeof run.metrics.c8_agg_toks === "number" ? (
                    <PaperLeader k="C8 tok/s" v={num(run.metrics.c8_agg_toks, 1) ?? "not recorded"} />
                  ) : null}
                  <PaperLeader
                    k="Cold 32K prefill"
                    v={
                      typeof run.metrics.prefill_32k_toks === "number"
                        ? `${num(run.metrics.prefill_32k_toks, 0)} tok/s${typeof run.metrics.cold_32k_ttft_ms === "number" ? ` (${num(run.metrics.cold_32k_ttft_ms, 0)} ms)` : ""}`
                        : "not recorded"
                    }
                  />
                  {typeof run.metrics.replay_32k_ttft_ms === "number" ? (
                    <PaperLeader
                      k="32K replay"
                      v={`${num(run.metrics.replay_32k_ttft_ms, 0)} ms${typeof run.metrics.replay_32k_speedup_x === "number" ? ` (${num(run.metrics.replay_32k_speedup_x, 1)}x)` : ""}`}
                    />
                  ) : null}
                  <PaperLeader k="TTFT p50" v={run.metrics.ttft_ms_p50 != null ? `${num(run.metrics.ttft_ms_p50, 0)} ms` : "not recorded"} />
                  <PaperLeader k="Tool-Eval (self)" v={run.metrics.quality_score != null ? `${num(run.metrics.quality_score, 1)} / 100` : "not recorded"} />
                </dl>
                <hr className="paper-rule" />
                <dl className="space-y-1">
                  <PaperLeader k="Rig" v={hardwareLabel(run.hardware.hardware_class, run.hardware.gpus)} />
                  <PaperLeader k="Engine" v={engineFullLabel(run.software.engine, run.software.engine_version)} />
                  <PaperLeader k="Quant" v={run.quant} />
                  <PaperLeader k="Fidelity" v={`${FIDELITY_META[fid.tier].label}${fid.inferred ? " (inferred)" : ""}`} />
                  <PaperLeader k="Decode sampler" v={`temp=1.0 · top_p=0.95 · max=512${isRanked(run.cert_level) ? "" : " (unverified)"}`} />
                  <PaperLeader k="Tool-Eval sampler" v={`temp=0 · seed=42${isRanked(run.cert_level) ? "" : " (unverified)"}`} />
                  {run.recipe_url ? <PaperLeader k="Recipe" v={recipeLabel(run.recipe_url)} /> : null}
                  <PaperLeader k="Model rev" v={shortSha(run.model_revision, 12)} />
                  {spreadText(run, "c1_draftable_toks") ? <PaperLeader k="C1 spread" v={spreadText(run, "c1_draftable_toks")!} /> : null}
                  {typeof run.thermal?.c1_draft_drift_pct === "number" ? (
                    <PaperLeader
                      k="C1 drift"
                      v={`${run.thermal.c1_draft_drift_pct > 0 ? "+" : ""}${run.thermal.c1_draft_drift_pct.toFixed(1)}%${typeof run.thermal.peak_temp_c === "number" ? ` · peak ${Math.round(run.thermal.peak_temp_c)}°C` : ""}`}
                    />
                  ) : null}
                  {harnessPins ? <PaperLeader k="Harnesses" v={harnessPins} /> : null}
                </dl>
                <hr className="paper-rule" />
                <dl className="space-y-1 text-xs">
                  <PaperLeader k="Status" v={LEVELS[run.cert_level].label} />
                  <PaperLeader k="Submitter" v={run.submitter} />
                  <PaperLeader k="Bundle sha256" v={run.bundle_sha256 ? shortSha(run.bundle_sha256, 12) : "example row"} />
                  <PaperLeader k="Signer key" v={run.signer_key_id ? shortSha(run.signer_key_id, 12) : "example row"} />
                </dl>
                <p className="mt-3 text-center text-xs text-muted">
                  <Icon name="file-signature" size={12} className="mr-1 inline" />
                  {LEVELS[run.cert_level].meaning}
                </p>
              </div>
              {(run.recipe_url || dlUrl) ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {run.recipe_url ? (
                    <a href={run.recipe_url} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm" title={run.recipe_url}>
                      <Icon name="folder-git-2" size={16} />
                      Recipe: {recipeLabel(run.recipe_url)}
                    </a>
                  ) : null}
                  {dlUrl ? (
                    <a href={dlUrl} className={run.recipe_url ? "btn-secondary text-sm" : "btn-primary text-sm"}>
                      <Icon name="download" size={16} />
                      Download signed .rbz bundle
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : tab === "json" ? (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-muted">Dataset summary for this receipt. {dlUrl ? <a href={dlUrl} className="prose-link">Download the signed .rbz bundle</a> : null}</p>
              <pre className="drawer-json" tabIndex={0} aria-label="Receipt JSON">
                <code>{receiptJson}</code>
              </pre>
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton text={receiptJson} label="Copy JSON" />
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3 text-sm text-muted">
              <p>
                Every signed <code className="font-mono text-ink">.rbz</code> archive holds the unmodified harness CSVs, tool-eval JSON outputs, provenance snapshots, and ed25519 signature.
              </p>
              {dlUrl ? (
                <div className="flex flex-wrap items-center gap-3">
                  <a href={dlUrl} className="btn-primary text-sm">
                    <Icon name="download" size={16} />
                    Download signed .rbz bundle
                  </a>
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-line-strong p-3 text-ink">
                  This is an example row, so no signed <code className="font-mono">.rbz</code> bundle exists on Hugging Face.
                </p>
              )}
              <div>
                <p className="mb-1 text-xs font-semibold text-ink">Verify locally</p>
                <pre className="cmd text-xs" tabIndex={0}>
                  <code>{verifyCmd}</code>
                </pre>
              </div>
            </div>
          )}
        </div>

        <div className="drawer-foot">
          <Link href={"/run/" + encodeURIComponent(run.run_id)} className="btn-secondary text-sm">
            Full receipt page
            <Icon name="arrow-right" size={14} />
          </Link>
          <Link href={"/compare?a=" + encodeURIComponent(run.run_id)} className="btn-ghost text-sm">
            <Icon name="columns-3" size={14} />
            Compare
          </Link>
        </div>
      </dialog>
  );
}
