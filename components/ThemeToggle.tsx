"use client";

import { useId, useSyncExternalStore } from "react";

type Theme = "system" | "dark" | "oled" | "light" | "white";
const KEY = "rb-theme";
const THEMES: Theme[] = ["dark", "oled", "light", "white"];
const OPTIONS: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "dark", label: "Dark" },
  { value: "oled", label: "OLED" },
  { value: "light", label: "Light" },
  { value: "white", label: "White" },
];

function read(): Theme {
  const t = document.documentElement.getAttribute("data-theme") as Theme | null;
  return t && THEMES.includes(t) ? t : "system";
}

function subscribe(cb: () => void) {
  window.addEventListener("rb-theme", cb);
  return () => window.removeEventListener("rb-theme", cb);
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

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const id = useId();
  return (
    <div className="inline-flex items-center gap-2">
      <label htmlFor={id} className="text-sm text-muted">Theme</label>
      <select
        id={id}
        className="theme-select"
        value={theme}
        onChange={(e) => applyTheme(e.target.value as Theme)}
      >
        {OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}
