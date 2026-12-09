"use client";

import { useEffect, useRef, useState } from "react";

const RECEIPT = [
  "     RECEIPTBENCH",
  "   SPARK STACK #2",
  "--------------------------",
  "C1 .......... 175 tok/s",
  "TTFT ........ 100 ms",
  "**************************",
  "THANK YOU FOR BENCHMARKING",
  " NO REFUNDS ON VIBES",
].join("\n");

const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];

const CONSOLE = [
  "+------------------------------+",
  "|        RECEIPTBENCH          |",
  "|  Hi, you opened devtools.    |",
  "|  Run it yourself:            |",
  "|  receiptbench.dev/agents.md  |",
  "|  ****************************|",
  "|  NO REFUNDS ON VIBES         |",
  "+------------------------------+",
].join("\n");

let logged = false;

/**
 * Small, calm extras. No layout changes: everything is position fixed or a data attribute.
 * 1) Click the logo 5 times within 2s: a thermal receipt prints. Esc or click tears it off.
 * 2) Konami code: Spark link mode for the session.
 * 5) A receipt in the devtools console.
 */
export function EasterEggs() {
  const [receipt, setReceipt] = useState<"off" | "on" | "tearing">("off");
  const [toast, setToast] = useState<string | null>(null);
  const clicks = useRef<number[]>([]);
  const keys = useRef<string[]>([]);
  const stripRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!logged) {
      logged = true;
      console.log(CONSOLE);
    }
    try {
      if (sessionStorage.getItem("rb-spark-link")) document.documentElement.setAttribute("data-spark-link", "");
    } catch {}
    function onClick(e: MouseEvent) {
      const logo = (e.target as HTMLElement).closest("[data-logo]");
      if (!logo) return;
      const now = Date.now();
      clicks.current = [...clicks.current.filter((t) => now - t < 2000), now];
      if (clicks.current.length >= 5) {
        clicks.current = [];
        e.preventDefault();
        setReceipt("on");
      }
    }
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      keys.current = [...keys.current, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-KONAMI.length);
      if (keys.current.join(" ") === KONAMI.join(" ")) {
        keys.current = [];
        document.documentElement.setAttribute("data-spark-link", "");
        try {
          sessionStorage.setItem("rb-spark-link", "1");
        } catch {}
        setToast("200 Gb/s link established");
      }
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (receipt !== "on") return;
    stripRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setReceipt("tearing");
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [receipt]);

  useEffect(() => {
    if (receipt !== "tearing") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setReceipt("off"), reduce ? 0 : 200);
    return () => clearTimeout(t);
  }, [receipt]);

  return (
    <>
      {receipt !== "off" ? (
        <button
          ref={stripRef}
          type="button"
          className="thermal"
          data-tearing={receipt === "tearing" ? "" : undefined}
          aria-label="Printed receipt: ReceiptBench, Spark stack 2, C1 175 tok/s, TTFT 100 ms. Thank you for benchmarking. No refunds on vibes. Press to tear it off."
          onClick={() => setReceipt("tearing")}
        >
          <span aria-hidden="true">{RECEIPT}</span>
        </button>
      ) : null}
      <div role="status" aria-live="polite" className="sr-only">{toast ?? ""}</div>
      {toast ? <div className="toast" aria-hidden="true">{toast}</div> : null}
    </>
  );
}
