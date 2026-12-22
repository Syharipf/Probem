import { type Props, actions } from "./actions";
import { Trace, Attempts, TestingGuide, caseMenu } from "./Records";

const adapters = {
  Playwright: {
    profile: "playwright",
    formats: { pw: "Playwright JSON", junit: "Playwright JUnit XML" },
    hint: "Map every test to a case. JSON preserves retries.",
  },
  JMeter: {
    profile: "jmeter",
    formats: { csv: "JMeter CSV JTL", jtl: "JMeter XML JTL" },
    hint: "Each label needs five samples and a completion marker to pass. End CSV with # end or place <!-- end --> after the last sample inside testResults.",
  },
};
export function Integrations(props: Props) {
  const { w, lead, page } = props;
  const { form } = actions(props);
  const { formats, profile, hint } =
    adapters[page === "JMeter" ? "JMeter" : "Playwright"];
  const cases = w.state.cases.filter((c) => caseMenu(c) === page);
  const attempts = w.state.attempts.filter((t) =>
    Object.hasOwn(formats, t.source),
  );
  const blocked = lead || !w.state.ready || !cases.length;
  return (
    <>
      <section>
        <h2>Import {page} results</h2>
        <p>{hint}</p>
        <p>
          UTF-8 · 4 MiB maximum. Reuse a receipt key only for the same report.
        </p>
        <TestingGuide {...props} empty={!cases.length} />
        {form(
          "import",
          "Choose report and import",
          <>
            <label>
              Report format
              <select name="format">
                {Object.entries(formats).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Receipt key
              <input name="receipt" required />
            </label>
          </>,
          blocked,
        )}
      </section>
      <section>
        <h2>{page} runner</h2>
        <p>
          Requires Linux, Podman and an administrator-approved offline image for
          this project.
        </p>
        {form(
          "run",
          "Run " + page,
          <input type="hidden" name="profile" value={profile} />,
          blocked,
        )}
      </section>
      <Trace {...props} cases={cases} />
      <Attempts {...props} attempts={attempts} />
    </>
  );
}
