"use client";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { viewHref } from "@/lib/board";

function subscribeFragment(notify: () => void) {
  window.addEventListener("receiptchange", notify);
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("receiptchange", notify);
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}

export function useViewFragment() {
  return useSyncExternalStore(subscribeFragment, () => location.hash.slice(1), () => "");
}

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

type ActiveView = { path: string; search?: string };
const Active = createContext<ActiveView | null>(null);
const SetActive = createContext<(view: ActiveView | null) => void>(() => {});

export function ReceiptNavigationProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveView | null>(null);
  return <SetActive.Provider value={setActive}>
    <Active.Provider value={active}>{children}</Active.Provider>
  </SetActive.Provider>;
}

export function useActiveView(path: string | null, search?: string) {
  const setActive = useContext(SetActive);
  useEffect(() => {
    setActive(path ? { path, search } : null);
    return () => setActive(null);
  }, [path, search, setActive]);
}

// The board may mount before the header's Suspense boundary hydrates. Keep
// the first header render identical to its server markup, then update hrefs.
const subscribe = () => () => {};
const client = () => true;
const server = () => false;

/** Retain the comparison while moving between the board, a receipt and Compare. */
export function useViewNavigation() {
  const params = useSearchParams(),
    path = usePathname(),
    view = useContext(Active),
    active = useSyncExternalStore(subscribe, client, server) ? view : null;
  // The header can render before the receipt has loaded or even on a 404.
  const source = path.startsWith("/run/") && path !== active?.path ? "/" : path;
  const search = active?.path === path ? active.search : undefined;
  return (href: string) => viewHref(source, href, new URLSearchParams(search ?? params));
}
