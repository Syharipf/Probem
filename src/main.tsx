import { PublishInbox, type Inbox } from "./features/assignmentInbox";
import { defectId } from "./features/execution/defectModel";
import { hosted, available } from "./hosted";
import { AccountMenu } from "./features/AccountMenu";
import { RemoveProject } from "./features/RemoveProject";
import { Breadcrumbs, type Position } from "./features/Breadcrumbs";
import { Guidebook } from "./features/Guidebook";
import { menuGuidebook } from "./features/menuGuidebook";
import { WorkspaceHome } from "./features/Overview";
import { RequirementPage } from "./features/requirements/Page";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { EventRow } from "./workspace";
import { activityTarget } from "./features/overviewModel";
import { showToast, ToastViewport } from "./toasts";
import {
  Bell,
  Check,
  Download,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Folder,
  House,
  PanelLeft,
  Terminal,
  X,
} from "lucide-react";
import "@fontsource-variable/noto-sans/index.css";
import "./style.css";
import "./features/records.css";
import { useProjects, type ProjectManager } from "./projects";
import { assuranceMenu, assurancePages, navigationLabel, stages, overview, settings, toolsIntegrations, type Menu } from "./navigation";

let nativeRouteCommit = false;

function transitionRoute(update: () => void) {
  const browser = document as Document & {
    startViewTransition?: (update: () => void) => { finished: Promise<void> };
  };
  if (!browser.startViewTransition) {
    update();
    return;
  }
  void browser
    .startViewTransition(() => {
      nativeRouteCommit = true;
      try {
        flushSync(update);
      } finally {
        nativeRouteCommit = false;
      }
    })
    .finished.catch(() => {});
}

function Disclosure({
  label,
  children,
  initial = false,
  active = false,
  icon,
  action,
  revealOnOpen = false,
}: {
  label: string;
  children: ReactNode;
  initial?: boolean;
  active?: boolean;
  icon?: ReactNode;
  action?: ReactNode;
  revealOnOpen?: boolean;
}) {
  const [expanded, toggle] = useState(initial);
  const header = useRef<HTMLButtonElement>(null);
  const fold = useRef<HTMLDivElement>(null);
  const revealAfterOpen = useRef(false);
  useEffect(() => {
    if (active) toggle(true);
  }, [active]);
  useLayoutEffect(() => {
    if (!revealOnOpen || !expanded || !revealAfterOpen.current) return;
    const button = header.current;
    const content = fold.current;
    const scroller = button?.closest<HTMLElement>(".stages") ?? button?.closest<HTMLElement>(".rail");
    if (!button || !content || !scroller) return;
    const reveal = () => {
      const bounds = scroller.getBoundingClientRect();
      const top = bounds.top + scroller.clientTop;
      const bottom = top + scroller.clientHeight;
      const headerTop = button.getBoundingClientRect().top;
      const contentBottom = content.getBoundingClientRect().bottom;
      const groupHeight = contentBottom - headerTop;
      let adjustment = 0;
      if (groupHeight >= scroller.clientHeight) adjustment = headerTop - top;
      else if (headerTop < top) adjustment = headerTop - top;
      else if (contentBottom > bottom) adjustment = contentBottom - bottom;
      if (Math.abs(adjustment) > 1) scroller.scrollTop += adjustment;
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === content && event.propertyName === "grid-template-rows") {
        reveal();
        revealAfterOpen.current = false;
      }
    };
    content.addEventListener("transitionend", onTransitionEnd);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = requestAnimationFrame(() => {
      reveal();
      if (reducedMotion) revealAfterOpen.current = false;
    });
    const fallback = window.setTimeout(() => {
      if (!revealAfterOpen.current) return;
      reveal();
      revealAfterOpen.current = false;
    }, 220);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
      content.removeEventListener("transitionend", onTransitionEnd);
    };
  }, [expanded, revealOnOpen]);
  return (
    <div className={"group" + (action ? " stageGroup" : "")}>
      <button
        ref={header}
        className={"disclosure" + (active ? " selected" : "")}
        aria-expanded={expanded}
        onClick={() => {
          const opening = !expanded;
          if (revealOnOpen) revealAfterOpen.current = opening;
          toggle(opening);
        }}
      >
        {icon}
        <span>{label}</span>
        <ChevronRight />
      </button>
      {action}
      <div className="fold" ref={fold} inert={!expanded}>
        <div>{children}</div>
      </div>
    </div>
  );
}

function Projects({
  manager,
  remove,
  guarded,
  toolsOpen,
  leaveTools,
}: {
  manager: ProjectManager;
  remove: (id: string) => void;
  guarded: Set<string>;
  toolsOpen: boolean;
  leaveTools: () => void;
}) {
  const { openProjects, current, command } = manager;
  const visit = (id: string) => {
    leaveTools();
    manager.visit(id);
  };
  const openFolder = () => {
    leaveTools();
    return manager.openFolder();
  };
  const list = useRef<HTMLDivElement>(null);
  async function closeProject(id: string) {
    if (guarded.has(id)) {
      visit(id);
      manager.fail("Save or discard your changes before closing this project.");
      return;
    }
    const row = list.current?.querySelector<HTMLElement>(
      `[data-project="${CSS.escape(id)}"]`,
    );
    if (manager.pending || row?.inert) return;
    const animate =
      row && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = animate
      ? row.animate(
          [
            { height: row.offsetHeight + "px", opacity: 1 },
            { height: "0px", opacity: 0 },
          ],
          { duration: 135, easing: "ease-out", fill: "forwards" },
        )
      : undefined;
    if (row) row.inert = true;
    if (animation) await animation.finished;
    const closed = await command("close", id);
    if (!closed && row) {
      row.inert = false;
      animation?.cancel();
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      switch (event.key.toLowerCase()) {
        case "o":
          openFolder();
          break;
        case "w":
          if (!current) return;
          void closeProject(current.id);
          break;
        case "tab": {
          if (!openProjects.length) return;
          const index = current
            ? openProjects.findIndex((t) => t.id === current.id)
            : event.shiftKey
              ? 0
              : -1;
          visit(
            openProjects[
              (index + (event.shiftKey ? -1 : 1) + openProjects.length) %
                openProjects.length
            ].id,
          );
          break;
        }
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const [expanded, toggle] = useState(true);
  useEffect(() => {
    if (current) toggle(true);
  }, [current?.id, openProjects.length]);
  useEffect(() => {
    if (expanded)
      list.current
        ?.querySelector("[aria-pressed=true]")
        ?.scrollIntoView({ block: "nearest" });
  }, [current?.id, expanded]);
  const closed = manager.items.filter((p) => !p.open);
  return (
    <nav className="projects" aria-label="Projects">
      <button
        className="workspaceHome"
        aria-pressed={!current && !toolsOpen}
        onClick={() => visit("")}
      >
        <House />
        Workspace
      </button>
      <button
        className="openFolder"
        onClick={openFolder}
        disabled={manager.pending}
      >
        <FolderPlus />
        Open folder<kbd>Ctrl O</kbd>
      </button>
      {manager.items.length > 0 && (
        <>
          <button
            className="disclosure"
            aria-expanded={expanded}
            onClick={() => toggle(!expanded)}
          >
            <ChevronRight />
            <span>Projects</span>
            <small key={openProjects.length}>{openProjects.length}</small>
          </button>
          <div className="fold" inert={!expanded}>
            <div>
              <div className="projectList" ref={list}>
                {openProjects.map((p) => (
                  <div
                    className="project"
                    key={p.id}
                    data-project={p.id}
                    data-active={current?.id === p.id}
                  >
                    <button
                      className="projectName"
                      aria-pressed={current?.id === p.id}
                      title={p.folder || p.name}
                      onClick={() => visit(p.id)}
                    >
                      {current?.id === p.id ? <FolderOpen /> : <Folder />}
                      <span>{p.name}</span>
                    </button>
                    <RemoveProject
                      project={p}
                      disabled={manager.pending}
                      remove={remove}
                    />
                    {current?.id === p.id && (
                      <Check aria-hidden="true" className="currentMark" />
                    )}
                    <button
                      className="icon closeProject"
                      title={"Close " + p.name}
                      aria-label={"Close " + p.name}
                      onClick={() => void closeProject(p.id)}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </div>
              {closed.length > 0 && (
                <Disclosure label="Recent projects">
                  <div className="projectList recentList">
                    {closed.map((p) => (
                      <div className="project" key={p.id}>
                        <button
                          className="projectName"
                          title={p.folder || p.name}
                          onClick={() => visit(p.id)}
                        >
                          <Folder />
                          <span>{p.name}</span>
                        </button>
                        <RemoveProject
                          project={p}
                          disabled={manager.pending}
                          remove={remove}
                        />
                      </div>
                    ))}
                  </div>
                </Disclosure>
              )}
            </div>
          </div>
        </>
      )}
    </nav>
  );
}

function Notifications({
  inbox,
  failure,
  dismiss,
}: {
  inbox?: Inbox;
  failure: string;
  dismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const hasAlerts = failure || !!inbox?.items.length || inbox?.error;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      className="notificationMenu"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        className="icon notificationTrigger"
        type="button"
        ref={trigger}
        title="Notifications"
        aria-label={hasAlerts ? "Notifications, alert available" : "Notifications"}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell aria-hidden="true" />
        {hasAlerts && <span className="notificationBadge" aria-hidden="true" />}
      </button>
      {open && (
        <div className="notificationPopup" id={id} role="region" aria-label="Notifications" tabIndex={0}>
          <h2>Notifications</h2>
          {inbox?.error && <p role="alert">{inbox.error}</p>}
          {inbox?.items.map(item => (
            <div className="notificationItem" key={item.id}>
              <p>Assigned to you · {defectId(item.defectId)} · {item.title}</p>
              <button type="button" aria-label={`Dismiss assignment for ${defectId(item.defectId)}`}
                onClick={() => {
                  void inbox.dismiss(item.id);
                  trigger.current?.focus();
                }}>Dismiss</button>
            </div>
          ))}
          {failure && (
            <div className="notificationItem">
              <p>{failure}</p>
              <button
                type="button"
                onClick={() => {
                  dismiss();
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          {!hasAlerts && (
            <p>No new notifications.</p>
          )}
        </div>
      )}
    </div>
  );
}

type ActivityProject = { name: string; events: EventRow[] };
const activityTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function ActivityLog({
  projects,
}: {
  projects: Record<string, ActivityProject>;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const entries = Object.entries(projects)
    .flatMap(([projectId, project]) =>
      project.events.map((event) => ({
        key: projectId + ":" + event.id,
        project: project.name,
        event,
      })),
    )
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at))
    .slice(0, 200);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      className="activityMenu"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        className="icon activityTrigger"
        type="button"
        ref={trigger}
        title="Activity log"
        aria-label="Activity log"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <Terminal aria-hidden="true" />
      </button>
      {open && (
        <div className="activityPopup" id={id} role="region" aria-label="Activity log" tabIndex={0}>
          <h2>Activity log</h2>
          {!entries.length ? (
            <p className="activityEmpty">No recorded activity.</p>
          ) : (
            <ol className="activityList">
              {entries.map(({ key, project, event }) => {
                const [label] = activityTarget(event);
                const at = new Date(event.at);
                return (
                  <li key={key}>
                    <strong>{label}</strong>
                    {event.detail && <p>{event.detail}</p>}
                    <small>
                      {project} · {event.role} · {Number.isNaN(at.valueOf()) ? event.at : activityTime.format(at)}
                    </small>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

const start: Position = { menu: overview };
const requirementsMenu = stages
  .find((s) => s.name === "Analysis")!
  .menus.find((m) => m[0] === "Requirements")!;

function Navigation({
  onDownload,
  position,
  select,
}: {
  onDownload?: (stage: string) => void;
  position: Position;
  select: (position: Position) => void;
}) {
  // Set the initial path once per project, then let each disclosure toggle independently.
  const [initial] = useState(position);
  function group(
    name: string,
    content: ReactNode,
    active: boolean,
    icon?: ReactNode,
    action?: ReactNode,
  ) {
    return (
      <Disclosure
        key={name}
        label={name}
        action={action}
        active={active}
        icon={icon}
        revealOnOpen
        initial={
          name === initial.stage ||
          name === initial.menu[0] ||
          (name === "Analysis" && initial.menu === overview)
        }
      >
        <div className="children">{content}</div>
      </Disclosure>
    );
  }
  function item(menu: Menu, stage?: string) {
    const [name, Icon, children] = menu;
    const active = menu === position.menu;
    if (children)
      return group(
        name,
        children.filter(available).map((child) => (
          <button
            key={child}
            aria-current={
              active && position.child === child ? "page" : undefined
            }
            onClick={() => select({ stage, menu, child })}
          >
            {navigationLabel(child)}
          </button>
        )),
        active,
        <Icon />,
      );
    return (
      <button
        key={name}
        aria-current={active ? "page" : undefined}
        onClick={() => select({ stage, menu })}
      >
        <Icon />
        {name}
      </button>
    );
  }
  return (
    <nav aria-label="Project navigation" className="tree">
      <div
        className="stages"
        role="region"
        aria-label="Stages"
        tabIndex={0}
      >
        {item(overview)}
        {stages.map(({ name, menus, icon: Icon }) =>
          group(
            name,
            menus
              .filter(([page]) => available(page))
              .map((menu) => item(menu, name)),
            position.stage === name,
            <Icon />,
            onDownload && (
              <button
                className="icon stageExport"
                aria-haspopup="dialog"
                aria-label={"Download " + name}
                title={"Download " + name}
                onClick={() => onDownload(name)}
              >
                <Download />
              </button>
            ),
          ),
        )}
        <div className="assuranceNavigation">{item(assuranceMenu)}</div>
      </div>
      <div className="bottom">
        {available(toolsIntegrations[0]) && item(toolsIntegrations)}
        {item(settings)}
      </div>
    </nav>
  );
}

function App() {
  const [inbox, setInbox] = useState<Inbox>();
  const manager = useProjects();
  const guarded = useRef(new Set<string>()).current;
  const [activityByProject, setActivityByProject] = useState<Record<string, ActivityProject>>({});
  const reportActivity = useCallback(
    (projectId: string, projectName: string, events: EventRow[]) => {
      setActivityByProject((current) => {
        const previous = current[projectId];
        if (previous?.name === projectName && previous.events === events) return current;
        return { ...current, [projectId]: { name: projectName, events } };
      });
    },
    [],
  );
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (guarded.size) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [guarded]);
  useEffect(() => {
    if (manager.failure) showToast(manager.failure, "error");
  }, [manager.failure]);
  function remove(id: string) {
    if (guarded.has(id)) {
      manager.visit(id);
      manager.fail(
        "Save or discard your changes before removing this project from the list.",
      );
      return;
    }
    void manager.command("remove", id);
  }
  const id = manager.current?.id ?? "workspace";
  const [positions, setPositions] = useState<Record<string, Position>>({});
  const [toolsOpen, setToolsOpen] = useState(false);
  const leaveTools = () => setToolsOpen(false);
  const [report, setReport] = useState<string>();
  const [accountSlot, setAccountSlot] = useState<HTMLDivElement | null>(null);
  const [collapsed, collapse] = useState(() => window.innerWidth <= 540);
  const position: Position = toolsOpen ? { menu: toolsIntegrations } : positions[id] ?? start;
  const select = (next: Position, projectKey = id) =>
    transitionRoute(() => {
      if (projectKey === id) setToolsOpen(next.menu === toolsIntegrations);
      if (next.menu !== toolsIntegrations) {
        setPositions((prev) => ({ ...prev, [projectKey]: next }));
      }
    });
  const { stage, menu, child } = position;
  const trail = [
    toolsOpen ? "Workspace" : manager.current?.name ?? "Workspace",
    stage,
    child && menu[0],
  ].filter(Boolean);
  const home = menu === overview && !manager.current;
  const workPage =
    child === "Workflow" ||
    child === "MCP" ||
    child === "My Access" ||
    child === "Repositories" ||
    child === "CI Workflows" ||
    toolsOpen ||
    menu === assuranceMenu ||
    !!stage ||
    (menu === overview && !!manager.current);
  const title = navigationLabel(child ?? menu[0]);
  const currentKey =
    toolsOpen
      ? "Tools & Integrations"
      : menu === overview
      ? "Overview"
      : menu === assuranceMenu
        ? child
          ? `Assurance Case/${navigationLabel(child)}`
          : "Assurance Case"
        : menu === settings
          ? child
            ? `Project Settings/${child}`
            : "Project Settings"
          : `${stage}/${menu[0]}${child ? `/${child}` : ""}`;
  const guideEntry = menuGuidebook.find((entry) => entry.id === currentKey);
  const routeSnapshot = JSON.stringify([id, currentKey]);
  const committedRoute = useRef(routeSnapshot);
  const routeAnimation = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (committedRoute.current === routeSnapshot) return;
    committedRoute.current = routeSnapshot;
    routeAnimation.current?.cancel();
    routeAnimation.current = null;
    if (nativeRouteCommit) return;
    const content = document.querySelector<HTMLElement>(
      "main > .reqPage:not([hidden]), main > .probemHome, main > h1",
    );
    if (!content || typeof content.animate !== "function") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = content.animate(
      [{ opacity: 0.88 }, { opacity: 1 }],
      { duration: reduced ? 100 : 150, easing: "ease-out" },
    );
    routeAnimation.current = animation;
    animation.onfinish = () => {
      if (routeAnimation.current === animation) routeAnimation.current = null;
    };
    return () => {
      if (routeAnimation.current === animation) {
        animation.cancel();
        routeAnimation.current = null;
      }
    };
  }, [routeSnapshot]);
  useEffect(() => {
    document.title = [...trail, title, "Probem"].join(" · ");
  });
  useEffect(() => {
    document
      .querySelector('.tree [aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [id, collapsed]);
  return (
    <div className="shell">
      <aside id="sidebar" inert={collapsed}>
        <div className="rail">
          <div className="brand">
            <img src="/probem.svg" width="24" height="24" alt="" />
            Probem
          </div>
          {!hosted && (
              <Projects remove={remove} guarded={guarded} manager={manager} toolsOpen={toolsOpen} leaveTools={leaveTools} />
          )}
          <Navigation
            onDownload={workPage ? setReport : undefined}
            key={id}
            position={position}
            select={select}
          />
        </div>
      </aside>
      <main>
        <div className="breadcrumb">
          <button
            className="icon"
            aria-expanded={!collapsed}
            aria-controls="sidebar"
            title="Toggle sidebar"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </button>
          {toolsOpen ? (
            <nav className="crumbs" aria-label="Breadcrumb">
              <button className="crumb" type="button" onClick={() => select(positions[id] ?? start)}>
                {manager.current?.name ?? "Workspace"}
              </button>
              <ChevronRight aria-hidden="true" />
              <span aria-current="page">Tools &amp; Integrations</span>
            </nav>
          ) : <Breadcrumbs
            key={id + title}
            project={manager.current?.name ?? "Workspace"}
            folder={manager.current?.folder}
            position={position}
            select={select}
          />}
          <div className="headerActions">
            <Notifications key={id} inbox={inbox} failure={manager.failure} dismiss={() => manager.fail("")} />
            <ActivityLog projects={activityByProject} />
            <div className="accountSlot" ref={setAccountSlot}>
              {!workPage && <AccountMenu project="Workspace" />}
            </div>
          </div>
        </div>
        {home && (
          <>
            {guideEntry && (
              <div className="guidebookHomeAction">
                <Guidebook entries={menuGuidebook} currentKey={guideEntry.id} />
              </div>
            )}
            <WorkspaceHome
              remove={remove}
              manager={manager}
              start={() =>
                transitionRoute(() =>
                  setPositions((prev) => ({
                    ...prev,
                    [id]: {
                      stage: "Analysis",
                      menu: requirementsMenu,
                      child: "Details",
                    },
                  })),
                )
              }
            />
          </>
        )}
        {!workPage && !home && (
          <>
            {guideEntry && (
              <div className="guidebookStandaloneAction">
                <Guidebook entries={menuGuidebook} currentKey={guideEntry.id} />
              </div>
            )}
            <h1 key={id + title} aria-live="polite">
              {title}
            </h1>
          </>
        )}
        <PublishInbox value={setInbox}>
        {[undefined, ...manager.openProjects].map((project) => {
          const key = project?.id ?? "workspace";
          return (
            <RequirementPage
              accountSlot={workPage && id === key ? accountSlot : null}
              report={workPage && id === key ? report : undefined}
              setReport={setReport}
              key={key}
              project={project}
              active={workPage && id === key}
              guideEntry={id === key ? guideEntry : undefined}
              backToProjects={hosted ? undefined : () => {
                leaveTools();
                manager.visit("");
              }}
              onActivity={reportActivity}
              view={
                toolsOpen && key === id
                  ? toolsIntegrations[0]
                  : positions[key]?.child ?? positions[key]?.menu[0] ?? "Overview"
              }
              go={(page) => {
                if (!available(page)) {
                  manager.fail("Open this tool in Probem desktop.");
                  return;
                }
                if (page === toolsIntegrations[0]) {
                  select({ menu: toolsIntegrations }, key);
                  return;
                }
                if (
                  page === "Workflow" ||
                  page === "MCP" ||
                  page === "My Access" ||
                  page === "Repositories" ||
                  page === "CI Workflows"
                ) {
                  select({ menu: settings, child: page }, key);
                  return;
                }
                if (assurancePages.some(entry => entry === page)) {
                  select({ menu: assuranceMenu, child: page }, key);
                  return;
                }
                for (const group of stages) {
                  const target = group.menus.find(([label, , children]) =>
                    children ? children.includes(page) : label === page,
                  );
                  if (target) {
                    select({ stage: group.name, menu: target, child: target[2] ? page : undefined }, key);
                    return;
                  }
                }
              }}
              showDetails={() =>
                transitionRoute(() =>
                  setPositions((prev) => ({
                    ...prev,
                    [key]: {
                      stage: "Analysis",
                      menu: requirementsMenu,
                      child: "Details",
                    },
                  })),
                )
              }
              guarded={guarded}
            />
          );
        })}
        </PublishInbox>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    <ToastViewport />
  </>,
);
