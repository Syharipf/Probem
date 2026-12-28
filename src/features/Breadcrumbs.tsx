import { available } from "../hosted";
import { useState, useRef, useLayoutEffect, useId } from "react";
import { ChevronLeft, ChevronRight, Check } from "lucide-react";
import { assuranceMenu, navigationLabel, stages, overview, settings, type Menu } from "../navigation";

export type Position = { stage?: string; menu: Menu; child?: string };
type Branch = { stage?: string; menu?: Menu };

export function Breadcrumbs({
  project,
  folder,
  position,
  select,
}: {
  project: string;
  folder?: string | null;
  position: Position;
  select: (value: Position) => void;
}) {
  const { stage, menu, child } = position;
  const levels: { label: string; branch: Branch }[] = [];
  if (stage) levels.push({ label: stage, branch: { stage } });
  if (child && menu === assuranceMenu) {
    levels.push({ label: menu[0], branch: { menu } });
    levels.push({ label: navigationLabel(child), branch: { stage, menu } });
  } else if (child) levels.push({ label: menu[0], branch: { stage, menu } });
  if (!levels.length) levels.push({ label: "Overview", branch: {} });
  const [popup, setPopup] = useState<{ index: number; branch: Branch }>();
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  function close() {
    setPopup(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  function navigate(target: Position) {
    close();
    select(target);
  }
  useLayoutEffect(() => {
    if (!popup) return;
    const container = list.current!;
    const button = trigger.current!;
    function place() {
      const rect = button.getBoundingClientRect();
      container.style.left =
        Math.max(
          8,
          Math.min(rect.left, window.innerWidth - container.offsetWidth - 8),
        ) + "px";
      container.style.top = rect.bottom + 6 + "px";
    }
    place();
    window.addEventListener("resize", place);

    const first =
      container.querySelector<HTMLButtonElement>("button[data-current=true]") ??
      container.querySelector<HTMLButtonElement>("button[data-destination]");
    first?.focus({ preventScroll: true });
    function outside(e: Event) {
      if (!nav.current?.contains(e.target as Node)) setPopup(undefined);
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [popup]);
  function options(index: number, branch: Branch) {
    const group = stages.find((s) => s.name === branch.stage);
    const open = (target: Branch) => setPopup({ index, branch: target });
    const entry = (
      label: string,
      current: boolean,
      sub: boolean,
      action: () => void,
    ) => (
      <button
        key={label}
        data-destination=""
        data-current={current}
        onClick={action}
      >
        {label}
        {sub ? <ChevronRight /> : current ? <Check /> : null}
      </button>
    );
    return (
      <div
        ref={list}
        id={id}
        className="crumbList"
        onKeyDown={(e) => {
          const buttons = Array.from(list.current!.querySelectorAll("button"));
          const at = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          if (e.key === "Escape") {
            e.preventDefault();
            close();
            return;
          }
          if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          buttons[
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? buttons.length - 1
                : (at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                  buttons.length
          ].focus();
        }}
      >
        {(branch.menu || group) && (
          <button
            className="crumbBack"
            onClick={() => open(branch.menu ? { stage: branch.stage } : {})}
          >
            <ChevronLeft />
            {branch.menu && group ? group.name : "All stages"}
          </button>
        )}
        {branch.menu
          ? branch.menu[2]?.filter(available).map((name) =>
              entry(navigationLabel(name), child === name, false, () =>
                navigate({
                  stage: branch.stage,
                  menu: branch.menu!,
                  child: name,
                }),
              ),
            )
          : group
            ? group.menus
                .filter(([page]) => available(page))
                .map((m) =>
                  entry(m[0], menu === m, !!m[2], () =>
                    m[2]
                      ? open({ stage: group.name, menu: m })
                      : navigate({ stage: group.name, menu: m }),
                  ),
                )
            : [
                ...stages.map((s) =>
                  entry(s.name, stage === s.name, true, () =>
                    open({ stage: s.name }),
                  ),
                ),
                entry(assuranceMenu[0], menu === assuranceMenu, true, () =>
                  open({ menu: assuranceMenu }),
                ),
                entry(settings[0], menu === settings, true, () =>
                  open({ menu: settings }),
                ),
              ]}
      </div>
    );
  }
  return (
    <nav ref={nav} className="crumbs" aria-label="Breadcrumb">
      <button
        className="crumb"
        title={folder ?? "Overview"}
        aria-label={project + " · Overview"}
        onClick={() => navigate({ menu: overview })}
      >
        {project}
      </button>
      {levels.map(({ label, branch }, i) => (
        <div className="crumbGroup" key={label}>
          <ChevronRight />
          <button
            className="crumb"
            aria-label={label + " menu"}
            aria-expanded={popup?.index === i}
            aria-controls={popup?.index === i ? id : undefined}
            onClick={(e) => {
              trigger.current = e.currentTarget;
              setPopup(popup?.index === i ? undefined : { index: i, branch });
            }}
          >
            {label}
          </button>
          {popup?.index === i && options(i, popup.branch)}
        </div>
      ))}
    </nav>
  );
}
