import type { BundleFormat, Division, Run, RunDisclosure } from "./types";

const SHA64_RE = /^[0-9a-f]{64}$/;

export const DIVISION_ORDER: readonly Division[] = ["exact", "approximate", "undisclosed"] as const;

export const DIVISION_META: Record<
  Division,
  { label: string; shortLabel: string; meaning: string }
> = {
  exact: {
    label: "Exact (Unpruned)",
    shortLabel: "Exact",
    meaning:
      "No runtime expert or token dropping. Verified with bundle/2 disclosure, local weight hashes, full setup, and the C8-vs-C1 batch-parity probe.",
  },
  approximate: {
    label: "Approximate / Pruned",
    shortLabel: "Approximate",
    meaning:
      "Uses runtime expert pruning or coalescing (such as Coal4, CoalMax, or EXPERT_TOPP), or did not pass batch parity. Adds no score bonus or penalty.",
  },
  undisclosed: {
    label: "Undisclosed / Legacy",
    shortLabel: "Undisclosed",
    meaning:
      "Legacy bundle/1 receipt or partial setup without structured pruning disclosure and batch-parity proof. Adds no score bonus or penalty.",
  },
};

export type DivisionInfo = {
  division: Division;
  meta: (typeof DIVISION_META)[Division];
  reason: string;
};

/**
 * Signed-bundle disclosures from the initial bundle/1 dataset whose `notes` field
 * was dropped from `runs.jsonl` during publication. Bound strictly by both
 * `run_id` and `bundle_sha256` on the default dataset, matching `archive-evidence.json`.
 */
const ARCHIVED_PRUNING_RECORDS: Record<string, { id: string; reason: string }> = {
  "05682c5439f3ac1ef1c11ebf53716e4436dc3d962a14033aced5f24449f22d50": {
    id: "c849587b-a8e8-435c-9eb6-d2122078442e",
    reason: "Signed bundle notes disclose Coal4 2..36 expert coalescing.",
  },
  "46e207734fd29ae5aba1edac1ec73ffb6e6cd0160d3062a43ec80ee1626a6b3d": {
    id: "bcaa79a4-d745-4582-9a17-88d3e8607397",
    reason: "Signed bundle notes disclose Coal4 2..36 expert coalescing.",
  },
  "a6c9dd34b29e6ee9c1950e851f4e14a536f41588c2567d81a1b918f406623aee": {
    id: "9c1dc13a-1b2a-4392-b653-34fd852b9cdf",
    reason: "Signed bundle notes disclose Patch 0017 CoalMax expert coalescing.",
  },
};

const PRUNING_TOKEN_RE =
  /(?:^|[^A-Z0-9])(COAL(?:MAX|\d+)|EXPERT[_-]?TOPP|TOP[_-]?P[_-]?PRUN(?:E|ED|ING)|COALESC(?:ED|ING)|EXPERT[_-]?PRUN(?:E|ED|ING)|PRUNED)(?=[^A-Z0-9]|$)/gi;
const NEGATION_RE =
  /(?:^|[^A-Z0-9])(?:NO|NOT|NON|WITHOUT|ZERO|NEVER|DISABLE[DS]?)(?:[ \t]*[-_][ \t]*|[ \t]+)(?:RUNTIME[ \t_-]+)?(?:MOE[ \t_-]+)?(?:(?:EXPERT|TOKEN|HEAD|TOP[_-]?P)[ \t_-]+)?$/i;

function info(division: Division, reason: string): DivisionInfo {
  return { division, meta: DIVISION_META[division], reason };
}

function hasPruningToken(value: unknown): boolean {
  if (typeof value !== "string" || !value) return false;
  PRUNING_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PRUNING_TOKEN_RE.exec(value)) !== null) {
    const token = match[1];
    const tokenStart = match.index + (match[0].length - token.length);
    const prefix = value.slice(Math.max(0, tokenStart - 40), tokenStart);
    if (!NEGATION_RE.test(prefix)) return true;
  }
  return false;
}

function isCleanDisclosure(d: RunDisclosure | null | undefined): d is RunDisclosure {
  return !!d && typeof d === "object" && !Array.isArray(d);
}

type DivisionInput = Pick<Run, "run_id" | "bundle_sha256" | "quant" | "recipe_url" | "software"> & {
  bundle_format?: BundleFormat | null;
  notes?: string;
  disclosure?: RunDisclosure | null;
  inferred_division?: Division;
  division_reason?: string;
};

/**
 * Classify a run into a read-only routing division with zero score effect.
 * Never self-asserts Exact without verified bundle/2 disclosure and batch parity,
 * and never echoes untrusted free-text notes or launch arguments into `reason`.
 */
export function inferDivision(run: DivisionInput, defaultDataset = false): DivisionInfo {
  // Check explicit archived disclosures and pruning metadata BEFORE allowing Exact,
  // so a contradictory disclosure can never promote a pruned run to Exact.
  if (defaultDataset && typeof run.bundle_sha256 === "string" && Object.hasOwn(ARCHIVED_PRUNING_RECORDS, run.bundle_sha256)) {
    const record = ARCHIVED_PRUNING_RECORDS[run.bundle_sha256];
    if (record.id === run.run_id) {
      return info("approximate", record.reason);
    }
  }

  const args = Array.isArray(run.software?.launch_args) ? run.software.launch_args : [];
  if (
    hasPruningToken(run.quant) ||
    hasPruningToken(run.software?.engine_version) ||
    args.some(hasPruningToken) ||
    hasPruningToken(run.notes)
  ) {
    return info("approximate", "Recorded run metadata discloses expert pruning or coalescing.");
  }

  const d = isCleanDisclosure(run.disclosure) ? run.disclosure : null;
  if (d) {
    const flags = Array.isArray(d.pruning_flags) ? d.pruning_flags.filter(f => typeof f === "string" && f.trim()) : [];
    if (d.routing_exact === false || flags.length > 0) {
      return info("approximate", "Structured disclosure reports runtime pruning or approximate routing.");
    }
    if (d.batch_parity_passed === false) {
      return info("approximate", "Did not pass the C8-vs-C1 greedy batch-parity probe.");
    }
    const weightsShaOk = typeof d.served_weights_sha256 === "string" && SHA64_RE.test(d.served_weights_sha256);
    if (
      run.bundle_format === "receiptbench-bundle/2" &&
      d.routing_exact === true &&
      flags.length === 0 &&
      d.batch_parity_passed === true &&
      d.setup_completeness === "full" &&
      d.served_weights_verified === true &&
      weightsShaOk &&
      d.all_ranks_captured === true &&
      Boolean(run.recipe_url)
    ) {
      return info("exact", "Verified bundle/2 disclosure, local weight hashes, full setup, all-rank provenance, and batch parity.");
    }
  }

  if (run.bundle_format === "receiptbench-bundle/2") {
    return info("undisclosed", "Bundle/2 receipt missing one or more Exact division requirements.");
  }
  if (!run.recipe_url) {
    return info("undisclosed", "Partial setup with no structured pruning disclosure or batch-parity probe.");
  }
  return info("undisclosed", "Legacy bundle/1 receipt without structured pruning disclosure or batch-parity probe.");
}

export function resolveDivision(run: DivisionInput, defaultDataset = false): DivisionInfo {
  if (run.inferred_division && DIVISION_ORDER.includes(run.inferred_division)) {
    const reason =
      typeof run.division_reason === "string" && run.division_reason.length > 0
        ? run.division_reason
        : DIVISION_META[run.inferred_division].meaning;
    return info(run.inferred_division, reason);
  }
  return inferDivision(run, defaultDataset);
}
