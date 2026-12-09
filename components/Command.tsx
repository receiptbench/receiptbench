import { CopyButton } from "./CopyButton";

export function CommandText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(<[^<>\n]+>)/g).map((part, i) =>
        part.startsWith("<") && part.endsWith(">") ? (
          <span key={i} className="ph">{part}</span>
        ) : (
          <span key={i}>
            {part.split(/(?<=[\/#=])/).map((seg, j) => (
              <span key={j}>
                {j ? <wbr /> : null}
                {seg}
              </span>
            ))}
          </span>
        ),
      )}
    </>
  );
}

export function Command({ text, label, copyable = true, disabledHint }: { text: string; label?: string; copyable?: boolean; disabledHint?: string }) {
  return (
    <div className="min-w-0 space-y-3">
      <pre className="cmd" tabIndex={0} role="region" aria-label="Command">
        <code><CommandText text={text} /></code>
      </pre>
      <CopyButton text={text} label={label} disabled={!copyable || /<[^<>\n]+>/.test(text)} disabledHint={disabledHint ?? "Replace the gold placeholders before you copy and run it."} />
    </div>
  );
}
