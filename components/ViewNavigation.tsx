"use client";
import { useSearchParams, usePathname } from "next/navigation";
import { parseView, query } from "@/lib/board";
import { validRunId } from "@/lib/rowcheck";

/** Retain the comparison while moving between the board, a receipt and Compare. */
export function useViewNavigation() {
  const params = useSearchParams(),
    path = usePathname();
  return (href: string) => {
    if (!params.has("v") || (href !== "/compare" && href !== "/")) return href;
    const s = parseView(new URLSearchParams(params), []);
    const p = new URLSearchParams(query(s));
    if (href === "/compare") {
      if (path === "/compare") return "/compare?" + params;
      const current = path.startsWith("/run/") ? path.split("/")[2] : "";
      const ids = [...new Set([...s.pins.split(","), current])].filter((id) => validRunId(id, true)).slice(0, 3);
      ids.forEach((id, i) => p.set(["a", "b", "c"][i], id));
    }
    return href + "?" + p;
  };
}
