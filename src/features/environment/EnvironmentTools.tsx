import { useState } from "react";
import type { Workspace } from "../../workspace";
import { browserDownload } from "../StageDownloads";
import { adapters } from "../execution/adapters";
import { schemas, splitRefs, type Row } from "../repository/catalog";
import { canTest, type StageProps } from "../stage";
import { suggestEndpointDraft } from "./endpointDraft";
import { EnvironmentCompatibility } from "./Compatibility";
import { dotenvTemplate, httpClientTarget, localHttpDraft, missingVariables, versionMatches } from "./tools";
import "./environment.css";

export type EnvironmentCheck = NonNullable<Workspace["state"]["environmentChecks"]>[number];
type ProbeResult = Pick<EnvironmentCheck, "id" | "kind" | "status" | "value">;
export type CheckKind = "endpoint" | "version" | "variable" | "tool" | "dependency";

export function latestEnvironmentCheck(state: Workspace["state"], kind: CheckKind, id: string) {
  return state.environmentChecks?.slice().reverse().find(check => check.kind === kind && check.id === id);
}

export async function checkEnvironmentRecord(
  { act, file }: Pick<StageProps, "act" | "file">, kind: CheckKind, id: string,
) {
  const persisted = kind === "endpoint" || kind === "version";
  const result = await file?.<ProbeResult>(persisted ? "environment_probe" : "environment_inspect", { kind, id });
  if (!result) throw new Error("Desktop checks are unavailable.");
  if (persisted && !await act("read")) throw new Error("Refresh the workspace before checking again.");
  return result;
}

function Configurations(props: StageProps) {
  const { w: { state }, act, file, busy, role, guarded } = props;
  const rows = state.catalog?.configuration ?? [];
  const variables = state.catalog?.variables ?? [];
  const [selected, select] = useState("");
  const [against, compare] = useState("");
  const [checking, setChecking] = useState(false);
  const [message, report] = useState("");
  const row = rows.find(item => item.id === selected) ?? rows[0];
  const other = rows.find(item => item.id === against && item.id !== row?.id);
  const endpoints = (state.catalog?.endpoints ?? []).filter(item => item.environment === row?.id && localHttpDraft(item.value, true));
  const disabled = busy || guarded || checking || !canTest(role);
  if (!row) return null;
  const options = (label: string, value: string, change: (value: string) => void, options: Row[], empty?: string) =>
    <label>{label}<select value={value} onChange={event => change(event.target.value)} disabled={checking}>
      {empty && <option value="">{empty}</option>}
      {options.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
    </select></label>;
  const update = (patch: Row) => act("catalog", {
    section: "configuration", rows: rows.map(item => item.id === row.id ? { ...item, ...patch } : item),
  });
  const duplicate = async () => {
    const { versionEndpoint: _endpoint, ...copy } = row;
    copy.id = crypto.randomUUID();
    copy.title = Array.from(row.title).slice(0, 1020).join("") + " copy";
    if (await act("catalog", { section: "configuration", rows: [...rows, copy] })) {
      select(copy.id);
      report("Configuration copied. Link its variables and endpoints before running checks.");
    }
  };
  const build = async () => {
    setChecking(true);
    report("");
    try {
      const result = await checkEnvironmentRecord(props, "version", row.versionEndpoint);
      if (result.status !== "Available" || !result.value) {
        report("Version endpoint · " + result.status);
      } else {
        report("Recorded build " + result.value + ".");
      }
    } catch (error) {
      report(String(error));
    } finally {
      setChecking(false);
    }
  };
  const drift = other && missingVariables(variables, row.id, other.id);
  return <section className="stageCard environmentTools">
    <h2>Configuration comparison</h2>
    <div className="environmentControls">
      {options("Environment", row.id, value => { select(value); report(""); }, rows)}
      {options("Compare with", other?.id ?? "", compare, rows.filter(item => item.id !== row.id), "Select environment")}
    </div>
    {state.build && row.value && row.value !== state.build &&
      <p role="status">Environment build {row.value} differs from Planning target {state.build}.</p>}
    {other && drift && <div className="environmentTable scrollRegion" role="region" aria-label="Environment comparison" tabIndex={0}><table>
      <caption>Environment comparison</caption>
      <thead><tr><th scope="col">Field</th><th scope="col">{row.title}</th><th scope="col">{other.title}</th></tr></thead>
      <tbody>
        {([["Build", "value"], ["Tier", "status"], ["Deployment", "reference"], ["Configuration", "notes"]] as const)
          .map(([label, key]) => <tr key={key}><th scope="row">{label}</th><td>{row[key] || "—"}</td><td>{other[key] || "—"}</td></tr>)}
        <tr><th scope="row">Variable names unique to each environment</th><td>{drift.onlyLeft.join(", ") || "—"}</td><td>{drift.onlyRight.join(", ") || "—"}</td></tr>
      </tbody>
    </table></div>}
    {canTest(role) && <div className="environmentControls">
      {file && <label>Version endpoint
        <select value={row.versionEndpoint ?? ""} disabled={disabled} onChange={event => void update({ versionEndpoint: event.target.value })}>
          <option value="">No endpoint selected</option>
          {endpoints.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>}
      {file && <button type="button" onClick={build}
        disabled={disabled || !endpoints.some(item => item.id === row.versionEndpoint)}>Read build version</button>}
      <button type="button" disabled={disabled || rows.length >= 200} onClick={() => void duplicate()}>Copy configuration</button>
    </div>}
    {file && <p>Version checks read a local JSON endpoint with a build or version field.</p>}
    <span role="status">{checking ? "Checking version…" : message}</span>
  </section>;
}

const checkPages: Record<string, CheckKind> = {
  Variables: "variable",
  Endpoints: "endpoint",
  Dependencies: "dependency",
  "Project Tools": "tool",
};

function RecordChecks(props: StageProps & { kind: CheckKind }) {
  const { kind, w: { state }, busy, role, file, page, projectKey, go, runner, guarded } = props;
  const rows = state.catalog?.[schemas[page].section] ?? [];
  const configurations = state.catalog?.configuration ?? [];
  const [environment, select] = useState("");
  const [selected, choose] = useState("");
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<Record<string, ProbeResult>>({});
  const [connection, setConnection] = useState("");
  const visible = rows.filter(row => !environment || row.environment === environment);
  const row = visible.find(row => row.id === selected) ?? visible[0];
  const tier = configurations.find(item => item.id === row?.environment)?.status;
  const recorded = row && kind === "endpoint" ? latestEnvironmentCheck(state, kind, row.id) : undefined;
  const result = row && (recorded ?? results[row.id]);
  const matches = row && result?.value && row.value && (kind === "dependency" || kind === "tool")
    ? versionMatches(result.value, row.value) : undefined;
  const profile = row && Object.entries(adapters).find(([name]) => name.toLowerCase() === row.title.trim().toLowerCase())?.[1].profile;
  const test = (task: () => Promise<void>) => {
    setChecking(true);
    setConnection("");
    void task().catch(error => setConnection(String(error))).finally(() => setChecking(false));
  };
  const disabled = busy || guarded || checking || !canTest(role);
  const available = !!file && (kind !== "endpoint" || localHttpDraft(row?.value, true));
  const affected = kind === "dependency" && row ? state.cases.filter(item => splitRefs(row.cases).includes(String(item.id))) : [];
  const history = kind === "endpoint" && row ? (state.environmentChecks ?? [])
    .filter(check => check.kind === kind && check.id === row.id).slice(-20).reverse() : [];
  const template = dotenvTemplate(visible);
  if (!rows.length) return null;
  return <section className="stageCard environmentTools">
    <h2>{kind === "variable" ? "Variable checks" : kind === "endpoint" ? "Endpoint checks" : kind === "tool" ? "Version and integration checks" : "Dependency verification"}</h2>
    <div className="environmentControls">
      {!!configurations.length && <label>Environment<select value={environment} onChange={event => {
        select(event.target.value);
        setConnection("");
      }} disabled={checking}>
        <option value="">All environments</option>
        {configurations.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>}
      <label>{schemas[page].title}<select value={row?.id ?? ""} onChange={event => {
        choose(event.target.value);
        setConnection("");
      }} disabled={!visible.length || checking}>
        {!visible.length && <option value="">No matching records</option>}
        {visible.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
    </div>
    {row && <div className="environmentControls">
      <button type="button" disabled={disabled || !available} onClick={() => test(async () => {
        const value = await checkEnvironmentRecord(props, kind, row.id);
        setResults(saved => ({ ...saved, [row.id]: value }));
      })}>{kind === "variable" ? "Check presence" : kind === "endpoint" ? "Check health" : "Detect local version"}</button>
      {kind === "variable" && <button type="button" disabled={!template || checking || busy}
        onClick={() => {
          if (file) {
            test(async () => {
              const path = await file<string>("download_stage", { filename: ".env.example", contents: template });
              if (path) setConnection("Environment template saved.");
            });
          } else browserDownload(".env.example", template, "text/plain;charset=utf-8");
        }}>Download .env template</button>}
      {kind === "endpoint" && file && projectKey && role === "personal" && httpClientTarget(row.value, tier) &&
        <button type="button" disabled={busy || guarded} onClick={() => {
          if (suggestEndpointDraft(projectKey, {
            url: row.value,
            environmentId: row.environment || undefined,
            endpointId: row.environment ? row.id : undefined,
          })) go("HTTP Client");
        }}>Open in HTTP Client</button>}
      {kind === "tool" && file && profile && runner &&
        <button type="button" disabled={disabled} onClick={() => test(async () => {
          const status = await runner("status", profile);
          setConnection(status ? status.message : "Runner status unavailable.");
        })}>Check runner connection</button>}
    </div>}
    <p>{kind === "variable" ? "Checks report whether the variable is present in the Probem process. The template exports names only." :
      kind === "endpoint" ? "Health checks send a HEAD request to the selected loopback address when clicked." :
      "Version detection uses supported system tools. Enter an exact or single-bound version constraint to compare."}</p>
    <p role="status">{checking ? "Checking…" : connection || (result
      ? result.status + (result.value ? " · " + result.value : "") + (recorded?.stale ? " · Configuration changed" : "") +
        (matches === true ? " · Matches constraint" : matches === false ? " · Outside constraint" : "")
      : "Awaiting check")}</p>
    {!!affected.length && <div>
      <h3>{row?.status === "Blocked" ? "Test cases affected by this blocker" : "Linked test cases"}</h3>
      <ul>{affected.map(item => <li key={item.id}>TC-{String(item.id).padStart(3, "0")} · {item.title}</li>)}</ul>
    </div>}
    {!!history.length && <details>
      <summary>Recent health checks</summary>
      <ul>{history.map((check, index) => <li key={check.at + index}>
        <time dateTime={check.at}>{new Date(check.at).toLocaleString()}</time> · {check.status}{check.value && " · HTTP " + check.value}
        {check.stale && " · Configuration changed"}
      </li>)}</ul>
    </details>}
  </section>;
}

export function EnvironmentTools(props: StageProps) {
  if (props.page === "Configuration") return <Configurations {...props} />;
  if (props.page === "Devices & Browsers") return <EnvironmentCompatibility w={props.w} />;
  const kind = checkPages[props.page];
  return kind ? <RecordChecks key={kind} {...props} kind={kind} /> : null;
}
