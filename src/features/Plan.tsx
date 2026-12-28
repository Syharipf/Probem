import { NextStep } from "./NextStep";
import { type Props, actions } from "./actions";
import { useState } from "react";
export function Plan(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const { draft, edit } = props;
  const [na, setNa] = useState<string[]>(() =>
    w.quality.filter((q) => s.quality[q]),
  );
  const exceedsLimit = new TextEncoder().encode(draft).length > 65536;
  const frozen = s.approved || lead;
  const { form, button } = actions(props);
  return (
    <>
      <section>
        <h2>Release plan</h2>
        {form(
          "plan",
          "Save plan",
          <>
            <label>
              Build and environment
              <input
                name="build"
                defaultValue={s.build}
                required
                placeholder="Build 42 / Staging"
              />
            </label>
            <label className="wide">
              Scope, schedule, risks and mitigations
              <textarea name="plan" defaultValue={s.plan} required />
            </label>
            <h2 className="wide">Quality applicability</h2>
            {w.quality.map((q) => (
              <div key={q}>
                <label>
                  {q}
                  <select
                    value={na.includes(q) ? "na" : "applicable"}
                    onChange={(e) =>
                      setNa(
                        e.target.value === "na"
                          ? [...na, q]
                          : na.filter((x) => x !== q),
                      )
                    }
                  >
                    <option value="applicable">Applicable</option>
                    <option value="na">N/A</option>
                  </select>
                </label>
                {na.includes(q) && (
                  <label>
                    Reason for excluding {q}
                    <input
                      required
                      maxLength={512}
                      name={q}
                      defaultValue={s.quality[q]}
                    />
                  </label>
                )}
              </div>
            ))}
          </>,
          frozen,
        )}
        <footer>
          {s.approved
            ? button("Start revision", "revise", {}, lead)
            : <NextStep onClick={()=>props.go("Test cases")}>Continue to test cases</NextStep>}
        </footer>
        {s.approved && (
          <p>
            A revision freezes this run, carries forward the design and defects,
            and starts an empty run history.
          </p>
        )}
      </section>
      <section>
        <h2>Project draft</h2>
        <textarea
          aria-label="Project draft"
          value={draft}
          onChange={(e) => edit(e.target.value)}
        />
        <footer>
          {button(
            "Save draft",
            "draft",
            { body: draft },
            exceedsLimit || draft === w.draft,
          )}
          {exceedsLimit
            ? "Draft exceeds 64 KiB."
            : draft !== w.draft
              ? "Unsaved changes"
              : ""}
        </footer>
      </section>
    </>
  );
}
