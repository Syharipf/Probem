import { hosted, available } from "./hosted";
import { AccountMenu } from "./features/AccountMenu";
import { RemoveProject } from "./features/RemoveProject";
import { Breadcrumbs, type Position } from "./features/Breadcrumbs";
import { WorkspaceHome } from "./features/Overview";
import { RequirementPage } from "./features/requirements/Page";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  Download,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Folder,
  House,
  PanelLeft,
  X,
} from "lucide-react";
import "@fontsource-variable/noto-sans/index.css";
import "./style.css";
import "./features/records.css";
import { useProjects, type ProjectManager } from "./projects";
import { stages, overview, settings, type Menu } from "./navigation";

function Disclosure({
  label,
  children,
  initial = false,
  active = false,
  icon,
  action,
}: {
  label: string;
  children: ReactNode;
  initial?: boolean;
  active?: boolean;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  const [expanded, toggle] = useState(initial);
  useEffect(() => {
    if (active) toggle(true);
  }, [active]);
  return (
    <div className={"group" + (action ? " stageGroup" : "")}>
      <button
        className={"disclosure" + (active ? " selected" : "")}
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        {icon}
        <span>{label}</span>
        <ChevronRight />
      </button>
      {action}
      <div className="fold" inert={!expanded}>
        <div>{children}</div>
      </div>
    </div>
  );
}

function Projects({
  manager,
  remove,
  guarded,
}: {
  manager: ProjectManager;
  remove: (id: string) => void;
  guarded: Set<string>;
}) {
  const { openProjects, current, openFolder, visit, command } = manager;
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
        aria-pressed={!current}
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
            {child}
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
    <nav aria-label="STLC" className="tree">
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
      {!hosted && <div className="bottom">{item(settings)}</div>}
    </nav>
  );
}

function App() {
  const manager = useProjects();
  const guarded = useRef(new Set<string>()).current;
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
  const [report, setReport] = useState<string>();
  const [accountSlot, setAccountSlot] = useState<HTMLDivElement | null>(null);
  const [collapsed, collapse] = useState(() => window.innerWidth <= 540);
  const position = positions[id] ?? start;
  const select = (next: Position) =>
    setPositions((prev) => ({ ...prev, [id]: next }));
  const { stage, menu, child } = position;
  const trail = [
    manager.current?.name ?? "Workspace",
    stage,
    child && menu[0],
  ].filter(Boolean);
  const home = menu === overview && !manager.current;
  const workPage =
    child === "MCP" ||
    child === "Repositories" ||
    child === "Integrations" ||
    !!stage ||
    (menu === overview && !!manager.current);
  const title = child ?? menu[0];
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
            <Projects remove={remove} guarded={guarded} manager={manager} />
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
          <Breadcrumbs
            key={id + title}
            project={manager.current?.name ?? "Workspace"}
            folder={manager.current?.folder}
            position={position}
            select={select}
          />
          <div className="accountSlot" ref={setAccountSlot}>
            {!workPage && <AccountMenu project="Workspace" />}
          </div>
        </div>
        {manager.failure && (
          <div role="alert">
            {manager.failure}
            <button aria-label="Dismiss" onClick={() => manager.fail("")}>
              <X />
            </button>
          </div>
        )}
        {home && (
          <WorkspaceHome
            remove={remove}
            manager={manager}
            start={() =>
              setPositions((prev) => ({
                ...prev,
                [id]: {
                  stage: "Analysis",
                  menu: requirementsMenu,
                  child: "Details",
                },
              }))
            }
          />
        )}
        {!workPage && !home && (
          <h1 key={id + title} aria-live="polite">
            {title}
          </h1>
        )}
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
              view={
                positions[key]?.child ?? positions[key]?.menu[0] ?? "Overview"
              }
              go={(page) => {
                if (!available(page)) {
                  manager.fail("Open this tool in Probem desktop.");
                  return;
                }
                if (
                  page === "MCP" ||
                  page === "Repositories" ||
                  page === "Integrations"
                ) {
                  setPositions((prev) => ({
                    ...prev,
                    [key]: { menu: settings, child: page },
                  }));
                  return;
                }
                for (const group of stages) {
                  const target = group.menus.find(([label, , children]) =>
                    children ? children.includes(page) : label === page,
                  );
                  if (target) {
                    setPositions((prev) => ({
                      ...prev,
                      [key]: {
                        stage: group.name,
                        menu: target,
                        child: target[2] ? page : undefined,
                      },
                    }));
                    return;
                  }
                }
              }}
              showDetails={() =>
                setPositions((prev) => ({
                  ...prev,
                  [key]: {
                    stage: "Analysis",
                    menu: requirementsMenu,
                    child: "Details",
                  },
                }))
              }
              guarded={guarded}
            />
          );
        })}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
