import { hardwareKey } from "./hardware.ts";
import { isRanked } from "./levels.ts";
import { provisionalIndex } from "./receipt-index.ts";
import type { Run } from "./types";

// GitHub tree/blob URLs pin different versions of the same public recipe.
// Only fold a known rename. Never follow a submitter's link from the server.
function recipeFamily(url: string) {
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)(?:\/(?:tree|blob|releases\/tag)\/[\w.-]+(?:\/([^?#]*))?)?\/?$/i.exec(url);
  if (!match) return url;
  const repo = match[1].toLowerCase().replace(/\.git$/, "");
  const key = repo === "wojo/dsv41-1214-2x-spark-4m-turbo" ? "wojo/arcflash-dsv41-1214-4m-2x-spark" : repo;
  const path = match[2] ?? "";
  return [key, /^readme\.md$/i.test(path) ? "" : path];
}

// Host, port and display names do not change inference. Keep the order and
// repetition of every other option, including any published redactions.
function settings(args: string[]) {
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (/^--(?:host|port|name|served-model-name)(?:=|$)/.test(arg)) {
      if (!arg.includes("=") && args[i + 1] && !args[i + 1].startsWith("-")) i++;
    } else kept.push(arg);
  }
  return kept;
}

// Work only from validated public records. A matching model name, engine
// version or stack hash alone cannot identify a build. Incomplete evidence
// leaves the receipt independent, including archived bundle/1 results.
function buildKey(r: Run) {
  const { hardware: hw, software: sw, disclosure: d } = r;
  if (r.hidden || r.example || !isRanked(r.cert_level) || r.bundle_format !== "receiptbench-bundle/2" ||
    d?.setup_completeness !== "full" || !d.served_weights_verified || !d.served_weights_sha256 ||
    !d.all_ranks_captured || !r.recipe_url || !sw.launch_args?.length ||
    !r.harnesses?.sparklab?.head || !r.harnesses["tool-eval-bench"]?.head ||
    (sw.engine === "other" && !sw.engine_version)) return null;
  const args = settings(sw.launch_args);
  if (!args.some(arg => arg.trim() && arg !== "<redacted>") || !provisionalIndex(r)) return null;
  return JSON.stringify([
    r.submitter.toLowerCase(), recipeFamily(r.recipe_url), r.model_repo, d.served_weights_sha256,
    r.quant, r.fidelity_tier, hardwareKey(r), hw.gpus?.map(g => g.trim().toLowerCase()).sort(),
    hw.parallelism, hw.clock_cap_mhz, hw.power_limit_w, d.rank_count,
    sw.engine, sw.engine === "other" ? sw.engine_version : null, args,
    sw.spec_decoding, d.spec_decoding_mode, r.draft_model_repo, r.draft_model_revision, r.context_window,
    d.kv_cache_dtype, d.routing_exact, d.pruning_flags?.slice().sort(), d.single_mode_model, r.inferred_division,
    r.spec_version, r.harness_version, Object.keys(r.harnesses).sort().map(k => [k, r.harnesses![k].head]),
  ]);
}

// submitted_at is the start of the run. A late upload of an old measurement
// must not displace a more recent run. Scores never break ties.
function newestFirst(a: Run, b: Run) {
  return Date.parse(b.submitted_at) - Date.parse(a.submitted_at) ||
    (b.pr ?? 0) - (a.pr ?? 0) || b.run_id.localeCompare(a.run_id);
}

/** Server projection. Discard raw arguments and overwrite untrusted linkage. */
export function linkBuilds(runs: Run[]): Run[] {
  const latest = new Map<string, Run>();
  const keys = runs.map(r => {
    const key = buildKey(r);
    if (key) {
      const head = latest.get(key);
      if (!head || newestFirst(r, head) < 0) latest.set(key, r);
    }
    return key;
  });
  return runs.map((r, i) => {
    const key = keys[i];
    const head = key ? latest.get(key) : undefined;
    const { engine, engine_version, stack_hash, spec_decoding } = r.software;
    return {
      ...r, software: { engine, engine_version, stack_hash, spec_decoding },
      latest_run_id: head && head !== r ? head.run_id : undefined,
    };
  });
}

/** Build histories refer to the whole list, even when a filter hides a version. */
export function buildHistories(runs: Run[]) {
  const byId = new Map(runs.map(r => [r.run_id, r]));
  const groups = new Map<string, Run[]>();
  for (const r of runs) {
    const head = r.latest_run_id && byId.get(r.latest_run_id);
    if (!head) continue;
    const group = groups.get(head.run_id) ?? [head];
    group.push(r);
    groups.set(head.run_id, group);
  }
  for (const group of groups.values()) group.sort(newestFirst);
  return groups;
}
