"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";

export function HeaderSubmit() {
  const pathname = usePathname();
  const onSubmit = pathname === "/submit";
  if (onSubmit) {
    return (
      <Link
        href="/submit"
        aria-current="page"
        className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-gold bg-panel2 px-2 text-base font-semibold text-ink min-[421px]:px-4"
      >
        <Icon name="upload" className="hidden text-gold lg:block" />
        Submit
      </Link>
    );
  }
  return (
    <Link
      href="/submit"
      aria-label="Submit your run"
      className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-amber px-2 text-base font-semibold text-on-amber hover:bg-[#ffc457] min-[421px]:px-4"
    >
      <Icon name="upload" className="hidden lg:block" />
      <span>Submit<span className="hidden lg:inline"> your run</span></span>
    </Link>
  );
}
