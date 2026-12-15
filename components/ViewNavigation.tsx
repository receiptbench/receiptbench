"use client";
import { useSearchParams, usePathname } from "next/navigation";
import { viewHref } from "@/lib/board";

/** Retain the comparison while moving between the board, a receipt and Compare. */
export function useViewNavigation() {
  const params = useSearchParams(),
    path = usePathname();
  return (href: string) => viewHref(path, href, new URLSearchParams(params));
}
