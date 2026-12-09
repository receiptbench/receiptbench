export function Metric({ label, value, unit, note }: { label: string; value: string | null; unit?: string; note?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1">
        {value === null ? (
          <span className="text-[28px] font-semibold text-muted">n/a</span>
        ) : (
          <span className="font-mono text-[28px] font-semibold text-ink">
            {value}
            {unit ? <span className="ml-1 text-sm font-normal text-muted">{unit}</span> : null}
          </span>
        )}
        {note ? <span className="mt-1 block text-sm text-muted">{note}</span> : null}
      </dd>
    </div>
  );
}
