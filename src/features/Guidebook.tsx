import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ClipboardList,
  GitBranch,
  Info,
  Lightbulb,
  Link2,
  Users,
  X,
} from "lucide-react";
import "./guidebook.css";

export type GuidebookEntry = {
  id: string;
  group: string;
  title: string;
  path: string;
  purpose: string;
  steps: string[];
  example?: string;
  next?: string;
};

type TabId = "alur" | "peran" | "cara" | "hubungan" | "catatan";
const tabs: { id: TabId; label: string; icon: typeof Info }[] = [
  { id: "alur", label: "Workflow", icon: GitBranch },
  { id: "peran", label: "Roles", icon: Users },
  { id: "cara", label: "How to use", icon: ClipboardList },
  { id: "hubungan", label: "Related menus", icon: Link2 },
  { id: "catatan", label: "Notes", icon: Lightbulb },
];

const rolesByGroup: Record<string, { role: string; detail: string }[]> = {
  Overview: [
    { role: "All roles", detail: "Use the summary and your project access to choose what to work on next." },
    { role: "QA Lead", detail: "Follow up on gates, risks, and decisions that require approval." },
    { role: "Viewer", detail: "Review progress and open pages available to your account." },
  ],
  Analysis: [
    { role: "Tester", detail: "Create requirements, criteria, risks, questions, and testability reviews within your project permissions." },
    { role: "QA Lead", detail: "Review baselines and handle available approvals or risk acceptances." },
    { role: "Product Manager", detail: "Review business impact and approve Critical risk proposals when required." },
  ],
  Planning: [
    { role: "Tester", detail: "Prepare test plans, strategies, estimates, schedules, and test criteria." },
    { role: "QA Lead", detail: "Review plan readiness and manage available gate or waiver decisions." },
    { role: "Viewer", detail: "Review plans and criteria without changing them." },
  ],
  Development: [
    { role: "Tester", detail: "Create scenarios, cases, suites, data, and automation mappings within your permissions." },
    { role: "Developer", detail: "Prepare scripts and move defects through to Ready for Retest." },
    { role: "QA Lead", detail: "Review coverage and artifact readiness for the project baseline." },
  ],
  Environment: [
    { role: "Tester", detail: "Document environments and run permitted readiness checks." },
    { role: "QA Lead", detail: "Confirm readiness or grant temporary exceptions under project policy." },
    { role: "Viewer", detail: "Review configuration without changing project values." },
  ],
  Execution: [
    { role: "Tester", detail: "Run tests or import results, record evidence, and retest defects." },
    { role: "Developer", detail: "Diagnose and fix defects; the final status is Ready for Retest." },
    { role: "QA Lead", detail: "Manage waivers and closure or release decisions that require lead access." },
  ],
  Closure: [
    { role: "Tester", detail: "Ensure run results and target-build evidence are complete for review." },
    { role: "QA Lead", detail: "Manage quality gates, decisions, signatures, snapshots, and backup recovery." },
    { role: "Product Manager", detail: "Approve business impact for Critical risk proposals when required." },
  ],
  "Assurance Case": [
    { role: "Tester", detail: "Edit arguments, update references, comment, and raise challenges." },
    { role: "Developer", detail: "Review and comment; do not approve or change the graph." },
    { role: "QA Lead", detail: "Approve Supported branches, accept time-bound gaps, freeze snapshots, and manage gates." },
    { role: "Product Manager", detail: "Review arguments and endorse active gap acceptances." },
  ],
  "Project Settings": [
    { role: "QA Lead", detail: "Manage project settings and access according to backend controls." },
    { role: "Tester", detail: "Use or change project configuration where permitted." },
    { role: "Viewer", detail: "Review available settings without changing them." },
  ],
};

const notesByGroup: Record<string, string[]> = {
  Overview: ["Use the summary to choose follow-up work. Make changes in the relevant menu."],
  Analysis: ["Requirement or acceptance-criteria changes can affect baseline approval and retest needs.", "Keep record IDs and sources consistent when linking analysis."],
  Planning: ["Navigation stays open; plan checks run when an action requires them.", "Align the target build, scope, and exit criteria before review."],
  Development: ["Mapping keys must be unique and match the runner report.", "A script reference does not install tools or dependencies."],
  Environment: ["Do not store tokens or passwords as plain values; use secret references.", "Saving an endpoint sends no request, but a health check contacts it."],
  Execution: ["Review the preview and report mappings before importing.", "Run only trusted scripts and runners; some local runners use desktop account permissions."],
  Closure: ["Use the same target build and revision when comparing results.", "Restore replaces project data and clears related readiness and signatures."],
  "Assurance Case": ["Accepted means a gap is temporarily accepted; it does not prove the claim passed.", "Source changes can make a branch Stale and invalidate related approvals."],
  "Project Settings": ["Backend permissions determine which actions are available.", "Do not copy MCP tokens or credentials into project notes."],
};

const routeNotes: Record<string, string[]> = {
  "Environment/Environments/Variables": ["Store only the variable name and source reference; never paste a secret value into the form."],
  "Environment/Environments/Endpoints": ["Health checks send a request to the endpoint. Limit checks to authorized systems."],
  "Execution/Project Scripts": ["Scripts run directly with desktop account permissions and are not sandboxed; review commands before approving."],
  "Execution/API Testing/HTTP Client": ["Mutating requests to Production endpoints require confirmation. Request bodies and responses have size limits."],
  "Execution/Security Testing/OWASP ZAP": ["This menu imports a local JSON report; it does not run an active scan."],
  "Execution/Accessibility Testing/Lighthouse": ["Automated scores do not replace manual keyboard and screen-reader checks."],
  "Execution/Accessibility Testing/axe-core": ["Review the context of each finding; automated results do not explain impact for every user."],
  "Closure/Archive": ["Verify backup integrity and preview the restore before proceeding; restore replaces saved data."],
  "Closure/Reports": ["Exports may include project text and source IDs; review them before sharing."],
  "Closure/Release Decision": ["Conditional decisions need an action, owner, and due date. A signature records the decision for the active revision."],
  "Assurance Case/Review": ["Gap acceptance requires a reason and expiry date; PM endorsement is recorded separately."],
  "Assurance Case/Snapshots": ["Snapshots are frozen; source changes do not update an existing snapshot."],
  "Project Settings/MCP": ["MCP tokens expire and must be stored as secrets."],
};

const overviewLinks = [
  "Analysis/Requirements",
  "Planning/Test Plan",
  "Execution/Test Runs",
  "Closure/Metrics & Analytics",
];

function relatedEntries(entry: GuidebookEntry, entries: GuidebookEntry[]) {
  if (entry.id === "Overview")
    return overviewLinks.flatMap((id) => entries.filter((item) => item.id === id));

  const slash = entry.id.lastIndexOf("/");
  const parentId = slash > 0 ? entry.id.slice(0, slash) : "";
  const parent = parentId ? entries.find((item) => item.id === parentId) : undefined;
  const children = entries.filter((item) => item.id.startsWith(`${entry.id}/`));
  const siblings = parent
    ? entries.filter(
        (item) => item.id.startsWith(`${parent.id}/`) && item.id !== entry.id,
      )
    : [];
  const groupPages = entries.filter(
    (item) => item.group === entry.group && item.id !== entry.id,
  );
  return [...(parent ? [parent] : []), ...children, ...siblings].length
    ? [...(parent ? [parent] : []), ...children, ...siblings].slice(0, 7)
    : groupPages.slice(0, 5);
}

export function Guidebook({
  entries,
  currentKey,
}: {
  entries: GuidebookEntry[];
  currentKey: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [selected, setSelected] = useState(currentKey);
  const [activeTab, setActiveTab] = useState<TabId>("alur");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const titleId = useId();
  const panelId = useId();
  const entry = entries.find((item) => item.id === selected) ?? entries[0];

  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    return () => {
      if (node.open) node.close();
      trigger.current?.focus({ preventScroll: true });
    };
  }, [open]);

  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  function openDialog() {
    if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
    setClosing(false);
    setSelected(currentKey);
    setActiveTab("alur");
    setOpen(true);
  }

  function close() {
    if (closeTimer.current !== undefined) window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOpen(false);
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = undefined;
      setClosing(false);
      setOpen(false);
    }, 160);
  }

  function selectRelated(id: string) {
    setSelected(id);
    setActiveTab("alur");
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    setActiveTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  }

  if (!entry) return null;
  const related = relatedEntries(entry, entries);
  const roles = rolesByGroup[entry.group] ?? rolesByGroup["Project Settings"];
  const notes = [...(routeNotes[entry.id] ?? []), ...(notesByGroup[entry.group] ?? [])];

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="guidebookTrigger"
        aria-label={`Open ${entry.title} guide`}
        title={`${entry.title} guide`}
        aria-haspopup="dialog"
        onClick={openDialog}
      >
        <Info aria-hidden="true" />
      </button>
      {open && (
        <dialog
          ref={dialog}
          className={`guidebookDialog${closing ? " isClosing" : ""}`}
          aria-labelledby={titleId}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onClose={() => {
            setClosing(false);
            setOpen(false);
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <header className="guidebookHeader">
            <div className="guidebookHeading">
              <p className="guidebookEyebrow">Guide · {entry.group}</p>
              <h2 id={titleId}>{entry.title}</h2>
              <p>{entry.purpose}</p>
            </div>
            <button
              type="button"
              className="guidebookClose"
              aria-label="Close guide"
              title="Close"
              onClick={close}
            >
              <X aria-hidden="true" />
            </button>
          </header>
          <nav className="guidebookTabs" role="tablist" aria-label={`${entry.title} guide sections`}>
            {tabs.map(({ id, label, icon: Icon }, index) => (
              <button
                key={id}
                ref={(node) => { tabRefs.current[index] = node; }}
                type="button"
                id={`${panelId}-${id}-tab`}
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`${panelId}-content`}
                tabIndex={activeTab === id ? 0 : -1}
                onClick={() => setActiveTab(id)}
                onKeyDown={(event) => moveTab(event, index)}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>
          <section
            className="guidebookPanel"
            role="tabpanel"
            id={`${panelId}-content`}
            aria-labelledby={`${panelId}-${activeTab}-tab`}
            tabIndex={0}
            key={`${entry.id}-${activeTab}`}
          >
            {activeTab === "alur" && (
              <>
                <h3>Workflow</h3>
                <p className="guidebookIntro">Start with the project context, follow the steps below, and review the result before moving to a related menu.</p>
                <ol className="guidebookFlow">
                  {entry.steps.map((step, index) => (
                    <li key={`${index}-${step}`}>
                      <span className="guidebookNumber">{index + 1}</span>
                      <div>
                        <strong>{index === 0 ? "Start" : index === entry.steps.length - 1 ? "Review and continue" : `Step ${index + 1}`}</strong>
                        <p>{step}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {activeTab === "peran" && (
              <>
                <h3>Who does what</h3>
                <div className="guidebookRoleGrid">
                  {roles.map(({ role, detail }) => (
                    <article className="guidebookRole" key={role}>
                      <h4>{role}</h4>
                      <p>{detail}</p>
                    </article>
                  ))}
                </div>
                <p className="guidebookAccessNote">Available actions follow project permissions. Open Project Settings → My Access to review your account permissions.</p>
              </>
            )}
            {activeTab === "cara" && (
              <>
                <h3>How to use {entry.title}</h3>
                <p className="guidebookIntro">Follow these steps in the active project. Button and field names match the page workflow.</p>
                <ol className="guidebookSteps">
                  {entry.steps.map((step, index) => (
                    <li key={`${index}-${step}`}>
                      <span className="guidebookNumber">{index + 1}</span>
                      <p>{step}</p>
                    </li>
                  ))}
                </ol>
                {entry.example && (
                  <section className="guidebookExample" aria-label="Example entry">
                    <div className="guidebookExampleHeading">
                      <h4>Example</h4>
                      <small>Fictional data</small>
                    </div>
                    <p>{entry.example}</p>
                  </section>
                )}
              </>
            )}
            {activeTab === "hubungan" && (
              <>
                <h3>Related menus</h3>
                <p className="guidebookIntro">This menu shares data or workflow with the following areas.</p>
                <div className="guidebookRelations">
                  {related.map((item) => (
                    <button type="button" key={item.id} onClick={() => selectRelated(item.id)}>
                      <span>{item.group}</span>
                      <strong>{item.title}</strong>
                      <small>{item.purpose}</small>
                    </button>
                  ))}
                </div>
                {entry.next && <p className="guidebookNext"><strong>Next:</strong> {entry.next}</p>}
              </>
            )}
            {activeTab === "catatan" && (
              <>
                <h3>Important notes</h3>
                <ul className="guidebookNotes">
                  {notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
                {entry.next && <aside className="guidebookNext"><strong>Next:</strong> {entry.next}</aside>}
              </>
            )}
          </section>
        </dialog>
      )}
    </>
  );
}
