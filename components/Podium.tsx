"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Badge, ExampleTag } from "./Badge";
import { hardwareLabel } from "@/lib/hardware";
import { modelName, num } from "@/lib/format";
import type { Run } from "@/lib/types";

const PLACE = ["1st", "2nd", "3rd"];

let countedUp = false;

function Score({ value, digits, animate }: { value: number | null; digits: number; animate: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !animate || countedUp || value == null) return;
    countedUp = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const dur = 700;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = num(value * eased, digits) ?? "";
      if (p < 1) raf = requestAnimationFrame(tick);
      else el.textContent = num(value, digits) ?? "";
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      countedUp = false;
      el.textContent = num(value, digits) ?? "";
    };
  }, [value, digits, animate]);
  const text = num(value, digits);
  if (text === null) return <span className="text-muted">n/a</span>;
  return (
    <>
      <span ref={ref} aria-hidden="true">{text}</span>
      <span className="sr-only">{text}</span>
    </>
  );
}

export function timeAgo(iso: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
  const h = Math.floor(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.floor(h / 24);
  if (d < 30) return d + (d === 1 ? " day ago" : " days ago");
  const mo = Math.floor(d / 30);
  return mo + (mo === 1 ? " month ago" : " months ago");
}

export function Podium({ top, metricLabel, metricField, digits, newest, empty, countUp }: {
  top: Run[];
  metricLabel: string;
  metricField?: keyof Run["metrics"];
  digits: number;
  newest: Run | null;
  empty: string | null;
  countUp: boolean;
}) {
  if (empty || top.length === 0) {
    return (
      <section aria-labelledby="podium-h" className="podium-empty">
        <h2 id="podium-h" className="text-sm font-semibold text-muted">Podium</h2>
        <p className="mt-1 text-ink">{empty ?? "No runs on the podium yet."}</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="podium-h">
      <h2 id="podium-h" className="sr-only">Podium: top 3 on the current sort</h2>
      <ol className="podium">
        {top.slice(0, 3).map((r, i) => (
          <li key={r.run_id} className={"podium-card place-" + (i + 1)}>
            <div className="flex items-center justify-between gap-2">
              <span className={"place-tile place-tile-" + (i + 1)}>{PLACE[i]}</span>
              <Badge level={r.cert_level} />
            </div>
            <Link href={"/run/" + encodeURIComponent(r.run_id)} className="podium-link mt-3 block text-lg font-semibold text-ink">
              {modelName(r)}
            </Link>
            <p className="text-sm text-muted">
              {hardwareLabel(r.hardware.hardware_class)} {r.example ? <ExampleTag /> : null}
            </p>
            <p className="num mt-3 font-mono text-[32px] font-semibold leading-none text-ink">
              <Score value={(metricField ? r.metrics[metricField] : null) ?? null} digits={digits} animate={countUp} />
            </p>
            <p className="mt-1 text-xs text-muted">{metricLabel}</p>
          </li>
        ))}
      </ol>
      {newest ? (
        <p className="newest mt-3 text-sm text-muted">
          <span className="font-semibold text-ink">Newest receipt:</span>{" "}
          <Link href={"/run/" + encodeURIComponent(newest.run_id)} className="prose-link">{modelName(newest)}</Link>
          {" on " + hardwareLabel(newest.hardware.hardware_class) + ", "}
          <time dateTime={newest.submitted_at}>{timeAgo(newest.submitted_at)}</time>
        </p>
      ) : null}
    </section>
  );
}
