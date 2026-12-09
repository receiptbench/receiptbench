import type { Metadata } from "next";
import { CREDITS } from "@/lib/credits";
import { HARNESSES } from "@/lib/harnesses";

export const metadata: Metadata = { title: "Credits" };

const CONFIRMED_VERIFIERS: string[] = [];

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function visible(row: [string, string, string, string]) {
  return !row[3].startsWith("Ask first") || CONFIRMED_VERIFIERS.includes(row[0]);
}

export default function Credits() {
  const groups = Object.entries(CREDITS).map(([name, rows]) => [name, rows.filter(visible)] as const).filter(([, rows]) => rows.length);
  return (
    <div className="space-y-12">
      <header>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[40px]">Credits</h1>
        <p className="mt-2 max-w-prose text-xl text-muted">ReceiptBench stands on other people&apos;s work. Both harnesses run unmodified from their own repos, pinned by commit.</p>
      </header>

      {groups.map(([name, rows]) => (
        <section key={name} aria-labelledby={slug(name)} className="space-y-3">
          <h2 id={slug(name)} className="text-xl font-semibold">{name}</h2>
          <ul className="space-y-3 md:hidden">
            {rows.map((r) => (
              <li key={r[0]} className="card space-y-1">
                <p className="font-semibold">{r[0]}</p>
                <p className="text-muted">{r[1]}</p>
                <p className="text-sm"><span className="text-muted">License: </span>{r[2]}</p>
                <p className="text-sm"><span className="text-muted">Attribution: </span>{r[3]}</p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-panel md:block">
            <table className="w-full border-collapse text-base">
              <caption className="sr-only">{name}</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Project or person</th>
                  <th scope="col" className="th">Used for</th>
                  <th scope="col" className="th">License</th>
                  <th scope="col" className="th">Attribution needed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r[0]}>
                    <th scope="row" className="td whitespace-normal text-left font-semibold">{r[0]}</th>
                    <td className="td whitespace-normal text-muted">{r[1]}</td>
                    <td className="td whitespace-normal">{r[2]}</td>
                    <td className="td whitespace-normal text-muted">{r[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section aria-labelledby="licenses" className="space-y-4">
        <h2 id="licenses" className="text-xl font-semibold">Harness licenses</h2>
        {HARNESSES.map((h) => (
          <div key={h.name} className="card space-y-2">
            <h3 className="font-semibold">
              <a href={h.url} className="prose-link">{h.owner}/{h.name}</a> <span className="font-normal text-muted">· {h.tier}</span>
            </h3>
            <p className="text-sm text-muted">
              Pinned to <a href={`${h.url}/tree/${h.commit}`} className="prose-link font-mono">{h.commit.slice(0, 12)}</a>
              {h.tag ? ` (${h.tag})` : ""}
            </p>
            <details className="disclosure">
              <summary>Show the MIT license text</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-4 font-mono text-sm text-ink" tabIndex={0}>{h.license}</pre>
            </details>
          </div>
        ))}
      </section>
    </div>
  );
}
