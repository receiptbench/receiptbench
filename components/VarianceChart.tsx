import { spreadPct } from "@/lib/format";
import { Icon } from "./Icon";

type Series = { name: string; values: number[]; unit?: string };

function fmtDrift(v: number | null | undefined) {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

function seriesDriftPct(values: number[]): number | null {
  if (values.length < 2 || values[0] === 0) return null;
  return ((values[values.length - 1] - values[0]) / values[0]) * 100;
}

export function VarianceChart({ series, deviation }: { series: Series[]; deviation: number | null }) {
  const usable = series.filter((s) => s.values.length > 1 && s.values.every(v => Number.isFinite(v) && v > 0));
  if (!usable.length) return <p className="text-muted">Repeat values were not recorded for this run.</p>;
  const devs = usable.map((s) => {
    const mean = s.values.reduce((a, b) => a + b, 0) / s.values.length;
    return { ...s, dev: s.values.map((v) => (mean ? ((v - mean) / mean) * 100 : 0)) };
  });
  const limit = Math.max(10, Math.ceil(Math.max(...devs.flatMap((d) => d.dev.map(Math.abs)))) + 2);
  const W = 460, H = 200, padL = 44, padR = 10, padT = 16, padB = 30;
  const y = (v: number) => padT + ((limit - v) / (2 * limit)) * (H - padT - padB);
  const colW = (W - padL - padR) / devs.length;
  const withinLimit = deviation !== null && deviation <= 10;
  const summary = deviation === null
    ? "Summary repeats only. Individual workload deviations are unavailable."
    : "Each dot shows one repeat relative to its workload mean. Maximum deviation " + deviation.toFixed(1) + " percent.";

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={summary}>
        <rect x={padL} y={y(5)} width={W - padL - padR} height={y(-5) - y(5)} fill={deviation === null ? "transparent" : withinLimit ? "var(--good-tint)" : "var(--bad-tint)"} />
        {[-10, -5, 0, 5, 10].filter((t) => Math.abs(t) <= limit).map((t) => (
          <g key={t}>
            <line
              x1={padL}
              x2={W - padR}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--muted)" : Math.abs(t) === 10 ? "var(--line-strong)" : "var(--line)"}
              strokeDasharray={t === 0 ? undefined : "4 4"}
            />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="font-mono">{(t > 0 ? "+" : "") + t + "%"}</text>
          </g>
        ))}
        {devs.map((s, i) => {
          const cx = padL + colW * i + colW / 2;
          const step = Math.min(14, (colW - 20) / Math.max(1, s.dev.length - 1));
          return (
            <g key={s.name}>
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">{s.name}</text>
              {s.dev.map((d, j) => (
                <circle key={j} cx={cx - ((s.dev.length - 1) * step) / 2 + j * step} cy={y(d)} r={4.5} fill="var(--gold)" />
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {deviation === null ? (
          <span className="text-muted">Summary only · Cannot check the 10% limit for each workload.</span>
        ) : (
          <>
            <span className={"delta " + (withinLimit ? "delta-good" : "delta-bad")}>
              <Icon name={withinLimit ? "check" : "triangle-alert"} size={12} />
              {deviation <= 5 ? "Within the 5% tight band" : withinLimit ? "Within the 10% limit" : "Over the 10% limit"}
            </span>
            <span className="text-muted">Max deviation from mean · {deviation.toFixed(1)}%</span>
          </>
        )}
      </figcaption>
      <details className="disclosure mt-3">
        <summary>Show repeat values as a table</summary>
        <div className="repeat-table-scroll" role="region" aria-label="Throughput repeat measurements" tabIndex={0}>
          <table className="mt-2 w-full text-sm">
            <caption className="sr-only">Every repeat value</caption>
            <thead>
              <tr>
                <th scope="col" className="th">Metric</th>
                <th scope="col" className="th text-right">Repeats</th>
                <th scope="col" className="th text-right">Drift</th>
                <th scope="col" className="th text-right">Max deviation</th>
              </tr>
            </thead>
            <tbody>
              {usable.map((s) => (
                <tr key={s.name}>
                  <th scope="row" className="td text-left font-normal">{s.name}</th>
                  <td className="td text-right font-mono">{s.values.join(", ")}{s.unit ? <span className="ml-1 text-xs text-muted">{s.unit}</span> : null}</td>
                  <td className="td text-right font-mono">{fmtDrift(seriesDriftPct(s.values))}</td>
                  <td className="td text-right font-mono">{(spreadPct(s.values)! * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
