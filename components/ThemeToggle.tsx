"use client";

import { useSyncExternalStore } from "react";
import { Icon, type IconName } from "./Icon";

type Theme = "system" | "dark" | "light";
const KEY = "rb-theme";
const OPTIONS: { value: Theme; label: string; icon: IconName }[] = [
  { value: "system", label: "System", icon: "monitor" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "light", label: "Light", icon: "sun" },
];

function read(): Theme {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "dark" || t === "light" ? t : "system";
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
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex overflow-hidden rounded-[6px] border border-line-strong">
      {OPTIONS.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          onClick={() => applyTheme(o.value)}
          className={"inline-flex min-h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium " + (i ? "border-l border-line-strong " : "") + (theme === o.value ? "bg-panel2 text-ink" : "text-muted hover:text-ink")}
        >
          <Icon name={o.icon} size={14} />
          {o.label}
          {theme === o.value ? <Icon name="check" size={14} /> : null}
        </button>
      ))}
    </div>
  );
}
