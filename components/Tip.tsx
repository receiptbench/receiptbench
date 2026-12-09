"use client";

import { useId } from "react";
import { Icon } from "./Icon";

/** Info icon with a tooltip that shows on hover and on keyboard focus. */
export function Tip({ text, label }: { text: string; label: string }) {
  const id = useId();
  return (
    <span className="tip">
      <button type="button" className="tip-btn" aria-label={"About " + label} aria-describedby={id}>
        <Icon name="info" size={14} />
      </button>
      <span role="tooltip" id={id} className="tip-body">{text}</span>
    </span>
  );
}
