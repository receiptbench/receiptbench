import { timingSafeEqual } from "node:crypto";

const workflow = "https://api.github.com/repos/receiptbench/receiptbench/actions/workflows/submissions.yml";
const interval = 30 * 60 * 1000;

type WorkflowRun = {
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const token = process.env.RECEIPTBENCH_ACTIONS_TOKEN;
  if (!token) return new Response("GitHub dispatch is not configured", { status: 503 });

  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  const history = await fetch(workflow + "/runs?branch=main&per_page=30", {
    headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
  });
  if (!history.ok) return new Response("GitHub history failed: " + history.status, { status: 502 });
  const { workflow_runs: runs }: { workflow_runs: WorkflowRun[] } = await history.json();
  const cutoff = Date.now() - interval;
  // A manual run may only check the test dataset or have dry_run enabled.
  const covered = runs.some((run) =>
    run.status !== "completed" ||
    (run.event === "schedule" && run.conclusion === "success" && Date.parse(run.created_at) > cutoff)
  );
  if (covered) return Response.json({ dispatched: false });

  const dispatch = await fetch(workflow + "/dispatches", {
    method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ ref: "main", inputs: { dry_run: false } }),
  });
  if (!dispatch.ok) return new Response("GitHub dispatch failed: " + dispatch.status, { status: 502 });
  return Response.json({ dispatched: true });
}
