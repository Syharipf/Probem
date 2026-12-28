import { NextStep } from "../NextStep";
import { useEffect, useRef, useState } from "react";
import { canApprove, canTest, type StageProps } from "../stage";
import { checkEnvironmentRecord, latestEnvironmentCheck, type CheckKind } from "./EnvironmentTools";
import { localHttpDraft, versionMatches } from "./tools";

export function ReadinessTools(props: StageProps) {
  const { w: { state }, file, busy, role, go, act, temporary } = props;
  const [selected, select] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, report] = useState("");
  const [outcomes, save] = useState<Record<string, string>>({});
  const [reason, editReason] = useState("");
  const [expiry, editExpiry] = useState("");
  const cancellation = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => cancellation.current?.abort(), []);
  const configurations = state.catalog?.configuration ?? [];
  const target = configurations.find(row => row.id === selected) ?? configurations[0];
  const scoped = (kind: string) => (state.catalog?.[kind] ?? []).filter(row => !row.environment || row.environment === target?.id);
  const versionEndpoint = scoped("endpoints").find(row => row.id === target?.versionEndpoint);
  const diagnostics = [
    ...(versionEndpoint ? [{ row: versionEndpoint, kind: "version" as const }] : []),
    ...scoped("endpoints").filter(row => row.id !== versionEndpoint?.id)
      .map(row => ({ row, kind: "endpoint" as const })),
    ...scoped("variables").map(row => ({ row, kind: "variable" as const })),
    ...scoped("tools").map(row => ({ row, kind: "tool" as const })),
  ];
  const build = !state.build ? "No target in Planning"
    : !target?.value ? "Environment build missing"
    : state.build === target.value ? "Matches Planning target (" + state.build + ")"
    : "Environment " + target.value + " differs from Planning target " + state.build;
  const run = async () => {
    const controller = new AbortController();
    cancellation.current = controller;
    setRunning(true);
    save({});
    try {
      for (const { row, kind } of diagnostics) {
        if (controller.signal.aborted) break;
        if ((kind === "endpoint" || kind === "version") && !localHttpDraft(row.value, true)) continue;
        report("Checking " + row.title + "…");
        let message: string;
        try {
          const value = await checkEnvironmentRecord(props, kind, row.id);
          message = value.status;
          if (kind === "version" && value.status === "Available" && value.value) message += " · " + value.value;
          if (kind === "tool" && value.value) {
            message += " · " + value.value;
            if (row.value && versionMatches(value.value, row.value) === false) message += " · Outside constraint";
          }
        } catch (error) {
          message = String(error);
        }
        if (!controller.signal.aborted) save(current => ({ ...current, [row.id]: message }));
      }
      report(controller.signal.aborted ? "Checks stopped." : "Checklist complete.");
    } finally {
      cancellation.current = undefined;
      setRunning(false);
    }
  };
  const resultFor = (kind: CheckKind, id: string) => {
    const recorded = latestEnvironmentCheck(state, kind, id);
    if (outcomes[id]) return outcomes[id];
    if (recorded?.stale) return "Configuration changed";
    return recorded?.status ?? "Awaiting check";
  };
  const expiryTime = Date.parse(expiry);
  const validExpiry = !!expiry && expiryTime > Date.now() && expiryTime <= Date.now() + 86400000;
  const exception = state.readinessOverride;
  const active = exception && Date.parse(exception.expires) > Date.now()
    && exception.build === state.build && exception.revision === state.revision;
  return <section className="stageCard environmentTools" aria-label="Automatic readiness checks">
    <h2>Automatic checklist</h2>
    <div className="environmentControls">
      {!!configurations.length && <label>Environment<select value={target?.id ?? ""} disabled={running} onChange={event => {
        select(event.target.value);
        save({});
        report("");
      }}>
        {configurations.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
      </select></label>}
      <NextStep onClick={() => go("Configuration")}>Review environment</NextStep>
      {file && canTest(role) && (running
        ? <button type="button" onClick={() => cancellation.current?.abort()}>Stop after current check</button>
        : <button type="button" onClick={() => void run()}
          disabled={busy || diagnostics.length === 0}>Run local checks</button>)}
    </div>
    <ul>
      <li>Build · {build}</li>
      {diagnostics.map(({ row, kind }) => <li key={row.id}>{row.title} · {
        (kind === "endpoint" || kind === "version") && !localHttpDraft(row.value, true)
          ? "Local checks require loopback HTTP(S)" : resultFor(kind, row.id)
      }</li>)}
    </ul>
    <p role="status">{progress}</p>
    {active && <p role="status">
      Exception granted by {exception.actor} until <time dateTime={exception.expires}>{new Date(exception.expires).toLocaleString()}</time> · {exception.reason}
    </p>}
    {!state.ready && !temporary && canApprove(role) && (role === "personal" || state.approved) &&
      <details>
        <summary>{active ? "Replace readiness exception" : "Grant a temporary readiness exception"}</summary>
        <form onSubmit={async event => {
          event.preventDefault();
          if (!reason.trim() || !validExpiry || busy || running) return;
          if (await act("readiness_override", { reason: reason.trim(), expires: new Date(expiryTime).toISOString() })) {
            editReason("");
            editExpiry("");
          }
        }}>
          <div className="environmentControls">
            <label>Reason<textarea required maxLength={1000} value={reason} onChange={event => editReason(event.target.value)} /></label>
            <label>Expires within 24 hours<input type="datetime-local" required value={expiry} onChange={event => editExpiry(event.target.value)} /></label>
            <button type="submit" disabled={busy || running || !reason.trim() || !validExpiry}>Grant exception</button>
          </div>
        </form>
      </details>}
    {!!state.readinessHistory?.length && <details>
      <summary>Readiness history</summary>
      <ul>{state.readinessHistory.slice().reverse().map((item, index) => <li key={item.at + index}>
        <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time> · {item.actor} · {item.action}
        {item.build && " · " + item.build}{item.reason && " · " + item.reason}
      </li>)}</ul>
    </details>}
  </section>;
}
