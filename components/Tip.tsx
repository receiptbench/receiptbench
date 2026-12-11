"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import { Icon } from "./Icon";

/** Info icon with a tooltip that shows on hover and on keyboard focus. */
export function Tip({ text, label, floating = false }: { text: string; label: string; floating?: boolean }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);

  // Table headers sit inside a scroll region. Render their tooltip in the browser's top layer.
  const place = useCallback(() => {
    const button = buttonRef.current;
    const tip = tipRef.current;
    if (!button || !tip?.showPopover || !tip.matches(":popover-open")) return;
    const rect = button.getBoundingClientRect();
    const edge = 8;
    const gap = 6;
    const viewportRight = document.documentElement.clientWidth;
    const left = Math.max(edge, Math.min(rect.right + edge - tip.offsetWidth, viewportRight - tip.offsetWidth - edge));
    const below = rect.bottom + gap;
    const top = below + tip.offsetHeight < window.innerHeight - edge ? below : Math.max(edge, rect.top - tip.offsetHeight - gap);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }, []);

  const hide = useCallback(() => {
    const tip = tipRef.current;
    if (tip?.hidePopover && tip.matches(":popover-open")) tip.hidePopover();
  }, []);

  useEffect(() => {
    if (!floating) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("keydown", onKey);
    };
  }, [floating, hide, place]);

  function show() {
    const tip = tipRef.current;
    if (!floating || !tip?.showPopover) return;
    if (!tip.matches(":popover-open")) tip.showPopover();
    place();
  }

  return (
    <span className="tip" onMouseEnter={show} onMouseLeave={() => {
      if (document.activeElement !== buttonRef.current) hide();
    }}>
      <button
        ref={buttonRef}
        type="button"
        className="tip-btn"
        aria-label={"About " + label}
        aria-describedby={id}
        onFocus={show}
        onClick={show}
        onBlur={hide}
      >
        <Icon name="info" size={14} />
      </button>
      <span ref={tipRef} role="tooltip" id={id} popover={floating ? "manual" : undefined} className={"tip-body" + (floating ? " tip-floating" : "")}>{text}</span>
    </span>
  );
}
