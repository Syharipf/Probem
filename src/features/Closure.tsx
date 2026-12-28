import { isPerformance } from "./caseTypes";
import { type Props, actions } from "./actions";
import { Trace, Defects, latestByCase, CaseSelect } from "./Records";
import { Table } from "./Table";
import { time } from "../workspace";
export function Closure(props: Props) {
  const { w, lead } = props;
  const s = w.state;
  const latest = latestByCase(props);
  const options = s.cases.filter(
    (c) => isPerformance(c) && latest.get(c.id)?.status === "fail",
  );
  const { form } = actions(props);
  return (
    <>
      <section>
        <h2>{s.decision}</h2>
        <p>
          {s.signoff ||
            "Awaiting QA lead review. Mandatory gates must pass. Only failed latency gates can receive a waiver."}
        </p>
        {form(
          "sign",
          "Sign decision",
          <label>
            Review notes
            <input name="reason" required />
          </label>,
          !lead || !s.ready,
        )}
      </section>
      <Trace {...props} />
      <Defects {...props} />
      <section>
        <h2>Latency waiver</h2>
        {form(
          "waive",
          "Approve waiver",
          <>
            <CaseSelect options={options} empty="No failed latency gates." />
            <label>
              Risk and owner
              <input name="reason" required />
            </label>
            <label>
              Expires (local time)
              <input type="datetime-local" name="expires" required />
            </label>
          </>,
          !lead || !s.ready || !options.length,
        )}
      </section>
      <Table
        title="Waiver history"
        columns={["Attempt", "Risk and owner", "Expires"]}
        rows={s.waivers.map((a) => [
          "A" + a.attempt,
          a.reason,
          time(a.expires),
        ])}
      />
    </>
  );
}
