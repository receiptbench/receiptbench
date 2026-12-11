"use client";

import { tiedWith } from "@/lib/stats";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { ModelLabel } from "./ModelLabel";
import { hardwareLabel } from "@/lib/hardware";
import { day, num } from "@/lib/format";
import type { Run } from "@/lib/types";

const PLACE = ["1st", "2nd", "3rd"];

let countedUp = false;

function reduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Score({ value, digits, animate }: { value: number | null; digits: number; animate: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !animate || countedUp || value == null) return;
    countedUp = true;
    if (reduced()) return;
    const start = performance.now();
    const dur = 600;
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
      el.textContent = num(value, digits) ?? "";
    };
  }, [value, digits, animate]);
  const text = num(value, digits);
  if (text === null) return <span className="text-muted">not recorded</span>;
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

export function shortAgo(iso: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h";
  const d = Math.floor(h / 24);
  if (d < 30) return d + "d";
  return Math.floor(d / 30) + "mo";
}

let clientNow: number | null = null;

function subscribeNow(cb: () => void) {
  clientNow = Date.now();
  const id = window.setInterval(() => {
    clientNow = Date.now();
    cb();
  }, 60_000);
  return () => window.clearInterval(id);
}

function getClientNow() {
  if (clientNow === null) clientNow = Date.now();
  return clientNow;
}

/**
 * Renders deterministic UTC dates during SSR/hydration (preventing #418 on ISR-cached pages)
 * and upgrades to live relative age on the client.
 */
export function RelativeTime({ iso }: { iso: string }) {
  const now = useSyncExternalStore(subscribeNow, getClientNow, () => null);
  const full = now === null ? day(iso) : timeAgo(iso, now);
  const short = now === null ? day(iso).replace(/, \d{4}$/, "") : shortAgo(iso, now);
  return (
    <time dateTime={iso} title={full} className="whitespace-nowrap">
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{full}</span>
    </time>
  );
}

function gapText(i: number, vals: (number | null)[], unit: string, better: "asc" | "desc", digits: number, tie = false) {
  const v = vals[i];
  if (v == null) return "";
  if (tie) return "Tied with " + (i === 0 ? "2nd" : PLACE[i - 1]) + " (within noise)";
  if (i === 0) {
    const next = vals[1];
    if (next == null) return "Only run on this sort";
    const d = Math.abs(v - next);
    if (d === 0) return "Tied with 2nd";
    return better === "asc" ? num(d, digits) + " " + unit + " faster than 2nd" : "+" + num(d, digits) + " " + unit + " ahead of 2nd";
  }
  const prev = vals[i - 1];
  if (prev == null) return "";
  const d = Math.abs(prev - v);
  if (d === 0) return "Tied with " + PLACE[i - 1];
  return better === "asc" ? num(d, digits) + " " + unit + " slower than " + PLACE[i - 1] : num(d, digits) + " " + unit + " behind " + PLACE[i - 1];
}

/**
 * Three-slot podium (2nd, 1st, 3rd) once 3+ runs exist; clean horizontal row for 1-2 runs; hidden when empty.
 */
export function Podium({ top, metricLabel, unit, metricField, better = "desc", digits, newest, countUp }: {
  top: Run[];
  metricLabel: string;
  unit: string;
  metricField?: keyof Run["metrics"];
  better?: "asc" | "desc";
  digits: number;
  newest: Run | null;
  filtered?: boolean;
  countUp: boolean;
}) {
  if (top.length === 0) return null;

  const fullPodium = top.length >= 3;
  const shown = fullPodium ? top.slice(0, 3) : top;
  const vals = shown.map((r) => {
    const v = metricField ? r.metrics[metricField] : null;
    return typeof v === "number" ? v : null;
  });

  return (
    <section aria-labelledby="podium-h" className="anchor">
      <h2 id="podium-h" className="sr-only">
        {fullPodium ? "Podium: top 3 by " : "Top runs by "}
        {metricLabel || "rank"}
      </h2>
      <ol className={(fullPodium ? "podium" : "podium-partial") + " podium-rise"}>
        {shown.map((r, i) => (
          <li key={r.run_id} className={"podium-slot place-" + (i + 1)}>
            <div className="podium-card podium-fade">
              <div className="podium-top">
                <span className={"place-tile place-tile-" + (i + 1)}>
                  {i === 0 ? <Icon name="trophy" size={14} /> : null}
                  {PLACE[i]}
                </span>
                <span className="podium-badge"><Badge level={r.cert_level} /></span>
              </div>
              <Link href={"/run/" + encodeURIComponent(r.run_id)} title={r.model_repo} className="podium-link"><ModelLabel repo={r.model_repo} /></Link>
              <p className="podium-hw" title={`${hardwareLabel(r.hardware.hardware_class)} · by @${r.submitter}`}>
                {hardwareLabel(r.hardware.hardware_class)} · <span className="font-mono">by @{r.submitter}</span>
              </p>
              <p className="podium-num num font-mono">
                <Score value={vals[i]} digits={digits} animate={countUp} />
                <span className="podium-unit"> {unit}</span>
              </p>
              <p className="podium-gap">{gapText(i, vals, unit, better, digits, !!metricField && !!shown[i] && !!shown[i === 0 ? 1 : i - 1] && tiedWith(shown[i], shown[i === 0 ? 1 : i - 1], metricField))}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="newest">
        {newest ? (
          <>
            <Icon name="receipt" className="text-muted" />
            <span className="shrink-0 font-semibold text-ink">Newest:</span>
            <Link href={"/run/" + encodeURIComponent(newest.run_id)} title={newest.model_repo} className="prose-link min-w-0 truncate"><ModelLabel repo={newest.model_repo} /></Link>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{hardwareLabel(newest.hardware.hardware_class)}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap font-mono">by @{newest.submitter}</span>
            <span aria-hidden="true">·</span>
            <RelativeTime iso={newest.submitted_at} />
          </>
        ) : null}
      </p>
    </section>
  );
}
