"use client";

import { useEffect, useSyncExternalStore } from "react";

type Theme = "system" | "dark" | "oled" | "light" | "white";
type Fixed = Exclude<Theme, "system">;
const KEY = "rb-theme";
const CYCLE: Fixed[] = ["dark", "oled", "light", "white"];
const LABEL: Record<Fixed, string> = { dark: "Dark", oled: "OLED", light: "Light", white: "White" };

function isFixed(v: string | null): v is Fixed {
  return !!v && (CYCLE as string[]).includes(v);
}

function read(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (isFixed(saved)) return saved;
  } catch {}
  const t = document.documentElement.getAttribute("data-theme");
  return isFixed(t) ? t : "system";
}

function subscribe(cb: () => void) {
  window.addEventListener("rb-theme", cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  mq.addEventListener("change", cb);
  return () => {
    window.removeEventListener("rb-theme", cb);
    window.removeEventListener("storage", onStorage);
    mq.removeEventListener("change", cb);
  };
}

function systemTheme(): Fixed {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  try {
    if (t === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {}
  window.dispatchEvent(new Event("rb-theme"));
}

function Icon({ theme }: { theme: Fixed }) {
  const common = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (theme === "dark") return <svg {...common}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>;
  if (theme === "oled") return <svg {...common}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" /></svg>;
  if (theme === "light")
    return (
      <svg {...common}>
        <circle cx="12" cy="9" r="3.2" />
        <path d="M12 2.5v1.6M12 13.9v1.4M5.4 9H3.8M20.2 9h-1.6M7.3 4.3 6.2 3.2M17.8 4.3l-1.1 1.1" />
        <path d="M4 18.5h16M6.5 21.5h11" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="4" fill="currentColor" />
      <path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
    </svg>
  );
}

export function ThemeToggle() {
  const stored = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const sys = useSyncExternalStore(subscribe, systemTheme, () => "dark" as Fixed);
  useEffect(() => {
    const root = document.documentElement;
    if (stored === "system") {
      if (root.hasAttribute("data-theme")) root.removeAttribute("data-theme");
    } else if (root.getAttribute("data-theme") !== stored) {
      root.setAttribute("data-theme", stored);
    }
  }, [stored]);
  const current: Fixed = stored === "system" ? sys : stored;
  const next = CYCLE[(CYCLE.indexOf(current) + 1) % CYCLE.length];
  const label = "Theme: " + LABEL[current] + (stored === "system" ? " (system)" : "") + ". Click to switch to " + LABEL[next];
  return (
    <button
      type="button"
      className="theme-btn"
      aria-label={label}
      title={label}
      onClick={() => applyTheme(next)}
    >
      <span key={current} className="theme-btn-icon">
        <Icon theme={current} />
      </span>
      <span className="sr-only" aria-live="polite">{"Theme: " + LABEL[current]}</span>
    </button>
  );
}
