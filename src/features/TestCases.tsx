import { useState } from "react";
import { type Props, actions } from "./actions";
import { Trace } from "./Records";
export function TestCases(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const [method, setMethod] = useState("Manual testing");
  const keys = new Set(s.cases.map((c) => c.key));
  let serial = s.cases.length + 1;
  while (keys.has("manual-C" + serial)) serial++;
  const manualKey = "manual-C" + serial;
  const frozen = s.approved || lead;
  const { form } = actions(props);
  return (
    <>
      <section>
        <h2>New test case</h2>
        {!s.requirements.length && <footer><button onClick={()=>props.go("Requirements")}>Add a requirement first</button></footer>}
        {form(
          "case",
          "Add case",
          <>
            <label>
              Requirement
              <select name="req" required>
                {s.requirements.map((r) => (
                  <option key={r.id} value={r.id}>
                    R{r.id} · {r.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Case name
              <input name="title" required />
            </label>
            <label>
              Expected result
              <input name="expected" required />
            </label>
            <label>
              Testing method
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option>Manual testing</option>
                <option>Playwright</option>
                <option>JMeter</option>
              </select>
            </label>
            {method === "Manual testing" ? (
              <label>
                Generated key
                <input readOnly name="key" value={manualKey} />
              </label>
            ) : (
              <label key={method}>
                {method === "JMeter" ? "Exact sample label" : "Mapping key"}
                <input
                  name="key"
                  required
                  maxLength={512}
                  pattern={
                    method === "Playwright"
                      ? "[^/]+/[^/]+/[^/]+(/[^/]+)*"
                      : undefined
                  }
                  aria-describedby="mapping-help"
                />
                <small id="mapping-help">
                  {method === "JMeter"
                    ? "Use the JTL label exactly."
                    : "JSON uses project/suite/test. JUnit uses suite/class/test. Encode / inside a name as %2F."}
                </small>
              </label>
            )}
            <label>
              Release gate
              <select name="gate" key={method}>
                {method === "JMeter" ? (
                  <option value="latency">Latency · p95 ≤ 300 ms</option>
                ) : (
                  <>
                    <option value="mandatory">Mandatory</option>
                    <option value="optional">Optional</option>
                  </>
                )}
              </select>
            </label>
          </>,
          frozen || !s.requirements.length,
        )}
      </section>
      <Trace {...props} />
{s.cases.length>0&&<footer><button onClick={()=>props.go("Readiness")}>Review readiness</button></footer>}
    </>
  );
}
