import { useId, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  Code,
  Link2,
  Eye,
  Pencil,
} from "lucide-react";
import "./description.css";

const tools = [
  [Bold, "Bold", "**", "b"],
  [Italic, "Italic", "*", "i"],
  [Strikethrough, "Strikethrough", "~~"],
  [List, "Bullet list", "- "],
  [ListOrdered, "Numbered list", "1. "],
  [Code, "Inline code", "`"],
  [Link2, "Link", "[", "k"],
] as const;

// Render the toolbar's Markdown subset as React text. Project content cannot navigate the webview.
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)
    .map((part, i) => {
      if (i % 2 === 0) return part;
      if (part.startsWith("**"))
        return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
      if (part.startsWith("~~")) return <s key={i}>{part.slice(2, -2)}</s>;
      if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
      const [label, url] = part.slice(1, -1).split("](");
      return (
        <u key={i} title={url}>
          {label}
        </u>
      );
    });
}

export function Description({
  readOnly,
  value,
  onChange,
}: {
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, toggle] = useState(false);
  function format(marker: string) {
    const el = input.current;
    if (!el || readOnly || el.disabled || preview) return;
    let start = el.selectionStart;
    const end = el.selectionEnd;
    let insert: string, from: number, to: number;
    if (marker.endsWith(" ")) {
      start = value.slice(0, start).lastIndexOf("\n") + 1;
      insert = value
        .slice(start, end)
        .split("\n")
        .map(
          (line, i) =>
            (marker === "1. " ? String(i + 1) + ". " : marker) +
            line.replace(/^(?:- |\d+\. )/, ""),
        )
        .join("\n");
      from = to = start + insert.length;
    } else {
      const selection = value.slice(start, end) || "text";
      const link = marker === "[";
      insert = marker + selection + (link ? "](https://)" : marker);
      from = start + marker.length;
      to = from + selection.length;
      if (link && start !== end) {
        from = to + 2;
        to = from + 8;
      }
    }
    onChange(value.slice(0, start) + insert + value.slice(end));
    el.focus();
    requestAnimationFrame(() => el.setSelectionRange(from, to));
  }
  return (
    <div className="reqDescription">
      <label htmlFor={id}>Description</label>
      <div className="mdBox">
        <div className="mdTools" role="group" aria-label="Markdown formatting">
          {tools.map(([Icon, title, marker, key]) => (
            <button
              type="button"
              key={title}
              title={
                key ? title + " (Ctrl/⌘+" + key.toUpperCase() + ")" : title
              }
              aria-label={title}
              disabled={readOnly || preview}
              onClick={() => format(marker)}
            >
              <Icon size={14} />
            </button>
          ))}
          <button
            type="button"
            aria-label={
              preview
                ? readOnly
                  ? "View Markdown"
                  : "Edit description"
                : "Preview description"
            }
            title={preview ? "Edit" : "Preview"}
            onClick={() => toggle(!preview)}
          >
            {preview ? <Pencil size={14} /> : <Eye size={14} />}
          </button>
        </div>
        {preview ? (
          <div className="mdPreview" aria-label="Description preview">
            {value
              ? value
                  .split("\n")
                  .map((line, i) => (
                    <div key={i}>{inline(line.replace(/^- /, "• "))}</div>
                  ))
              : "Nothing to preview."}
          </div>
        ) : (
          <textarea
            ref={input}
            readOnly={readOnly}
            id={id}
            value={value}
            rows={4}
            placeholder="Describe the expected behavior and its context."
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
              const tool = tools.find((t) => t[3] === e.key.toLowerCase());
              if (tool) {
                e.preventDefault();
                e.stopPropagation();
                format(tool[2]);
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
