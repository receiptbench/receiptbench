"use client";

import { useEffect, useRef } from "react";

/** Publishes the sticky header height as --header-h. 0 when the header is not sticky (mobile). */
export function HeaderSize() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const header = ref.current?.parentElement;
    const el = header?.querySelector<HTMLElement>(".header-row") ?? header;
    if (!el) return;
    const update = () => {
      const sticky = getComputedStyle(el).position === "sticky";
      document.documentElement.style.setProperty("--header-h", (sticky ? el.offsetHeight : 0) + "px");
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (header && header !== el) ro.observe(header);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  return <span ref={ref} hidden />;
}
