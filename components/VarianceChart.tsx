import { spreadPct } from "@/lib/format";

type Series = { name: string; values: number[] };

export function VarianceChart({ series }: { series: Series[] }) {
  const usable = series.filter((s) => s.values.length > 1);
  if (!usable.length) return <p className="text-muted">Repeat values were not recorded for this run.</p>;
  const devs = usable.map((s) => {
    const mean = s.values.reduce((a, b) => a + b, 0) / s.values.length;
    return { ...s, dev: s.values.map((v) => (mean ? ((v - mean) / mean) * 100 : 0)) };
  });
  const limit = Math.max(6, Math.ceil(Math.max(...devs.flatMap((d) => d.dev.map(Math.abs)))) + 1);
  const W = 360, H = 200, padL = 44, padR = 10, padT = 16, padB = 30;
  const y = (v: number) => padT + ((limit - v) / (2 * limit)) * (H - padT - padB);
  const colW = (W - padL - padR) / devs.length;
  const worst = Math.max(...usable.map((s) => spreadPct(s.values) ?? 0));
  const inside = worst <= 0.05;
  const summary = `Each dot is one repeat, shown as percent off the average. Largest spread ${(worst * 100).toFixed(1)} percent, ${inside ? "inside" : "outside"} the 5 percent band.`;

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={summary}>
        <rect x={padL} y={y(5)} width={W - padL - padR} height={y(-5) - y(5)} fill="#56d36418" />
        {[-5, 0, 5].map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#5a6473" : "#2a303a"} strokeDasharray={t === 0 ? undefined : "4 4"} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#a0a8b5" className="font-mono">{(t > 0 ? "+" : "") + t + "%"}</text>
          </g>
        ))}
        {devs.map((s, i) => {
          const cx = padL + colW * i + colW / 2;
          const step = Math.min(14, (colW - 20) / Math.max(1, s.dev.length - 1));
          return (
            <g key={s.name}>
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill="#a0a8b5">{s.name}</text>
              {s.dev.map((d, j) => (
                <circle key={j} cx={cx - ((s.dev.length - 1) * step) / 2 + j * step} cy={y(d)} r={4.5} fill="#6cb6ff" />
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 text-sm text-muted">
        <span aria-hidden="true" className={inside ? "text-green" : "text-amber"}>{inside ? "✓ " : "! "}</span>
        Largest spread {(worst * 100).toFixed(1)}%. {inside ? "Inside the ±5% band." : "Outside the ±5% band, flagged."}
      </figcaption>
      <details className="disclosure mt-3">
        <summary>Show repeat values as a table</summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">Every repeat value</caption>
          <thead>
            <tr><th scope="col" className="th">Metric</th><th scope="col" className="th text-right">Repeats</th><th scope="col" className="th text-right">Spread</th></tr>
          </thead>
          <tbody>
            {usable.map((s) => (
              <tr key={s.name}>
                <th scope="row" className="td text-left font-normal">{s.name}</th>
                <td className="td text-right font-mono">{s.values.join(", ")}</td>
                <td className="td text-right font-mono">{((spreadPct(s.values) ?? 0) * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
