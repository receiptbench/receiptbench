"use client";

import { useState } from "react";
import { Icon, type IconName } from "./Icon";

export type ChangeScope = "cli" | "site" | "standard";

export interface ChangelogEntry {
  id: string;
  version: string;
  date: string;
  title: string;
  scopes: ChangeScope[];
  items: { scope: ChangeScope; text: string }[];
}

const SCOPE_META: Record<ChangeScope, { label: string; icon: IconName }> = {
  cli: { label: "CLI", icon: "terminal" },
  site: { label: "Site", icon: "globe" },
  standard: { label: "Standard", icon: "scale" },
};

const FILTERS: { id: "all" | ChangeScope; label: string }[] = [
  { id: "all", label: "All updates" },
  { id: "cli", label: "CLI" },
  { id: "site", label: "Site" },
  { id: "standard", label: "Standard" },
];

export function ChangelogTimeline({ entries }: { entries: ChangelogEntry[] }) {
  const [filter, setFilter] = useState<"all" | ChangeScope>("all");

  const visible = entries
    .map((e) => ({
      ...e,
      filteredItems: filter === "all" ? e.items : e.items.filter((i) => i.scope === filter),
    }))
    .filter((e) => e.filteredItems.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter changelog by area">
          {FILTERS.map((f) => {
            const count =
              f.id === "all"
                ? entries.reduce((sum, e) => sum + e.items.length, 0)
                : entries.reduce((sum, e) => sum + e.items.filter((i) => i.scope === f.id).length, 0);
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                data-active={filter === f.id}
                onClick={() => setFilter(f.id)}
                className="quickpick"
              >
                {f.label} <span className="font-mono text-xs opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
        <p className="font-mono text-xs text-muted">
          {visible.length} {visible.length === 1 ? "release" : "releases"}
        </p>
      </div>

      <ol key={filter} className="about-panel-fade relative space-y-6 border-l border-line-strong pl-5 sm:pl-7">
        {visible.map((e, idx) => (
          <li key={e.id} className="relative">
            <span
              aria-hidden="true"
              className="absolute -left-[25px] top-5 h-2.5 w-2.5 rounded-full border-2 border-bg sm:-left-[33px]"
              style={{ background: idx === 0 ? "var(--gold)" : "var(--muted)" }}
            />

            <section aria-labelledby={"c-" + e.id} className="about-feature-card card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      idx === 0
                        ? "rounded-md border border-gold/50 px-2 py-0.5 font-mono text-xs font-semibold text-gold"
                        : "req-pill text-xs"
                    }
                    style={idx === 0 ? { background: "var(--gold-soft)" } : undefined}
                  >
                    {e.version}
                  </span>
                  <time dateTime={e.date} className="font-mono text-xs text-muted">
                    {e.date}
                  </time>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {e.scopes.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1 rounded border border-line bg-bg px-2 py-0.5 font-mono text-[11px] text-muted">
                      <Icon name={SCOPE_META[s].icon} size={11} className="text-gold" />
                      {SCOPE_META[s].label}
                    </span>
                  ))}
                </div>
              </div>

              <h2 id={"c-" + e.id} className="text-lg font-semibold text-ink sm:text-xl">
                {e.title}
              </h2>

              <ul className="space-y-2.5">
                {e.filteredItems.map((item) => (
                  <li key={item.text} className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
                    <Icon
                      name={SCOPE_META[item.scope].icon}
                      size={14}
                      className="mt-1 text-gold"
                    />
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          </li>
        ))}
      </ol>
    </div>
  );
}
