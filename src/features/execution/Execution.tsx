import { FindingFiles } from "./FindingFiles";
import { numberedSteps } from "../repository/steps";
import { RunnerControls } from "./Integrations";
import { HttpClient } from "./HttpClient";
import { origin } from "./origin";
import { adapters, manualCategories } from "./adapters";
import { useState, useEffect } from "react";
import { canTest, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { caseName, Evidence } from "./Evidence";
import { Readiness, Defects } from "./Review";
import { validText } from "./validation";
import "./execution.css";
const contextFields: Record<string, string[]> = {
  "API Testing": ["Method & endpoint", "Response status"],
  "Security Testing": ["Control reference", "Authorized scope"],
  "Accessibility Testing": ["Success criterion", "Assistive technology"],
  "Compatibility Testing": ["Device & OS", "Browser & version"],
};

const hints: Record<string, string> = {
  "Manual Testing":
    "Actual behavior, reproduction steps and supporting evidence",
  "API Testing":
    "Method, endpoint, response status, schema checks and sanitized output",
  "Security Testing":
    "Approved control, expected protection, observed behavior and sanitized evidence",
  "Accessibility Testing":
    "Success criterion, assistive technology, steps and observed barriers",
  "Compatibility Testing":
    "Device, OS, browser version, viewport and observed differences",
};
function RecordResult({
  file,
  w: { state: s },
  page,
  act,
  busy,
  writing,
  go,
  role,
}: StageProps) {
  const cases = s.cases.filter((c) => c.gate !== "latency");
  const [id, select] = useState("");
  const [outcome, setOutcome] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [text, write] = useState("");
  const [context, edit] = useState<Record<string, string>>({});
  const category = manualCategories[page] ?? page;
  const fields = contextFields[category] ?? [];
  const evidence = [
    ...fields
      .filter((f) => context[f]?.trim())
      .map((f) => f + " · " + context[f].trim()),
    text.trim(),
  ].join("\n");
  const valid = !!text.trim() && validText(evidence);
  const dirty = !!(
    files.length ||
    text ||
    outcome ||
    id ||
    Object.values(context).some(Boolean)
  );
  useEffect(() => writing(dirty), [dirty, writing]);
  const current = cases.find((c) => String(c.id) === id);
  const detail = s.catalog?.caseDetails?.find((d) => d.id === id);
  const reset = () => {
    setFiles([]);
    edit({});
    write("");
    setOutcome("");
    select("");
  };
  const disabled = busy || !canTest(role);
  return cases.length ? (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!current || !outcome || !valid || disabled || !s.ready) return;
        if (
          await act("manual", {
            category,
            case: current.id,
            status: outcome,
            evidence,
            attachments: files,
          })
        )
          reset();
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
            display={(value) => {
              const c = cases.find((c) => String(c.id) === value);
              return c ? caseName(c) : value;
            }}
            disabled={disabled}
          />
        </div>
        <div>
          Outcome
          <Picker
            label="Outcome"
            value={outcome}
            onChange={setOutcome}
            options={["pass", "fail", "blocked", "skipped"]}
            disabled={disabled}
          />
        </div>
      </div>
      {current && (
        <div className="execContext">
          <small>
            REQ-{String(current.req).padStart(3, "0")} · {current.gate}
          </small>
          {detail?.value && <p>Preconditions · {detail.value}</p>}
          {detail?.notes && (
            <p>
              Test steps{"\n"}
              {numberedSteps(detail.notes)}
            </p>
          )}
          <p>Expected · {current.expected}</p>
        </div>
      )}
      {fields.length > 0 && (
        <div className="execPair">
          {fields.map((f) => (
            <label key={f}>
              {f}
              <input
                placeholder="Optional"
                disabled={disabled}
                value={context[f] ?? ""}
                onChange={(e) => edit({ ...context, [f]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      <label>
        Actual result
        <textarea
          required
          disabled={disabled}
          rows={4}
          value={text}
          onChange={(e) => write(e.target.value)}
          placeholder={hints[category]}
        />
      </label>
      <FindingFiles
        file={file}
        ids={files}
        edit={canTest(role) ? setFiles : undefined}
        disabled={disabled}
      />
      <footer>
        <small>
          {text && !valid
            ? "Enter a result up to 4096 UTF-8 bytes."
            : "Remove credentials and personal data before saving."}
        </small>
        {dirty && (
          <button type="button" disabled={busy} onClick={reset}>
            Discard
          </button>
        )}
        <button
          className="primary"
          disabled={!current || !outcome || !valid || !s.ready || disabled}
        >
          Record result
        </button>
      </footer>
    </form>
  ) : (
    <button onClick={() => go("Test Cases")}>
      Create a non-latency test case →
    </button>
  );
}

function Adapter({
  runner,
  visible,
  w: { state: s },
  page,
  act,
  busy,
  temporary,
  writing,
  go,
  role,
}: StageProps) {
  const adapter = adapters[page];
  const options = adapter.formats;
  const [format, choose] = useState(Object.keys(options)[0]);
  const [receipt, setReceipt] = useState("");
  const [running, setRunning] = useState(false);
  useEffect(() => writing(!!receipt || running), [receipt, running, writing]);
  const latency = !!adapter.latency;
  const cases = s.cases.filter(
    (c) =>
      (c.gate === "latency") === latency &&
      (!adapter.key || c.key === adapter.key),
  );
  const blocked =
    busy || !s.ready || temporary || !canTest(role) || !cases.length;
  return (
    <>
      {temporary && (
        <p>Open a local project in the desktop app to use this integration.</p>
      )}
      <p>{adapter.help}</p>
      {adapter.key && (
        <p>
          Mapping key <code>{adapter.key}</code> ·{" "}
          {latency ? "Latency" : "Mandatory or Optional"}
        </p>
      )}
      {cases.length ? (
        <details>
          <summary>{cases.length} eligible case mappings</summary>
          {cases.map((c) => (
            <p key={c.id}>
              {caseName(c)} · {c.key}
            </p>
          ))}
        </details>
      ) : (
        <button onClick={() => go("Test Cases")}>
          Create a {latency ? "latency" : "non-latency"} case →
        </button>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            !blocked &&
            validText(receipt) &&
            (await act("import", { format, receipt: receipt.trim() }))
          )
            setReceipt("");
        }}
      >
        <div className="execPair">
          <div>
            Report format
            <Picker
              label="Report format"
              value={format}
              options={Object.keys(options)}
              display={(v) => options[v]}
              onChange={choose}
              disabled={blocked}
            />
          </div>
          <label>
            Receipt key
            <input
              required
              disabled={busy || temporary || !canTest(role)}
              value={receipt}
              onChange={(e) => setReceipt(e.target.value)}
              placeholder="Unique key for this report"
            />
          </label>
        </div>
        <footer>
          <small>
            UTF-8 · 4 MiB maximum · Reuse keys only for identical reports
          </small>
          {receipt && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setReceipt("")}
            >
              Clear
            </button>
          )}
          <button className="primary" disabled={blocked || !validText(receipt)}>
            Choose report and import
          </button>
        </footer>
      </form>
      {adapter.profile &&
        (runner ? (
          <RunnerControls
            runner={runner}
            visible={visible}
            page={page}
            act={act}
            go={go}
            running={running}
            setRunning={setRunning}
            blocked={blocked}
          />
        ) : (
          <footer>
            <button disabled>Run {page}</button>
          </footer>
        ))}
    </>
  );
}

export function Execution(props: StageProps) {
  const {
    w: { state: s },
    page,
    go,
    temporary,
    role,
  } = props;
  const recording =
    page !== "Readiness" && page !== "Evidence" && page !== "Defects";
  return (
    <section className="execPage">
      <div className="reqHeader">
        <h1>{page}</h1>
        {page !== "Readiness" && (
          <button onClick={() => go("Readiness")}>
            {s.ready ? "Ready" : "Confirm readiness"} →
          </button>
        )}
      </div>
      <div className="contextLine">
        Revision {s.revision}
        {s.build ? " · " + s.build : ""}
        {temporary ? " · Session only" : ""}
      </div>
      {recording && (!s.ready || !canTest(role)) && (
        <p>
          {!canTest(role)
            ? "A Tester or QA Lead session is required to record results."
            : "Confirm the environment in Readiness before saving results."}
        </p>
      )}
      {page === "Readiness" ? (
        <Readiness {...props} />
      ) : page === "Defects" ? (
        <Defects {...props} />
      ) : page === "Evidence" ? (
        <Evidence stage={props} cases={s.cases} attempts={s.attempts} />
      ) : (
        <>
          {page === "HTTP Client" ? (
            !temporary && role === "personal" ? (
              <HttpClient {...props} />
            ) : (
              <p>
                Open a personal desktop project to send a local request.{" "}
                <button onClick={() => go("Manual API")}>
                  Record a manual result
                </button>
              </p>
            )
          ) : adapters[page] ? (
            <Adapter {...props} />
          ) : (
            <RecordResult {...props} />
          )}
          <h2>Result history</h2>
          <Evidence
            stage={props}
            cases={s.cases}
            attempts={s.attempts.filter((a) => origin(a) === page)}
          />
        </>
      )}
    </section>
  );
}
