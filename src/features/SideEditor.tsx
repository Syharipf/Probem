import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Maximize2, Minimize2, X } from "lucide-react";

export function SideEditor({
  title,
  busy,
  close,
  children,
  error,
  dirty,
}: {
  title: string;
  busy: boolean;
  close: () => void;
  children: ReactNode;
  error?: string;
  dirty?: boolean;
}) {
  const [wide, expand] = useState(false);
  const [mini, minimize] = useState(false);
  const [discard, confirm] = useState(false);
  const changed = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!mini && !body.current?.contains(document.activeElement))
      body.current
        ?.querySelector<HTMLElement>(
          "input:enabled, textarea:enabled, button.pickTrigger:enabled",
        )
        ?.focus({ preventScroll: true });
  }, [mini]);
  function markChanged() {
    if (dirty !== undefined) return;
    changed.current = true;
    confirm(false);
  }
  function dismiss() {
    if (busy) return;
    if (!(dirty ?? changed.current)) return close();
    minimize(false);
    confirm(true);
  }
  return (
    <section
      className={
        "reqEditor sideEditor" + (wide ? " wide" : "") + (mini ? " mini" : "")
      }
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        if (discard) confirm(false);
        else dismiss();
      }}
    >
      <div className="reqTools">
        <b>{title}</b>
        <button
          type="button"
          className="icon"
          aria-label={mini ? "Restore editor" : "Minimize editor"}
          onClick={() => minimize(!mini)}
        >
          {mini ? <ChevronUp /> : <ChevronDown />}
        </button>
        {!mini && (
          <button
            type="button"
            className="icon"
            aria-label={wide ? "Narrow editor" : "Expand editor"}
            onClick={() => expand(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
        <button
          type="button"
          className="icon"
          aria-label="Close editor"
          disabled={busy}
          onClick={dismiss}
        >
          <X />
        </button>
      </div>
      {!mini && discard && (
        <div className="reqButtons discardPrompt" role="alert">
          Discard changes?
          <button onClick={() => confirm(false)}>Keep editing</button>
          <button disabled={busy} onClick={close}>
            Discard
          </button>
        </div>
      )}
      <div
        className="editorBody"
        hidden={mini}
        ref={body}
        onChangeCapture={markChanged}
        onClickCapture={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[role="option"], .heatRow button')
          )
            markChanged();
        }}
        onKeyDownCapture={(event) => {
          if (
            event.key === "Enter" &&
            event.target instanceof Element &&
            event.target
              .closest(".reqPicker")
              ?.querySelector('[aria-expanded="true"]')
          )
            markChanged();
        }}
      >
        {error && <p role="alert">{error}</p>}
        {children}
      </div>
    </section>
  );
}
