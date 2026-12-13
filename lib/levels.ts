import type { Level } from "./types";

export const LEVELS: Record<Level, { label: string; icon: string; tier: number; meaning: string; you: string }> = {
  submitted: { label: "Submitted", icon: "○", tier: 0, meaning: "A historical receipt accepted under the previous checks. It is public and unranked.", you: "See the pull request for its validation history." },
  valid: { label: "Harness-valid", icon: "✓", tier: 1, meaning: "The bot checks passed. The receipt is eligible for ranking where it has the required measurements.", you: "Open the receipt link posted on your pull request." },
  verified: { label: "Verified", icon: "✓✓", tier: 2, meaning: "A different account re-ran it and matched within tolerance. A maintainer records this by hand; hardware is not checked.", you: "Nothing. A maintainer records it." },
  reference: { label: "Reference", icon: "★", tier: 3, meaning: "Maintainers ran it on reference hardware, checked by an outside verifier.", you: "Nothing. Maintainers do it." },
};

export const LEVEL_ORDER: Level[] = ["submitted", "valid", "verified", "reference"];

export const CERT_FILTERS = [
  { value: "valid", label: "Harness-valid and up" },
  { value: "verified", label: "Verified and up" },
  { value: "reference", label: "Reference only" },
] as const;

export function effectiveLevel(run: { cert_level: Level; submitter: string; verifications?: { verifier: string; result: string }[] }): Level {
  const sub = run.submitter.trim().toLowerCase();
  const independent = (run.verifications ?? []).some((v) => v.result === "pass" && v.verifier.trim().toLowerCase() !== sub);
  if ((run.cert_level === "verified" || run.cert_level === "reference") && !independent) return "valid";
  return LEVELS[run.cert_level] ? run.cert_level : "submitted";
}

export function isRanked(level: Level) {
  return LEVELS[level].tier >= 1;
}
