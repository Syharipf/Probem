import { McpSetup } from "./McpSetup";
import Repositories from "./Repositories";
import { Integrations } from "./execution/Integrations";
import { LocalCI } from "./execution/LocalCI";
import { useCallback } from "react";
import { assurancePages, stages } from "../navigation";
import type { StageProps } from "./stage";
import { Closure } from "./closure/Closure";
import { Execution } from "./execution/Execution";
import { Repository } from "./repository/Repository";
import { Assurance } from "./assurance/Assurance";
import { Access } from "./access/Access";
import { Lifecycle } from "./OverviewInsights";

const destinations = new Map(
  stages
    .filter((s) =>
      ["Development", "Environment", "Execution", "Closure"].includes(s.name),
    )
    .flatMap((s) =>
      s.menus.flatMap(([menu, , children]) =>
        (children ?? [menu]).map((page) => [page, s.name] as const),
      ),
    ),
);
export const isStagePage = (page?: string) =>
  page === "Workflow" ||
  page === "MCP" ||
  page === "My Access" ||
  page === "Repositories" ||
  page === "Tools & Integrations" ||
  page === "CI Workflows" ||
  assurancePages.some(entry => entry === page) ||
  destinations.has(page ?? "");

function screenFor(page: string) {
  if (assurancePages.some(entry => entry === page)) return Assurance;
  if (page === "Workflow") return WorkflowScreen;
  if (page === "Repositories" || page === "Project Scripts")
    return Repositories;
  if (page === "Tools & Integrations") return Integrations;
  if (page === "CI Workflows") return LocalCI;
  if (page === "MCP") return McpSetup;
  if (page === "My Access") return Access;
  const stage = destinations.get(page);
  if (stage === "Closure") return Closure;
  if (stage === "Execution" || page === "Readiness") return Execution;
  return Repository;
}

type Props = Omit<StageProps, "writing"> & {
  mark: (page: string, dirty: boolean) => void;
  visible: boolean;
  error: string;
  message: string;
  exportPath: string;
  dismissExport: () => void;
};
export function StageHost({
  mark,
  visible,
  error,
  message,
  exportPath,
  dismissExport,
  ...props
}: Props) {
  const { page, busy, act } = props;
  const writing = useCallback(
    (dirty: boolean) => mark(page, dirty),
    [mark, page],
  );
  const Screen = screenFor(page);
  return (
    <div hidden={!visible} className="register stagePage">
      {error ? (
        <div className="reqNotice" role="alert">
          {error}
          <button disabled={busy} onClick={() => void act("read")}>
            Refresh
          </button>
        </div>
      ) : (
        message && (
          <div className="reqNotice" role="status">
            {message}
          </div>
        )
      )}
      {exportPath && (
        <div role="status" className="reqNotice">
          <div>
            Last HTML export<code className="exportPath">{exportPath}</code>
          </div>
          <button onClick={dismissExport}>Dismiss</button>
        </div>
      )}
      <Screen {...props} visible={visible} writing={writing} />
    </div>
  );
}

function WorkflowScreen({ w, go }: StageProps) {
  return (
    <section className="execPage">
      <header className="reqHeader">
        <h1>Workflow</h1>
      </header>
      <p>Read-only overview of workflow lifecycle stages. Use navigation to explore existing stages.</p>
      <Lifecycle workspace={w} go={go} />
    </section>
  );
}
