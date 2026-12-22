import { type Props, actions } from "./actions";
import { Attempts, Defects, latestByCase } from "./Records";
export function Evidence(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const failures = [...latestByCase(props).values()].filter(
    (t) => t.status === "fail",
  );
  const { form } = actions(props);
  return (
    <>
      <section>
        <h2>Open defect</h2>
        {!failures.length && <p>No cases with a latest failure.</p>}
        {form(
          "defect",
          "Log defect",
          <>
            <label>
              Latest failure
              <select name="attempt" required>
                {failures.map((t) => (
                  <option key={t.id} value={t.id}>
                    A{t.id} · C{t.case}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Defect summary
              <input name="title" required />
            </label>
          </>,
          lead || !s.ready || !failures.length,
        )}
      </section>
      <Defects {...props} />
      <Attempts {...props} />
    </>
  );
}
