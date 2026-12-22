import { type Props, actions } from "./actions";
import { Trace } from "./Records";
export function Readiness(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const { form, button } = actions(props);
  return (
    <>
      <section>
        <h2>Baseline · {s.approved ? "Approved" : "Draft"}</h2>
        <p>
          {s.plan ||
            "Save a plan and map each requirement to at least one case. Include a mandatory gate."}
        </p>
        <p>
          {w.quality
            .filter((q) => s.quality[q])
            .map((q) => q + " N/A · " + s.quality[q])
            .join(" / ")}
        </p>
        <footer>
          {button(
            "Approve baseline and N/A reasons",
            "approve",
            {},
            !lead || s.approved,
          )}
          {!s.approved && !lead && "QA lead approval required"}
        </footer>
      </section>
      <Trace {...props} />
      <section>
        <h2>Execution · {s.ready ? "Ready" : "Pending"}</h2>
        {s.ready
          ? form(
              "invalidate",
              "Invalidate readiness",
              <label>
                Reason
                <input required name="reason" />
              </label>,
            )
          : form(
              "ready",
              "Confirm readiness",
              Object.entries({
                build: "Build verified",
                access: "Access verified",
                data: "Test data prepared",
                target: "Target approved",
                plugins: "Adapters verified",
              }).map(([k, v]) => (
                <label key={k}>
                  <input required type="checkbox" name={k} /> {v}
                </label>
              )),
              !lead || !s.approved,
            )}
      </section>
    </>
  );
}
