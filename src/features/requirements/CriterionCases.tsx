import { useState } from "react";
import type { Case, Criterion, Payload, Requirement } from "../../workspace";
import { SideEditor } from "../SideEditor";
import { code } from "./model";
import { Picker } from "./Picker";

type Props = {
  criterion: Criterion;
  requirement: Requirement;
  cases: Case[];
  error: string;
  locked: boolean;
  busy: boolean;
  saveLinks: (ids: number[]) => Promise<boolean>;
  create: (payload: Payload) => Promise<boolean>;
  close: () => void;
};

export function CriterionCases({ criterion, requirement, cases, error, locked, busy, saveLinks, create, close }: Props) {
  const available = cases.filter((test) => test.req === requirement.id);
  const original = criterion.caseIds ?? [];
  const [selected, select] = useState(original);
  const [creating, setCreating] = useState(false);
  const [example, setExample] = useState(1);
  const examples = criterion.examples ?? [];
  const label = code(requirement.id) + " · AC-" + String(criterion.id).padStart(3, "0");
  const modified = selected.length !== original.length || original.some((id) => !selected.includes(id));
  const [gate, setGate] = useState("mandatory");
  const [testType,setTestType]=useState("functional");
  const suffix = examples.length ? "-example-" + example : "";
  const base = "req-" + requirement.id + "-ac-" + criterion.id + suffix;
  let key = base;
  for (let n = 2; cases.some((test) => test.key === key); n++) key = base + "-" + n;
  function fill(value: string) {
    if (!examples.length) return value;
    return value.replace(/<([^<>\n]+)>/g, (token, name) => {
      const column = examples[0].findIndex((header) => header.trim() === name);
      return examples[example]?.[column] ?? token;
    });
  }
  const [draft, setDraft] = useState<{
    title: string; key: string; preconditions: string; steps: string; expected: string;
  }>();
  function start() {
    setDraft({
      title: requirement.title + " · " + key,
      key,
      preconditions: fill(criterion.given),
      steps: fill(criterion.when),
      expected: fill(criterion.then || criterion.text),
    });
    setCreating(true);
  }
  const fields = { title: "Title", key: "Mapping key", preconditions: "Preconditions", steps: "Steps", expected: "Expected result" };
  const conflict = draft && cases.some((test) => test.key === draft.key.trim());
  const oversized = draft && Object.values(draft).some((value) => new TextEncoder().encode(value).length > 4096);
  return <SideEditor error={error} title={creating ? "Create test case" : "Test cases"} busy={busy} close={close}>
    <p>{label}</p>
    {creating && draft ? <form onSubmit={(event) => {
      event.preventDefault();
      if (busy || locked || conflict || oversized) return;
      const clean = Object.fromEntries(Object.entries(draft).map(([name, value]) => [name, value.trim()]));
      void create({ ...clean, gate, testType, review:"Draft", req: requirement.id, criterionId: criterion.id });
    }}>
      {(Object.keys(fields) as (keyof typeof fields)[]).map((name) =>
        <label key={name}>{fields[name]}
          <textarea required={name !== "preconditions"} disabled={busy} rows={name === "title" || name === "key" ? 1 : 2}
            value={draft[name]} onChange={(event) => setDraft({ ...draft, [name]: event.target.value })} />
        </label>)}
      <label>Release role<Picker label="Release role" options={["mandatory","optional"]} value={gate} onChange={setGate} disabled={busy} /></label>
      <label>Test type<Picker label="Test type" options={["functional","performance"]} value={testType} onChange={setTestType} disabled={busy} /></label>
      {conflict && <small role="alert">Mapping key already used.</small>}
      {oversized && <small role="alert">Maximum 4,096 bytes per field.</small>}
      <button className="primary" disabled={busy || locked || conflict || oversized ||
        !draft.title.trim() || !draft.key.trim() || !draft.steps.trim() || !draft.expected.trim()}>Create and link</button>
    </form> : <>
      {!locked && <div className="acLine">
        {examples.length > 1 && <Picker label="Example for new case" value={String(example)}
          options={examples.slice(1).map((_, i) => String(i + 1))}
          display={(v) => "Example " + v + " · " + examples[Number(v)].join(" / ")}
          disabled={busy} onChange={(v) => setExample(Number(v))} />}
        <button disabled={busy || modified} onClick={start}>Create test case</button>
      </div>}
      <p>{selected.length} linked · {available.length} in requirement</p>
      {available.map((test) => <label className="acCaseChoice" key={test.id}>
        <input type="checkbox" checked={selected.includes(test.id)} disabled={busy || locked}
          onChange={(event) => select(event.target.checked ? [...selected, test.id] : selected.filter((id) => id !== test.id))} />
        <span>TC-{test.id} · {test.title}<br /><small>{test.key}{test.needsRetest && " · Needs retest"}</small></span>
      </label>)}
      {!locked && !!available.length && <button className="primary" disabled={busy || !modified}
        onClick={() => void saveLinks(selected)}>Save links</button>}
    </>}
  </SideEditor>;
}
