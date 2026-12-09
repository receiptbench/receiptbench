"use client";

import { useEffect, useRef } from "react";

/** Submits the parent GET form as soon as every select in it has a value. Without JS the button still works. */
export function AutoSubmit() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onChange = () => {
      const selects = [...form.querySelectorAll("select")];
      if (selects.length && selects.every((s) => s.value)) form.requestSubmit();
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, []);
  return <span ref={ref} hidden />;
}
