import { Plus, X } from "lucide-react";
import { useRef } from "react";
import { stepLines } from "./steps";
import "./test-steps.css";

export function TestSteps({
  label = "Test steps",
  required = true,
  value,
  disabled,
  onChange,
}: {
  label?: string;
  required?: boolean;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const steps = stepLines(value);
  function replace(index: number, lines: string[], focus?: number) {
    const next = [...steps];
    next.splice(index, 1, ...lines);
    onChange(next.join("\n"));
    if (focus !== undefined)
      requestAnimationFrame(() => {
        const input = list.current?.querySelectorAll("textarea")[focus];
        input?.focus();
        input?.setSelectionRange(input.value.length, input.value.length);
      });
  }
  function remove(index: number) {
    replace(index, [], Math.max(0, index - 1));
  }
  return (
    <div className="planWide testSteps" role="group" aria-label={label}>
      <div className="reqHeader">
        <strong>{label}{required ? " *" : " (optional)"}</strong>
        {!disabled && (
          <button
            type="button"
            onClick={() => replace(steps.length, [""], steps.length)}
          >
            <Plus />
            Add step
          </button>
        )}
      </div>
      <ol ref={list}>
        {steps.map((line, i) => (
          <li key={i}>
            <div>
              <textarea
                aria-label={"Step " + (i + 1)}
                rows={1}
                required={required && steps.length === 1}
                readOnly={disabled}
                value={line}
                placeholder="Describe the action"
                onChange={(e) => {
                  const lines = e.target.value.split("\n");
                  replace(
                    i,
                    lines,
                    lines.length > 1 ? i + lines.length - 1 : undefined,
                  );
                }}
                onKeyDown={(e) => {
                  if (disabled || e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const { selectionStart, selectionEnd } = e.currentTarget;
                    replace(
                      i,
                      [line.slice(0, selectionStart), line.slice(selectionEnd)],
                      i + 1,
                    );
                  } else if (
                    e.key === "Backspace" &&
                    !line &&
                    steps.length > 1
                  ) {
                    e.preventDefault();
                    remove(i);
                  }
                }}
              />
              {!disabled && steps.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  aria-label={"Remove step " + (i + 1)}
                  onClick={() => remove(i)}
                >
                  <X />
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!disabled && (
        <small>
          Press Enter for the next step, or paste several lines at once.
        </small>
      )}
    </div>
  );
}
