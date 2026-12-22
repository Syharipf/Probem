import { useEffect, useState } from "react";
import type { StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { caseName } from "./Evidence";

const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

export function HttpClient({
  w: { state },
  busy,
  act,
  writing,
  go,
}: StageProps) {
  const cases = state.cases.filter((c) => c.gate !== "latency");
  const [id, select] = useState("");
  const [method, choose] = useState("GET");
  const [url, address] = useState("");
  const [expected, expectStatus] = useState("200");
  const [body, edit] = useState("");
  const [sending, send] = useState(false);
  const current = cases.find((c) => String(c.id) === id);
  const acceptsBody = ["POST", "PUT", "PATCH"].includes(method);
  const dirty = !!(id || url || body || method !== "GET" || expected !== "200");
  useEffect(() => writing(dirty), [dirty, writing]);
  function clear() {
    select("");
    choose("GET");
    address("");
    expectStatus("200");
    edit("");
  }
  if (!cases.length)
    return (
      <button onClick={() => go("Test Cases")}>
        Create a non-latency test case →
      </button>
    );
  const disabled = busy || sending;
  return (
    <form
      autoComplete="off"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || !current || !state.ready) return;
        send(true);
        try {
          if (
            await act("http_test", {
              case: current.id,
              method,
              url: url.trim(),
              expected: Number(expected),
              body: acceptsBody ? body : "",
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
      <div className="execPair">
        <label>
          Local URL
          <input
            type="url"
            required
            maxLength={2048}
            spellCheck={false}
            value={url}
            placeholder="http://localhost:3000/health"
            onChange={(e) => address(e.target.value)}
            disabled={disabled}
          />
        </label>
        <div>
          Method
          <Picker
            label="Method"
            value={method}
            options={methods}
            onChange={choose}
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
      <p>
        Local HTTP only · 10 s timeout · Redirects are not followed. Evidence
        includes method, origin, expected and received status, and time to
        headers. Paths, query strings and bodies are excluded.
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
            disabled || !current || !state.ready || !url.trim() || !expected
          }
        >
          {sending ? "Sending…" : "Send & record"}
        </button>
      </footer>
    </form>
  );
}
