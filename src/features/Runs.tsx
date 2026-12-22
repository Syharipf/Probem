import { type Props, actions } from "./actions";
import { Attempts, CaseSelect, caseMenu, Trace, TestingGuide } from "./Records";
export function Runs(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const options = s.cases.filter((c) => caseMenu(c) === "Manual testing");
  const { form } = actions(props);
  return (
    <>
      <section>
        <h2>Record manual attempt</h2>
        <p>Record the actual outcome and explain blocked or skipped results.</p>
        <TestingGuide {...props} empty={!options.length} />
        {form(
          "manual",
          "Record result",
          <>
            <CaseSelect options={options} empty="No manual cases yet." />
            <label>
              Outcome
              <select name="status">
                {["pass", "fail", "blocked", "skipped"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className="wide">
              Actual result and sanitized evidence
              <textarea name="evidence" required />
            </label>
          </>,
          lead || !s.ready || !options.length,
        )}
      </section>
      <Trace {...props} cases={options} />
      <Attempts
        {...props}
        attempts={s.attempts.filter((t) => t.source === "manual")}
      />
    </>
  );
}
