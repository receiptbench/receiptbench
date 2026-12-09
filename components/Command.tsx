import { CopyButton } from "./CopyButton";

export function Command({ text, label }: { text: string; label?: string }) {
  return (
    <div className="min-w-0 space-y-3">
      <pre className="overflow-x-auto rounded-lg border border-line bg-bg p-4 font-mono text-sm leading-relaxed text-ink" tabIndex={0} aria-label="Command">
        <code>{text}</code>
      </pre>
      <CopyButton text={text} label={label} />
    </div>
  );
}
