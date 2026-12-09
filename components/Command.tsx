import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

export function CommandText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(<[^<>\n]+>)/g).map((part, i) =>
        part.startsWith("<") && part.endsWith(">") ? (
          <span key={i} className="ph">{part}</span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/**
 * A command block. Copy is never disabled: with placeholders left it becomes "Copy template",
 * and a line lists what is still empty.
 */
export function Command({ text, label, missing }: { text: string; label?: string; missing?: string[] }) {
  const placeholders = [...new Set(text.match(/<[^<>\n]+>/g) ?? [])];
  const todo = missing ?? placeholders;
  return (
    <div className="min-w-0 space-y-3">
      <pre className="cmd" tabIndex={0} role="region" aria-label="Command">
        <code><CommandText text={text} /></code>
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <CopyButton text={text} label={todo.length ? "Copy template" : label ?? "Copy command"} />
        {todo.length ? (
          <p className="inline-flex items-start gap-2 text-sm text-muted">
            <Icon name="circle-alert" className="mt-1 text-gold" />
            <span>Still to fill in: {todo.join(", ")}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
