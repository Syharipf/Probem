import { useState } from "react";
import { matchesCaseVersion } from "../caseTypes";
import type { StageProps } from "../stage";
import type { Attempt } from "../../workspace";

export function EnvironmentCompatibility({ w: { state } }: Pick<StageProps, "w">) {
  const [filter, setFilter] = useState("");
  const devices = state.catalog?.devices ?? [];
  const builds = [...new Set(state.attempts.filter(attempt => attempt.deviceId).flatMap(attempt =>
    attempt.build ? [attempt.build] : []))].sort();
  const activeBuild = filter || state.build;
  const targets = new Set(devices.map(device => device.id));
  const tests = new Map(state.cases.map(test => [test.id, test]));
  const results = new Map<number, Map<string, Map<string | undefined, Attempt>>>();
  for (const attempt of state.attempts) {
    const test = tests.get(attempt.case);
    const device = attempt.deviceId;
    if (!device || !targets.has(device) || !test
        || (attempt.build ?? "") !== activeBuild || !matchesCaseVersion(test, attempt)) continue;
    const byDevice = results.get(attempt.case) ?? new Map<string, Map<string | undefined, Attempt>>();
    const byDataset = byDevice.get(device) ?? new Map<string | undefined, Attempt>();
    const previous = byDataset.get(attempt.datasetId);
    if (!previous || previous.id < attempt.id) byDataset.set(attempt.datasetId, attempt);
    byDevice.set(device, byDataset);
    results.set(attempt.case, byDevice);
  }
  return <section className="stageCard environmentTools">
    <h2>Compatibility results</h2>
    <div className="environmentControls">
      <label>Build<select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">{state.build ? "Planning target · " + state.build : "Unspecified build"}</option>
        {builds.filter(build => build !== state.build).map(build => <option key={build}>{build}</option>)}
      </select></label>
    </div>
    {!devices.length ? <p>Add a device or browser to track compatibility.</p> :
      !state.cases.length ? <p>Add a test case and record a result with a device selected.</p> :
      <div className="environmentTable scrollRegion" role="region" aria-label="Compatibility results" tabIndex={0}><table>
        <caption>Latest results for the selected build and current test case versions</caption>
        <thead><tr><th scope="col">Test case</th>
          {devices.map(device => <th key={device.id} scope="col">{device.title}</th>)}
        </tr></thead>
        <tbody>{state.cases.map(test => <tr key={test.id}>
          <th scope="row">TC-{String(test.id).padStart(3, "0")} · {test.title}</th>
          {devices.map(device => {
            const byDataset = results.get(test.id)?.get(device.id);
            const datasets = test.datasetIds?.length ? test.datasetIds : [undefined];
            const statuses = datasets.map(id => byDataset?.get(id)?.status);
            const result = statuses.includes("fail") ? "Failed"
              : statuses.includes("blocked") ? "Blocked"
              : statuses.every(status => status === "pass") ? "Passed"
              : statuses.every(status => status === "skipped") ? "Skipped"
              : statuses.some(Boolean) ? "Partial" : "Not run";
            return <td key={device.id}>{result}</td>;
          })}
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
