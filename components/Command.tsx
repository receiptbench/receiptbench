import { CopyButton } from "./CopyButton";
import { Icon } from "./Icon";

export function CommandText({ text }: { text: string }) {
  const tokens = text.split(/(<[^<>\n]+>|--[a-z0-9-]+|'[^'\n]*')/g);
  return (
    <>
      {tokens.map((part, i) => {
        if (!part) return null;
        if (part.startsWith("<") && part.endsWith(">")) {
          return <span key={i} className="ph">{part}</span>;
        }
        if (part.startsWith("'")) {
          if (part.includes("<") && part.includes(">")) {
            return <span key={i} className="ph">{part}</span>;
          }
          return <span key={i} className="cmd-val">{part}</span>;
        }
        if (part.startsWith("--")) {
          return <span key={i} className="cmd-flag">{part}</span>;
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

/**
 * A command block. Copy is never disabled: with placeholders left it becomes "Copy template",
 * and a line lists what is still empty.
 */
export function Command({
  text,
  label,
  missing,
  primaryWhenReady = false,
  readyNote,
}: {
  text: string;
  label?: string;
  missing?: string[];
  primaryWhenReady?: boolean;
  readyNote?: string;
}) {
  const placeholders = [...new Set(text.match(/<[^<>\n]+>/g) ?? [])];
  const todo = missing ?? placeholders;
  const ready = todo.length === 0;
  return (
    <div className="min-w-0 space-y-3">
      <pre className="cmd" tabIndex={0} role="region" aria-label="Command">
        <code><CommandText text={text} /></code>
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <CopyButton
          text={text}
          label={ready ? label ?? "Copy command" : "Copy template"}
          primary={primaryWhenReady && ready}
        />
        {!ready ? (
          <p className="inline-flex items-start gap-2 text-sm text-muted">
            <Icon name="circle-alert" className="mt-1 text-gold" />
            <span>Still to fill in: {todo.join(", ")}</span>
          </p>
        ) : readyNote ? (
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-good">
            <Icon name="check" size={14} />
            <span>{readyNote}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
