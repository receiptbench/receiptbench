"use client";
import { useRef, useState, type ReactNode } from "react";
import {
  corpusName,
  defaults,
  engineId,
  labels,
  mix,
  modeName,
  modelOptions,
  profile,
  setName,
  waitScope,
  workloads,
  type View,
} from "@/lib/board";
import { resolveFidelity } from "@/lib/fidelity";
import { CERT_FILTERS, independentChecks } from "@/lib/levels";
import { INDEX_MAX, INDEX_PENDING } from "@/lib/receipt-index";
import type { Run } from "@/lib/types";

const paths = {
  timer: "M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 2h6M12 2v3m6 2 2-2m-8 9 4-4",
  warn: "m12 3 10 17H2L12 3Zm0 6v4m0 3v.5",
  pin: "m6 3 12 0-2 4v5l3 3H5l3-3V7l-2-4Zm6 12v7",
  star: "M12 2 15 8l7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  bars: "M4 5h16v2H4zM4 11h12v2H4zM4 17h8v2H4z",
  tick: "m4 12 5 5L20 6",
  share: "M9 8H5v13h14V8h-4M12 14V2m-4 4 4-4 4 4",
  user: "M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  server: "M4 4h16v6H4zM4 14h16v6H4zM7 7h1M7 17h1",
  tool: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  paper: "M6 3h9l4 4v14H5V3zM14 3v6h5M9 13h6m-6 4h4",
  tune: "M3 6h6m4 0h8M3 12h10m4 0h4M3 18h3m4 0h11M9 4v4h4V4zM13 10v4h4v-4zM6 16v4h4v-4z",
  chip: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  check: "M12 2l8 3v6c0 6-5 9-8 11-4-2-8-5-8-11V5z M8.5 11.5l2.4 2.4 4.8-5",
  plus: "M5 12h14M12 5v14",
  moon: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  arrow: "M3 12h17m-6-6 6 6-6 6",
  up: "M12 20V4m-6 6 6-6 6 6",
  desc: "M12 4v16m-6-6 6 6 6-6",
  back: "M21 12H4m6-6-6 6 6 6",
  filter: "M3 6h18M6 12h12m-9 6h6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  pulse: "M2 13h5l3-9 4 16 3-10 2 3h3",
  bolt: "M13 2 4 14h7l-1 8 10-12h-8z",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.4",
  compare: "M8 4v16m8-16v16M5 8l3-3 3 3m2 8 3 3 3-3",
  swap: "M3 8h18l-5-5m5 13H3l5 5",
  close: "M5 5l14 14M5 19 19 5",
  menu: "M3 6h18M3 12h18M3 18h18",
  copy: "M8 8h12v13H8zM15 5V3H4v13h1",
  save: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  chart: "M3 3v18h18M7 14l4-5 4 3 6-8",
  snow: "M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-.5L7 5M17 19l-1-4.5 4-.5M4 14l4 .5L7 19M17 5l-1 4.5 4 .5",
  wave: "M2 8q5-7 10 0t10 0M2 12q5-7 10 0t10 0M2 16q5-7 10 0t10 0",
  layers: "m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
};

export function Mark({ k, size = 17 }: { k: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[k]} />
    </svg>
  );
}
export function Glyph({ r }: { r: Run }) {
  const k = /frost/i.test(r.model_repo) ? "snow" : /deepseek/i.test(r.model_repo) ? "wave" : "layers";
  return (
    <span className={"rb-glyph " + k}>
      <Mark k={k} />
    </span>
  );
}
export type Controls = { s: View; change: (v: Partial<View>) => void };
export function Select({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: Record<string, string>;
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <select aria-label={title} className="rb-btn" value={value} onChange={(e) => onChange(e.target.value)}>
      {!Object.hasOwn(options, value) && <option value={value}>{value}</option>}
      {Object.entries(options).map(([k, n]) => (
        <option key={k} value={k}>
          {n}
        </option>
      ))}
    </select>
  );
}
export function Toggle({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: [string, ReactNode][];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="rb-switch" role="group" aria-label={title}>
      {options.map(([k, n]) => (
        <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>
          {n}
        </button>
      ))}
    </div>
  );
}
export function Pop({
  title,
  button,
  style = "rb-btn",
  children,
}: {
  title: string;
  button: ReactNode;
  style?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(false);
  return (
    <>
      <button
        type="button"
        className={style}
        aria-haspopup="dialog"
        aria-label={title}
        title={title}
        onClick={() => {
          setShown(true);
          dialog.current?.showModal();
        }}
      >
        {button}
      </button>
      <dialog
        className="rb-dialog"
        ref={dialog}
        aria-label={title}
        onClose={(event) => {
          // Closing a nested manual-copy dialog also dispatches a React close event here.
          if (event.target === event.currentTarget) setShown(false);
        }}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="rb-pad rb-stack">
          <div className="rb-row spread">
            <h2>{title}</h2>
            <button
              type="button"
              className="rb-btn"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <Mark k="close" />
            </button>
          </div>
          {shown && children}
        </div>
      </dialog>
    </>
  );
}

const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");

export function RunSource({ runs, dataset, total }: { runs: Run[]; dataset: string; total?: number }) {
  if (!runs.length) return null;
  const real = runs.filter((r) => !r.example);
  const examples = runs.length - real.length;
  const submissions = new Map<string, number>();
  for (const r of real) {
    const account = r.submitter.trim().toLowerCase();
    submissions.set(account, (submissions.get(account) ?? 0) + 1);
  }
  const contributors = submissions.size;
  const majority = [...submissions].find(([, n]) => n > real.length / 2);
  const reruns = real.reduce(
    (n, r) => n + independentChecks(r).filter((v) => v.result === "pass").length,
    0,
  );
  const published = total != null && real.length < total
    ? real.length + " of " + count(total, "published run")
    : count(real.length, "published run");
  const source = [real.length && published, examples && count(examples, "example")]
    .filter(Boolean)
    .join(" + ");
  return (
    <div className="rb-meta rb-source">
      <Pop
        title={source + " · Data source"}
        style="rb-link"
        button={
          <>
            <Mark k="paper" size={15} />
            {source}
          </>
        }
      >
        {real.length > 0 && (
          <>
            <p>
              {total != null && real.length < total && (
                <>Your filters match {real.length} of {total} published runs across all hardware. </>
              )}
              Each receipt records the model, hardware, settings
              and measurements for one run. Its number identifies that run, even when the model names match.
            </p>
            <p>
              {majority && real.length > 1 && <>{majority[1]} of {real.length} runs in this view come from @{majority[0]}. </>}
              An independent rerun means another account reproduced a result within the allowed limits.
            </p>
            <p>
              The timing pilot counts recorded results using your time limit. Changing it doesn’t run another
              test or change certification.
            </p>
            <a className="rb-link" href={dataset}>
              View the published dataset
            </a>
          </>
        )}
        {examples > 0 && (
          <p>
            Runs marked Example are simulated. We exclude them from contributor and independent rerun counts.
          </p>
        )}
      </Pop>
      {real.length > 0 && (
        <span>
          {count(contributors, "contributor")} · {count(reruns, "independent rerun")}
        </span>
      )}
    </div>
  );
}

export const taskCount = (s: View) => ({ all: 109, core: 69, hard: 40 })[s.set];
export const seconds = (s: View) => s.limit + (s.limit === 1 ? " second" : " seconds");

export function Timing({ s, change }: Controls) {
  const limits = [5, 10, 15, 30, 0];
  const custom = !limits.includes(s.limit);
  return (
    <div className="rb-time">
      <div className="rb-time-prompt">
        <strong>How long can you wait per task?</strong>
        <p className="rb-small">
          {s.limit
            ? "Count tasks completed correctly in " + seconds(s) + " or less."
            : "Count every correct task, however long it took."}
        </p>
      </div>
      <div className="rb-row rb-time-buttons">
        <Toggle
          title="Time limit per task"
          value={String(s.limit)}
          options={limits.map((n) => [String(n), n ? n + " s" : "No limit"])}
          onChange={(n) => change({ limit: +n })}
        />
        <Pop
          button={
            <>
              <Mark k="timer" size={16} />
              {custom ? s.limit + " s" : "Custom"}
            </>
          }
          style={"rb-time-custom rb-btn" + (custom ? " chosen" : "")}
          title={custom ? s.limit + " s · Custom time" : "Custom time"}
        >
          <form
            method="dialog"
            className="rb-stack"
            onSubmit={(e) => change({ limit: Number(new FormData(e.currentTarget).get("seconds")) })}
          >
            <label>
              Seconds per task · 0.01 to 86,400
              <input
                className="rb-input"
                name="seconds"
                type="number"
                min="0.01"
                max="86400"
                step="0.01"
                required
                defaultValue={s.limit || 10}
              />
            </label>
            <button className="rb-btn primary">Apply time limit</button>
          </form>
        </Pop>
      </div>
      <details className="rb-test-options">
        <summary>
          <span>Test settings</span>
          <small>
            {taskCount(s)} tasks · Thinking {s.mode === "think" ? "on" : "off"}
          </small>
        </summary>
        <div className="rb-row rb-sets">
          <label>
            Tasks to count
            <Select
              title="Tasks to count"
              options={setName}
              value={s.set}
              onChange={(set) => change({ set: set as View["set"] })}
            />
          </label>
          <label>
            Thinking request and token cap
            <Mode {...{ s, change }} />
          </label>
        </div>
        <p className="rb-small">
          Each task ran once per mode. Thinking on requests more room for reasoning. The token cap limits the
          length of the response. Actual reasoning depends on the server.
        </p>
      </details>
    </div>
  );
}
function Mode({ s, change }: Controls) {
  return (
    <Select
      title="Thinking request and token cap"
      options={{ no_think: modeName({ ...s, mode: "no_think" }), think: modeName({ ...s, mode: "think" }) }}
      value={s.mode}
      onChange={(mode) => change({ mode: mode as View["mode"] })}
    />
  );
}

export function Workload({ s, change }: Controls) {
  const kind = profile(s);
  const choices = Object.entries(workloads);
  const choose = (key: string) => {
    const m = workloads[key as keyof typeof workloads][2][0];
    change({
      m,
      sel: "",
      wait: 0,
      sort: "rank",
      reverse: false,
      ...(key === "custom" ? { mode: "no_think" as const, table:false } : {table:true}),
    });
  };
  return (
    <>
      <div className="rb-tabs" role="group" aria-label="Workload">
        {choices.map(([k, [n, icon]]) => (
          <button type="button" key={k} aria-pressed={kind === k} onClick={() => choose(k)}>
            <Mark k={icon} />
            {n}
          </button>
        ))}
      </div>
      <div className="rb-work-select">
        <Select
          title="Workload"
          options={Object.fromEntries(choices.map(([k, [n]]) => [k, n]))}
          value={kind}
          onChange={choose}
        />
      </div>
      {kind !== "timed" && (
        <p className="rb-explain">
          {kind === "solo"
            ? s.m === "ttft"
              ? "How long until the first piece of text arrives? Shorter waits are better."
              : "How fast can one conversation produce text? More tokens per second means faster output."
            : kind === "shared"
              ? "Estimated total speed across " +
                (s.m === "c4" ? "four" : "eight") +
                " simultaneous requests. Higher is faster."
              : kind === "tools"
                ? s.m === "passes"
                  ? "What percentage of the 109 tasks did the AI get completely right? There’s no time limit."
                  : "How well did the AI use tools? Correct tasks earn two points and partial answers earn one."
                : kind === "long"
                  ? s.m === "prefill"
                    ? "Compare the prompt tokens processed per second on the first request. Higher is faster."
                    : "Compare the wait for output on a long prompt and on a repeat request. Shorter is faster."
                  : s.m === "index" ? (
                    <>
                      <strong>Correct tool use and timing earn up to 65 of {INDEX_MAX} points.</strong>{" "}
                      The {INDEX_PENDING} points for long prompts are pending for every run.
                    </>
                  ) : "Previous scoring · v0.3 combines tool grades, fidelity, speed and wait time out of 100."}
        </p>
      )}
      {kind === "timed" ? (
        <Timing {...{ s, change }} />
      ) : (
        <div className="rb-row spread">
          <div className="rb-row">
            <Select
              title="Rank by"
              options={kind === "custom" ? {
                index: labels.index, previous: "Balanced · v0.4 provisional",
                balanced: "Balanced · v0.3", speed: "Speed · v0.3", quality: "Quality · v0.3",
              } : Object.fromEntries(workloads[kind][2].map(m=>[m, labels[m]]))}
              value={s.m === "index" && s.indexVersion === "0.4" ? "previous" : s.m}
              onChange={(choice) => {
                const m = choice === "previous" ? "index" : choice as View["m"];
                change({m, sel: "", wait: 0, sort:"rank", reverse:false,
                  ...(kind==="custom" ? {table:m!=="index", indexVersion:choice==="previous"?"0.4":"0.5"} : {})});
              }}
            />
            {mix(s) && (
              <Select
                title="Prompt set"
                options={corpusName}
                value={s.corpus}
                onChange={(corpus) => change({ corpus: corpus as View["corpus"] })}
              />
            )}
            {kind === "custom" ? (
              <label className="rb-row rb-small">
                Task details
                <Mode {...{ s, change }} />
              </label>
            ) : <Mode {...{ s, change }} />}
          </div>
          {kind === "solo" && (
            <div className="rb-row">
              <Select
                title="Minimum score basis"
                value={s.base}
                options={{ points: "Min. tool points", passes: "Min. full passes", grade: "Min. reported grade (thinking off)" }}
                onChange={(base) => change({ base: base as View["base"] })}
              />
              <Toggle
                title="Minimum percentage"
                options={Array.from(new Set([0, 80, 85, 90, s.floor])).map((n) => [
                  String(n),
                  n ? n + "%" : "Any",
                ])}
                value={String(s.floor)}
                onChange={(n) => change({ floor: +n })}
              />
            </div>
          )}
          {kind === "custom" && <small>ReceiptIndex always uses thinking off.</small>}
        </div>
      )}
    </>
  );
}

const filters = [
  "model",
  "engine",
  "quant",
  "spec",
  "fidelity",
  "submitter",
  "q",
  "cert",
  "floor",
  "ctx",
  "wait",
  "clean",
  "complete",
  "ids",
] as const;
export const resetFilters = Object.fromEntries(filters.map((k) => [k, defaults[k]]));
export function chips(s: View) {
  const labels: Partial<Record<(typeof filters)[number], string>> = {
    model: "Model · " + s.model,
    q: "Search · " + s.q,
    floor: { points: "Tool points", passes: "Full passes", grade: "Reported grade (thinking off)" }[s.base] + " ≥ " + s.floor + "%",
    ctx: "Context ≥ " + s.ctx,
    wait: waitScope(s) + " · each p50 ≤ " + s.wait + " ms",
    clean: "Zero warnings",
    complete: "109 graded",
    ids: "Shared selection",
    cert: s.cert + " or higher",
    spec: "Decoding · " + s.spec,
    submitter: "@" + s.submitter,
  };
  return filters
    .filter((k) => s[k] !== defaults[k] && (k !== "wait" || mix(s) || profile(s) === "solo"))
    .map((k) => ({ k, label: labels[k] ?? String(s[k]) }));
}
export function ModelFilter({ runs, value, onChange }: {
  runs: Run[];
  value: string;
  onChange?: (model: string) => void;
}) {
  const families = modelOptions(runs, value);
  return (
    <select
      name="model"
      aria-label="Model family"
      className={onChange ? "rb-btn" : "rb-input"}
      {...(onChange ? { value, onChange: (e) => onChange(e.target.value) } : { defaultValue: value })}
    >
      <option value="">All models</option>
      {families.map((family) => <option key={family}>{family}</option>)}
    </select>
  );
}
export function FilterForm({ s, change, runs }: Controls & { runs: Run[] }) {
  const options = [
    ["engine", "Engine", engineId],
    ["quant", "Quantization", (r: Run) => r.quant],
    ["spec", "Speculative decoding", (r: Run) => r.software.spec_decoding || "none"],
    ["fidelity", "Fidelity", (r: Run) => resolveFidelity(r).tier],
    ["submitter", "Contributor", (r: Run) => r.submitter],
  ] as const;
  const perf = mix(s) || profile(s) === "solo";
  return (
    <form
      className="rb-stack"
      method="dialog"
      onSubmit={(e) => {
        const d = new FormData(e.currentTarget);
        const v = (k: string) => String(d.get(k) ?? "");
        change({
          ...Object.fromEntries(options.map(([k]) => [k, v(k)])),
          model: v("model"),
          sel: v("model") === s.model ? s.sel : "",
          cert: v("cert"),
          ctx: +v("ctx"),
          floor: +v("floor"),
          base: v("base") as View["base"],
          wait: perf ? +v("wait") : 0,
          clean: d.has("clean"),
          complete: d.has("complete"),
          group: d.has("group"),
        });
      }}
    >
      <label>
        Model family
        <ModelFilter runs={runs} value={s.model} />
      </label>
      <label>
        <input type="checkbox" name="group" defaultChecked={s.group} /> Group by model
      </label>
      <div className="rb-pair">
        {options.map(([k, n, get]) => (
          <label key={k}>
            {n}
            <select name={k} defaultValue={s[k]} className="rb-input">
              <option value="">Any</option>
              {[...new Set([...runs.map(get), s[k]].filter(Boolean))].sort().map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Evidence
          <select className="rb-input" name="cert" defaultValue={s.cert}>
            {CERT_FILTERS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Minimum based on
          <select name="base" className="rb-input" defaultValue={s.base}>
            <option value="points">Tool points</option>
            <option value="passes">Full passes</option>
            <option value="grade">Reported grade (thinking off)</option>
          </select>
        </label>
        <label>
          Minimum % · all 109
          <input
            className="rb-input"
            name="floor"
            type="number"
            min="0"
            max="100"
            step=".01"
            defaultValue={s.floor || ""}
          />
        </label>
        <label>
          Min. context in tokens
          <input
            className="rb-input"
            name="ctx"
            type="number"
            min="0"
            max="100000000"
            defaultValue={s.ctx || ""}
          />
        </label>
        {perf && (
          <label>
            Max. repeat p50 in ms
            <input
              className="rb-input"
              name="wait"
              type="number"
              min="0"
              max="1000000000"
              step=".01"
              defaultValue={s.wait || ""}
            />
          </label>
        )}
      </div>
      <p className="rb-small">
        Leave limits blank for any result. The reported grade always uses thinking off. Tool points, full passes and warnings use the full suite with{" "}
        {modeName(s).toLowerCase()}.{" "}
        {perf &&
          "The wait limit applies to every repeat median for " +
            waitScope(s) +
            ". Changing workloads or stream count clears it."}
      </p>
      <label>
        <input type="checkbox" name="clean" defaultChecked={s.clean} /> No reported Tool-Eval warnings
      </label>
      <label>
        <input type="checkbox" name="complete" defaultChecked={s.complete} /> All 109 tasks graded
      </label>
      <button className="rb-btn primary">Apply filters</button>
    </form>
  );
}
