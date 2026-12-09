import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, ExampleTag } from "@/components/Badge";
import { Icon, type IconName } from "@/components/Icon";
import { RunCommand } from "@/components/RunCommand";
import { Metric } from "@/components/Metric";
import { VarianceChart } from "@/components/VarianceChart";
import { Receipt } from "@/components/Receipt";
import { CopyButton } from "@/components/CopyButton";
import { postText } from "@/lib/share";
import { getRun, getRuns } from "@/lib/data";
import { day, modelName, num, shortSha, spreadPct } from "@/lib/format";
import { engineLabel, hardwareLabel } from "@/lib/hardware";
import { LEVELS } from "@/lib/levels";
import type { MetricKey, Run } from "@/lib/types";

export const revalidate = 600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return (await getRuns()).map((r) => ({ id: r.run_id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const run = await getRun((await params).id);
  if (!run) return { title: "Run not found" };
  return { title: `${modelName(run)} on ${hardwareLabel(run.hardware.hardware_class)}` };
}

function spreadNote(run: Run, key: MetricKey) {
  const s = spreadPct(run.repeat_values?.[key]);
  return s === null ? undefined : `spread ${(s * 100).toFixed(1)}%`;
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const run = await getRun((await params).id);
  if (!run) notFound();
  const m = run.metrics;
  const hw = run.hardware;
  const sw = run.software;
  const hfUrl = `https://huggingface.co/${run.model_repo}/tree/${run.model_revision}`;

  const keyHw: [string, string | undefined | null][] = [
    ["Hardware", hardwareLabel(hw.hardware_class)],
    ["Engine", [engineLabel(sw.engine), sw.engine_version].filter(Boolean).join(" ")],
    ["Quant", run.quant],
    ["Speculative decoding", sw.spec_decoding],
  ];
  const moreHw: [string, string | undefined | null][] = [
    ["Parallelism", hw.parallelism],
    ["Interconnect", hw.interconnect],
    ["Cable", hw.cable],
    ["Cooling", hw.cooling],
    ["GPUs", hw.gpus?.join(", ")],
    ["Kernel", hw.kernel],
    ["Driver / CUDA", hw.driver_cuda],
    ["Clock cap", hw.clock_cap_mhz ? `${hw.clock_cap_mhz} MHz` : "none"],
    ["Power limit", hw.power_limit_w ? `${hw.power_limit_w} W` : undefined],
    ["Stack hash", sw.stack_hash ? `sha256:${shortSha(sw.stack_hash, 12)}` : undefined],
    ["Launch args", sw.launch_args?.join(" ")],
    ["Draft model", run.draft_model_repo ? `${run.draft_model_repo}@${shortSha(run.draft_model_revision)}` : undefined],
    ["Spec version", run.spec_version],
    ["Harness version", run.harness_version],
    ["Signer key", run.signer_key_id],
  ];
  const history = [
    ...(run.verifications ?? []).map((v) => ({ who: v.verifier, when: v.at, what: v.note ?? (v.result === "pass" ? "Re-ran it and matched within tolerance." : "Re-ran it and did not match."), icon: (v.result === "pass" ? "check-check" : "x") as IconName, tone: v.result === "pass" ? "text-gold" : "text-red" })),
    ...(run.cert_level !== "submitted" ? [{ who: "ReceiptBench bot", when: run.submitted_at, what: "Every automated check passed.", icon: "check" as IconName, tone: "text-muted" }] : []),
    { who: run.submitter, when: run.submitted_at, what: "Uploaded one signed bundle.", icon: "circle" as IconName, tone: "text-muted" },
  ];

  return (
    <article className="space-y-8">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/" className="prose-link">Leaderboard</Link> <span aria-hidden="true">/</span> <span>{modelName(run)} on {hardwareLabel(run.hardware.hardware_class)}</span>
      </nav>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight break-all sm:text-4xl">{modelName(run)}</h1>
          <Badge level={run.cert_level} />
          {run.example ? <ExampleTag /> : null}
        </div>
        <p className="text-muted">
          {run.example ? (
            <span className="font-mono">{run.model_repo}</span>
          ) : (
            <a href={hfUrl} className="prose-link font-mono break-all">{run.model_repo}</a>
          )}{" "}
          at revision <span className="font-mono">{shortSha(run.model_revision, 12)}</span> · {hardwareLabel(hw.hardware_class)} · submitted {day(run.submitted_at)}
        </p>
        <p className="text-sm text-muted">{LEVELS[run.cert_level].meaning}</p>
      </header>

      <Receipt run={run} />

      <div className="flex flex-wrap items-center gap-3">
        <CopyButton text={postText(run)} label="Copy post text" />
        <Link href={"/compare?a=" + encodeURIComponent(run.run_id)} className="btn-secondary">Compare</Link>
      </div>

      <section aria-labelledby="metrics">
        <h2 id="metrics" className="sr-only">Metrics</h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="C4 aggregate" value={num(m.c4_agg_toks)} unit="tok/s" note={spreadNote(run, "c4_agg_toks")} />
          <Metric label="C1 draftable" value={num(m.c1_draftable_toks)} unit="tok/s" note={spreadNote(run, "c1_draftable_toks")} />
          <Metric label="Time to first token" value={num(m.ttft_ms_p50)} unit="ms" note="median" />
          <Metric label="Quality" value={num(m.quality_score, 1)} unit="/100" note={m.error_count === 0 ? "0 errors" : undefined} />
        </dl>
        <details className="disclosure mt-3">
          <summary>Show all metrics</summary>
          <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="C1 adversarial" value={num(m.c1_adversarial_toks)} unit="tok/s" note={spreadNote(run, "c1_adversarial_toks")} />
            <Metric label="C8 aggregate" value={num(m.c8_agg_toks)} unit="tok/s" note={spreadNote(run, "c8_agg_toks")} />
            <Metric label="Repeats" value={num(m.repeats)} />
            <Metric label="Request errors" value={num(m.error_count)} />
          </dl>
        </details>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="hw" className="card">
          <h2 id="hw" className="text-lg font-semibold">Hardware and stack</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            {keyHw.map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-muted">{k}</dt>
                <dd className="font-medium break-words">{v || "not declared"}</dd>
              </div>
            ))}
          </dl>
          <details className="disclosure mt-3">
            <summary>Show full declaration</summary>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
              {moreHw.filter(([, v]) => v).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-sm text-muted">{k}</dt>
                  <dd className="font-mono text-sm break-all">{v}</dd>
                </div>
              ))}
            </dl>
          </details>
        </section>

        <section aria-labelledby="variance" className="card">
          <h2 id="variance" className="text-lg font-semibold">Do the repeats agree?</h2>
          <p className="mb-3 text-sm text-muted">Each dot is one repeat, shown as percent off the average.</p>
          <VarianceChart
            series={[
              { name: "C1 draft", values: run.repeat_values?.c1_draftable_toks ?? [] },
              { name: "C1 adv", values: run.repeat_values?.c1_adversarial_toks ?? [] },
              { name: "C4 agg", values: run.repeat_values?.c4_agg_toks ?? [] },
            ]}
          />
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="history" className="card">
          <h2 id="history" className="text-lg font-semibold">Who checked it</h2>
          <ol className="mt-3 space-y-4">
            {history.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span aria-hidden="true" className={`flex w-6 shrink-0 justify-center pt-1 ${e.tone}`}><Icon name={e.icon} /></span>
                <div>
                  <p><span className="font-semibold">{e.who}</span> <span className="text-sm text-muted">· {day(e.when)}</span></p>
                  <p className="text-muted">{e.what}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-muted">Nobody verifies their own runs.</p>
        </section>

        <section aria-labelledby="repro" className="card">
          <h2 id="repro" className="text-lg font-semibold">Reproduce this run</h2>
          <p className="mb-3 text-sm text-muted">Same pinned model revision and harness. Your bundle gets compared to this one.</p>
          <RunCommand
            submit={false}
            keygen
            initial={{ modelRepo: run.example ? "" : run.model_repo, revision: run.example ? "" : run.model_revision, engine: sw.engine, quant: run.quant }}
            extra={["--hardware-class " + hw.hardware_class, ...(/^spark-[234]x$/.test(hw.hardware_class) ? ["--cable <cable>"] : [])]}
          />
        </section>
      </div>
    </article>
  );
}
