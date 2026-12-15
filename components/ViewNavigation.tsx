"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { viewHref } from "@/lib/board";

export function SkipToContent() {
  return (
    <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-amber focus:px-4 focus:py-2 focus:font-semibold focus:text-on-amber"
      onClick={(event) => {
        const main = document.getElementById("main");
        if (!main) return;
        // Receipt sections use the fragment. Move focus without changing it.
        event.preventDefault();
        main.focus({ preventScroll: true });
        main.scrollIntoView({ block: "start" });
      }}>
      Skip to content
    </a>
  );
}

const ActiveReceipt = createContext<string | null>(null);
const SetActiveReceipt = createContext<(id: string | null) => void>(() => {});

export function ReceiptNavigationProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<string | null>(null);
  return <SetActiveReceipt.Provider value={setActive}>
    <ActiveReceipt.Provider value={active}>{children}</ActiveReceipt.Provider>
  </SetActiveReceipt.Provider>;
}

export function useRankedReceipt(id: string | null) {
  const setActive = useContext(SetActiveReceipt);
  useEffect(() => {
    setActive(id);
    return () => setActive(null);
  }, [id, setActive]);
}

/** Retain the comparison while moving between the board, a receipt and Compare. */
export function useViewNavigation() {
  const params = useSearchParams(),
    path = usePathname(),
    active = useContext(ActiveReceipt);
  // The header can render before the receipt has loaded or even on a 404.
  const source = path.startsWith("/run/") && path !== "/run/" + active ? "/" : path;
  return (href: string) => viewHref(source, href, new URLSearchParams(params));
}
