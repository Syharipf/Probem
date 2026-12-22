import { type Props, actions } from "./actions";
import { useState } from "react";
import { Table } from "./Table";
import { time } from "../workspace";
export function Reports(props: Props) {
  const { w } = props;
  const [kind, setKind] = useState("closure");
  const [redact, setRedact] = useState(true);
  const { button } = actions(props);
  return (
    <>
      <section>
        <h2>Frozen reports</h2>
        <p>
          Freeze the current state before exporting. The HTML file includes the
          snapshot ID and digest.
        </p>
        <footer>
          {button("Freeze snapshot", "snapshot")}
          <label>
            Document
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries({
                plan: "Plan",
                rtm: "Traceability matrix",
                cases: "Case catalog",
                runs: "Run log",
                defects: "Defects",
                closure: "Closure",
              }).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={redact}
              onChange={(e) => setRedact(e.target.checked)}
            />{" "}
            Redact free text
          </label>
        </footer>
      </section>
      <Table
        title="Snapshots"
        columns={["Snapshot", "Created", "SHA-256", "Output"]}
        rows={w.snapshots
          .filter((x) => x.op === "snapshot")
          .map((x) => [
            "SS" + x.id,
            time(x.at),
            x.detail,
            button("Export HTML", "export", {
              id: x.id,
              kind,
              redacted: redact,
            }),
          ])}
      />
    </>
  );
}
