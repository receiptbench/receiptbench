import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-4 py-12">
      <h1 className="text-3xl font-bold">Not found</h1>
      <p className="text-muted">That page or run does not exist. Runs can disappear if their bundle is withdrawn.</p>
      <Link href="/" className="btn-primary">Back to the leaderboard</Link>
    </div>
  );
}
