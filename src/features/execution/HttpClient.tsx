import { NextStep } from "../NextStep";
import { isPerformance, isCaseReady } from "../caseTypes";
import { useEffect, useState } from "react";
import { executionReady, type StageProps } from "../stage";
import { TargetPicker, type EnvironmentTarget } from "../environment/TargetPicker";
import { takeEndpointDraft } from "../environment/endpointDraft";
import { Picker } from "../requirements/Picker";
import { caseName } from "./Evidence";

const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

export function HttpClient({
  w: { state },
  projectKey,
  visible,
  busy,
  act,
  writing,
  go,
}: StageProps) {
  const cases = state.cases.filter((c) => !isPerformance(c) && isCaseReady(c) && !c.datasetIds?.length);
  const [id, select] = useState("");
  const [method, choose] = useState("GET");
  const [url, address] = useState("");
  const [endpointId, setEndpointId] = useState("");
  const [target, setTarget] = useState<EnvironmentTarget>({});
  const [tokenVariable, setTokenVariable] = useState("");
  const [bodyContains, setBodyContains] = useState("");
  const [headerName, setHeaderName] = useState("");
  const [headerContains, setHeaderContains] = useState("");
  const [maxMs, setMaxMs] = useState("");
  const [productionConfirmed, confirmProduction] = useState(false);
  const [expected, expectStatus] = useState("200");
  const [body, edit] = useState("");
  const [sending, send] = useState(false);
  const current = cases.find((c) => String(c.id) === id);
  const acceptsBody = ["POST", "PUT", "PATCH"].includes(method);
  const endpoints = (state.catalog?.endpoints ?? []).filter(row => row.environment && row.value &&
    state.catalog?.configuration?.some(env => env.id === row.environment));
  const endpoint = endpoints.find(row => row.id === endpointId);
  const saved = current ? state.httpRequests?.[current.id] : undefined;
  const production = method !== "GET" && method !== "HEAD" && state.catalog?.configuration?.some(env =>
    env.id === endpoint?.environment && env.status === "Production");
  const ready = executionReady(state);
  const dirty = !!(id || url || body || method !== "GET" || expected !== "200" || tokenVariable ||
    bodyContains || headerName || headerContains || maxMs || target.environmentId || target.deviceId);
  useEffect(() => writing(dirty), [dirty, writing]);
  useEffect(() => {
    if (visible === false) return;
    const draft = takeEndpointDraft(projectKey);
    if (!draft) return;
    address(draft.url);
    setEndpointId(draft.endpointId ?? "");
    setTarget({ environmentId: draft.environmentId });
    confirmProduction(false);
  }, [projectKey, visible]);
  function clear() {
    select("");
    choose("GET");
    address("");
    expectStatus("200");
    edit("");
    setEndpointId("");
    setTarget({});
    setTokenVariable("");
    setBodyContains("");
    setHeaderName("");
    setHeaderContains("");
    setMaxMs("");
    confirmProduction(false);
  }
  if (!cases.length)
    return (
      <NextStep onClick={() => go("Test Cases")}>Create a non-latency test case</NextStep>
    );
  const disabled = busy || sending;
  return (
    <form
      autoComplete="off"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || !current || !ready || (production && !productionConfirmed)) return;
        send(true);
        try {
          if (
            await act("http_test", {
              case: current.id,
              method,
              url: url.trim(),
              expected: Number(expected),
              body: acceptsBody ? body : "",
              ...target,
              ...(endpointId ? { endpointId } : {}),
              ...(tokenVariable.trim() ? { tokenVariable: tokenVariable.trim() } : {}),
              bodyContains,
              headerName,
              headerContains,
              ...(maxMs ? { maxMs: Number(maxMs) } : {}),
              productionConfirmed,
            })
          )
            clear();
        } finally {
          send(false);
        }
      }}
    >
      <div className="execPair">
        <div>
          Test case
          <Picker
            label="Test case"
            value={id}
            options={cases.map((c) => String(c.id))}
            onChange={select}
            searchable
            disabled={disabled}
            display={(value) => {
              const c = cases.find((c) => String(c.id) === value);
              return c ? caseName(c) : value;
            }}
          />
        </div>
        <label>
          Expected status
          <input
            type="number"
            min={200}
            max={599}
            required
            value={expected}
            disabled={disabled}
            onChange={(e) => expectStatus(e.target.value)}
          />
        </label>
      </div>
      {current && (
        <div className="execContext">Expected · {current.expected}</div>
      )}
      {!!endpoints.length && <div>Saved endpoint
        <Picker label="Saved endpoint" clear searchable value={endpointId} disabled={disabled} options={endpoints.map(row => row.id)}
          display={id => endpoints.find(row => row.id === id)?.title ?? id}
          onChange={id => {
            const row = endpoints.find(row => row.id === id);
            setEndpointId(id);
            setTokenVariable("");
            confirmProduction(false);
            if (row) {
              address(row.value);
              setTarget({ environmentId: row.environment });
            }
          }} />
      </div>}
      {current && <div className="execPair">
        {saved && <button type="button" disabled={disabled || !endpoints.some(row => row.id === saved.endpointId)} onClick={() => {
          const row = endpoints.find(row => row.id === saved.endpointId);
          if (!row) return;
          setEndpointId(row.id); address(row.value); setTarget({ environmentId: row.environment });
          choose(saved.method); expectStatus(String(saved.expected)); setMaxMs(saved.maxMs == null ? "" : String(saved.maxMs));
          edit(""); setBodyContains(""); setHeaderContains(""); setHeaderName(""); setTokenVariable(""); confirmProduction(false);
        }}>Load saved case request</button>}
        <button type="button" disabled={disabled || !endpoint || !expected} onClick={() => void act("http_request_save", {
          case: current.id, endpointId, method, expected: Number(expected), ...(maxMs ? { maxMs: Number(maxMs) } : {}),
        })}>Save endpoint and status to test case</button>
        {saved && <button type="button" disabled={disabled} onClick={() => void act("http_request_save", {
          case: current.id, delete: true,
        })}>Remove saved request</button>}
      </div>}
      {!endpoint && <TargetPicker state={state} value={target} change={setTarget} disabled={disabled} />}
      <div className="execPair">
        <label>
          Request URL
          <input
            type="url"
            required
            maxLength={2048}
            spellCheck={false}
            value={url}
            placeholder="http://localhost:3000/health"
            onChange={(e) => { address(e.target.value); confirmProduction(false); }}
            disabled={disabled}
          />
        </label>
        <div>
          Method
          <Picker
            label="Method"
            value={method}
            options={methods}
            onChange={method => { choose(method); confirmProduction(false); }}
            disabled={disabled}
          />
        </div>
      </div>
      {acceptsBody && (
        <label>
          JSON body (optional)
          <textarea
            rows={4}
            maxLength={65536}
            spellCheck={false}
            placeholder='{"example": true}'
            value={body}
            disabled={disabled}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      )}
      {endpoint && <label>Bearer token environment variable
        <input value={tokenVariable} maxLength={128} pattern="[A-Za-z_][A-Za-z_0-9]*"
          spellCheck={false} disabled={disabled} onChange={event => setTokenVariable(event.target.value)} placeholder="QA_API_TOKEN" />
      </label>}
      <details>
        <summary>Optional response checks</summary>
        <div className="execPair">
          <label>Body contains<input maxLength={1024} value={bodyContains} disabled={disabled} onChange={e => setBodyContains(e.target.value)} /></label>
          <label>Maximum time to headers (ms)<input type="number" min={1} max={10000} value={maxMs}
            disabled={disabled} onChange={e => setMaxMs(e.target.value)} /></label>
          <label>Response header<input maxLength={128} value={headerName} required={!!headerContains}
            disabled={disabled} onChange={e => setHeaderName(e.target.value)} /></label>
          <label>Header contains<input maxLength={1024} value={headerContains} required={!!headerName}
            disabled={disabled} onChange={e => setHeaderContains(e.target.value)} /></label>
        </div>
      </details>
      {production && <label className="check">
        <input type="checkbox" checked={productionConfirmed} disabled={disabled} onChange={e => confirmProduction(e.target.checked)} />
        I confirm this request can change Production data.
      </label>}
      <p>
        Loopback HTTP or a saved HTTPS endpoint · 10 s timeout · Evidence includes response checks, status and time to headers.
      </p>
      <footer>
        {dirty && (
          <button type="button" disabled={disabled} onClick={clear}>
            Discard
          </button>
        )}
        <button
          className="primary"
          disabled={
            disabled || !current || !ready || !url.trim() || !expected || (production && !productionConfirmed)
          }
        >
          {sending ? "Sending…" : "Send & record"}
        </button>
      </footer>
    </form>
  );
}
