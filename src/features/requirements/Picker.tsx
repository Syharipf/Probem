import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Check,
  ChevronDown,
  Plus,
  Search,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Signal,
  X,
} from "lucide-react";
import "./picker.css";

type Props = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  placeholder?: string;
  clear?: boolean;
  create?: boolean;
  searchable?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  display?: (value: string) => string;
};
const priorityIcons = new Map([
  ["Critical", Signal],
  ["High", SignalHigh],
  ["Medium", SignalMedium],
  ["Low", SignalLow],
]);
function Mark({ value }: { value: string }) {
  const Priority = priorityIcons.get(value);
  if (Priority) return <Priority data-priority={value} />;
  if (
    ["Draft", "In Review", "Approved", "Rejected", "Deferred"].includes(value)
  )
    return <i className="reqStatus" data-status={value} />;
  return null;
}
export function Picker({
  label,
  value,
  options,
  onChange,
  placeholder = "Select…",
  clear,
  create,
  searchable = create,
  disabled,
  icon,
  display = (v) => v,
}: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  const [query, search] = useState("");
  const [index, highlight] = useState(0);
  const term = query.trim();
  const choices = options.filter((v) =>
    display(v).toLowerCase().includes(term.toLowerCase()),
  );
  if (clear && !term) choices.unshift("");
  const add =
    create &&
    term &&
    !options.some((v) => v.toLowerCase() === term.toLowerCase());
  if (add) choices.unshift(term);
  const active = Math.min(index, choices.length - 1);
  function close() {
    toggle(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(v: string) {
    onChange(v);
    close();
  }
  function show() {
    search("");
    highlight(Math.max(0, options.indexOf(value) + (clear ? 1 : 0)));
    toggle(true);
  }
  useLayoutEffect(() => {
    if (!open) return;
    const menu = popup.current!,
      button = trigger.current!;
    function position() {
      const rect = button.getBoundingClientRect();
      if (!rect.width || button.matches(":disabled")) {
        toggle(false);
        return;
      }
      const below = innerHeight - rect.bottom;
      const up =
        below < Math.min(menu.scrollHeight + 14, 292) && rect.top > below;
      const width = Math.min(innerWidth - 16, Math.max(205, rect.width));
      Object.assign(menu.style, {
        width: width + "px",
        left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + "px",
        maxHeight:
          Math.max(70, Math.min(280, (up ? rect.top : below) - 12)) + "px",
        top: up ? "auto" : rect.bottom + 5 + "px",
        bottom: up ? innerHeight - rect.top + 5 + "px" : "auto",
      });
    }
    position();
    (menu.querySelector("input") ?? menu).focus({ preventScroll: true });
    function outside(e: Event) {
      if (!button.parentElement?.contains(e.target as Node)) toggle(false);
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open)
      document
        .getElementById(id + "-" + active)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);
  const aria = {
    "aria-label": label,
    "aria-activedescendant": active >= 0 ? id + "-" + active : undefined,
  };
  return (
    <div
      className="reqPicker"
      onKeyDown={(e) => {
        if (!open) {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            show();
          }
          return;
        }
        if (e.key === "Tab") {
          toggle(false);
          return;
        }
        if (
          !["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"].includes(
            e.key,
          ) ||
          e.nativeEvent.isComposing
        )
          return;
        if (searchable && ["Home", "End"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") close();
        else if (e.key === "Enter") {
          if (active >= 0) choose(choices[active]);
        } else if (choices.length)
          highlight(
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? choices.length - 1
                : (active + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                  choices.length,
          );
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="pickTrigger"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : show())}
      >
        {icon ?? <Mark value={value} />}
        <span>{value ? display(value) : placeholder}</span>
        <ChevronDown />
      </button>
      {open && (
        <div
          className="pickMenu"
          ref={popup}
          tabIndex={-1}
          role={searchable ? undefined : "listbox"}
          id={searchable ? undefined : id}
          {...(!searchable ? aria : {})}
        >
          {searchable && (
            <div className="pickSearch">
              <Search />
              <input
                {...aria}
                role="combobox"
                aria-expanded="true"
                aria-controls={id}
                placeholder={create ? "Search or create…" : "Search…"}
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  highlight(0);
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    search("");
                    highlight(0);
                    popup.current?.querySelector("input")?.focus();
                  }}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          <div
            className="pickList"
            role={searchable ? "listbox" : undefined}
            id={searchable ? id : undefined}
            aria-label={searchable ? label : undefined}
          >
            {choices.map((v, i) => (
              <div
                key={v}
                id={id + "-" + i}
                role="option"
                aria-selected={value === v}
                data-active={active === i}
                onPointerMove={() => highlight(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(v)}
              >
                {add && v === term ? <Plus /> : <Mark value={v} />}
                <span title={display(v)}>
                  {add && v === term
                    ? "Create “" + v + "”"
                    : v
                      ? display(v)
                      : placeholder}
                </span>
                {value === v && <Check />}
              </div>
            ))}
            {!choices.length && <p>No matches</p>}
          </div>
        </div>
      )}
    </div>
  );
}
