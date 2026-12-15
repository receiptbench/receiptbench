"use client";

import Link from "next/link";
import { useViewNavigation } from "./ViewNavigation";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";

export function MobileMenu({ items }: { items: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const rawPath = usePathname();
  const viewHref=useViewNavigation();
  const pathname = !rawPath || rawPath === "/index" || rawPath === "/index/" ? "/" : rawPath;

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector("a")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    }
    function closeOutside(e: PointerEvent | FocusEvent) {
      if (!ref.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button ref={btn} type="button" aria-expanded={open} aria-controls="mobile-menu" aria-label="Menu" onClick={() => setOpen(!open)} className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-ink hover:bg-panel2">
        <Icon name={open ? "x" : "menu"} size={22} />
      </button>
      {open ? (
        <div ref={ref} id="mobile-menu" className="absolute inset-x-0 top-full border-b border-line bg-bg shadow-[var(--shadow)]">
          <ul className="mx-auto max-w-[1360px] px-4 py-2">
            {items.map((n) => (
              <li key={n.href}>
                <Link href={viewHref(n.href)} aria-current={(n.href === "/" ? pathname === "/" || pathname.startsWith("/run/") : pathname === n.href || pathname.startsWith(n.href + "/")) ? "page" : undefined} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-lg px-3 font-semibold text-ink hover:bg-panel2 aria-[current=page]:text-gold">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="menu-theme mx-auto max-w-[1360px] items-center gap-3 border-t border-line px-7 py-2 text-sm text-muted">
            <ThemeToggle />
            <span>Theme</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
