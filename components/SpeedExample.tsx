"use client";

import { useState } from "react";
import { indexMax, indexParts, speedCredit, timingCredit } from "@/lib/receipt-index";

export function TaskSpeedExample({ version }: { version: "0.7" | "0.6" }) {
  const [seconds, setSeconds] = useState(17);
  const credit = timingCredit(seconds);
  const parts = indexParts(version);
  const points = (parts[0].max + parts[1].max * credit) / 109;
  const id = version === "0.7" ? "task-time-example" : "task-time-example-v06";
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel2 p-4">
      <label htmlFor={id} className="rb-row spread">
        <strong>Time for one fully correct task · v{version}</strong>
        <span className="font-mono">{seconds} s</span>
      </label>
      <input id={id} className="block min-h-9 w-full" type="range"
        min={1} max={60} step={1} value={seconds}
        aria-valuetext={seconds === 1 ? "1 second" : seconds + " seconds"}
        onChange={e => setSeconds(e.currentTarget.valueAsNumber)} />
      <div role="status" className="space-y-2 text-sm">
        {parts.map(({ key, label }) => {
          const percent = key === "tools" ? 100 : credit * 100;
          return (
            <div key={key} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2">
              <span>{label}</span>
              <span className="h-2 bg-line" aria-hidden="true">
                <span className={"block h-full " + (key === "tools" ? "bg-gold" : "bg-(--rb-pass)")}
                  style={{ width: percent + "%" }} />
              </span>
              <span className="text-right font-mono">{Math.round(percent)}%</span>
            </div>
          );
        })}
        <p>This task adds <strong className="font-mono">{points.toFixed(3)}</strong> of a possible{" "}
          {(indexMax(version) / 109).toFixed(3)} points.</p>
      </div>
    </div>
  );
}

export function SpeedExample() {
  const [rate, setRate] = useState(50);
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel2 p-4">
      <label htmlFor="rate-example" className="rb-row spread">
        <strong>Example · One chat, draftable text</strong>
        <span className="font-mono">{rate} tokens/s</span>
      </label>
      <input id="rate-example" className="block min-h-7 w-full accent-gold" type="range"
        min={0} max={150} step={1} value={rate} aria-valuetext={rate+" tokens per second"}
        onChange={e=>setRate(e.currentTarget.valueAsNumber)} />
      <div aria-live="polite" aria-atomic="true" className="space-y-2">
        {(["0.5","0.4"] as const).map(version=>{
          const credit = speedCredit(rate,100,version);
          return <div key={version} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-sm">
            <span>v{version}</span>
            <span className="h-2 bg-line" aria-hidden="true">
              <span className={"block h-full "+(version==="0.5"?"bg-gold":"bg-muted")} style={{width:credit*100+"%"}}/>
            </span>
            <span className="font-mono">{(credit*2.5).toFixed(2)} / 2.50</span>
          </div>;
        })}
      </div>
      <p className="rb-small">Move the slider to try a speed. Both versions give full credit at 100 tokens/s for this test. This example uses no submitted data and changes no scores.</p>
    </div>
  );
}
