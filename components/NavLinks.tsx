"use client";

import Link from "next/link";
import { useViewNavigation } from "./ViewNavigation";
import { usePathname } from "next/navigation";

function normalizePath(p: string | null) {
  if (!p || p === "/index" || p === "/index/") return "/";
  return p;
}

export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const viewHref=useViewNavigation();
  const pathname = normalizePath(usePathname());

  function isActive(href: string) {
    if (href === "/") return pathname === "/" || pathname.startsWith("/run/");
    return pathname === href || pathname.startsWith(href + "/");
  }

  return (
    <nav aria-label="Main" className="hidden lg:block">
      <ul className="flex items-center gap-x-1">
        {items.map((n) => {
          const active = isActive(n.href);
          return (
            <li key={n.href}>
              <Link
                href={viewHref(n.href)}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "relative inline-flex min-h-11 items-center rounded-lg bg-panel2/80 px-2.5 text-sm font-semibold text-ink lg:px-3.5 lg:text-base"
                    : "relative inline-flex min-h-11 items-center rounded-lg px-2.5 text-sm font-semibold text-muted transition-colors hover:bg-panel2/40 hover:text-ink lg:px-3.5 lg:text-base"
                }
              >
                {n.label}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2.5 bottom-1.5 h-[2px] rounded-full"
                    style={{ background: "var(--gold)" }}
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
