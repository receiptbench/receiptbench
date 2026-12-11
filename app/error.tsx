"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="card max-w-xl space-y-3">
      <h1 className="text-2xl font-bold">This page is temporarily unavailable</h1>
      <p className="text-muted">Try again to fetch the latest data.</p>
      <button type="button" className="btn-secondary" onClick={reset}>Try again</button>
    </section>
  );
}
