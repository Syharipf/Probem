import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TestSteps } from "../src/features/repository/TestSteps";
import { DefectControls, defectFields, defectPayload } from "../src/features/execution/DefectDetails";
import { DefectPreview, Defects } from "../src/features/execution/Review";
import type { Defect } from "../src/features/execution/defectModel";
import { previewWorkflow } from "../src/features/previewWorkflow";
import type { StageProps } from "../src/features/stage";

function stageProps(): StageProps {
  const w = previewWorkflow([], []).read(undefined, {});
  w.state.ready = true;
  w.state.approved = true;
  return {
    role: "tester",
    w,
    busy: false,
    temporary: false,
    guarded: false,
    page: "Defects",
    act: async () => true,
    go: () => {},
    writing: () => {},
  };
}

const defect: Defect = {
  id: 7,
  title: "Search fails for a long encoded account name",
  case: 12,
  attempt: 4,
  status: "fixing",
  severity: "High",
  priority: "Critical",
  owner: "qa-owner@example.test",
  revision: 3,
  createdAt: "2026-10-15T12:30:00Z",
  knownIssue: true,
  foundInProduction: true,
  reproduction: "1. Open the search page\n2. Paste a 4,000-character account name\n3. Search and inspect the complete result list",
  workaround: "Use the account ID instead of the encoded account name.",
  attachments: [],
  history: [{ at: "2026-10-15T12:30:00Z", status: "open" }],
};

test("Defects exposes an explicit accessible Preview action for each row", () => {
  const props = stageProps();
  props.w.state.defects = [defect];
  const html = renderToStaticMarkup(<Defects {...props} />);

  expect(html).toContain('aria-label="Preview DEF-007: Search fails for a long encoded account name"');
  for (const column of ["Summary", "Owner", "Assign to", "Severity", "Status", "Action"]) {
    expect(html).toContain(`>${column}</th>`);
  }
  expect(html).toContain('data-label="Assign to">Unassigned</td>');
  expect(html).toContain('aria-pressed="false"');
  expect(html).toContain(">Preview</button>");
  expect(html).not.toContain("<details class=\"defectRow\"");
});

test("defect preview shows metadata, long text, linked evidence and existing actions", () => {
  const stage = stageProps();
  stage.w.state.attempts = [{
    id: 4,
    case: 12,
    status: "fail",
    evidence: "Search returns an incomplete result list for the long account name.",
    samples: [],
    at: "2026-10-15T12:30:00Z",
    source: "Manual",
  }];
  const html = renderToStaticMarkup(
    <DefectPreview
      stage={stage}
      defect={{ ...defect, assigneeId: "account-1" }}
      members={[{ id: "account-1", username: "dev-alex", role: "developer" }]}
      current
      label={(id) => `TC-${id} · Account lookup`}
      close={() => {}}
      dirty={false}
      onDirtyChange={() => {}}
    />,
  );

  expect(html).toContain('aria-label="Preview DEF-007 · Search fails for a long encoded account name"');
  expect(html).toContain("Assigned to</dt><dd>dev-alex");
  expect(html).toContain("Primary test case");
  expect(html).toContain("TC-12 · Account lookup");
  expect(html).toContain("qa-owner@example.test");
  expect(html).toContain("Steps to reproduce");
  expect(html).toContain("<ol><li>Open the search page</li><li>Paste a 4,000-character account name</li><li>Search and inspect the complete result list</li></ol>");
  expect(html).toContain("Workaround");
  expect(html).toContain("Original failure · A4");
  expect(html).toContain("Search returns an incomplete result list for the long account name.");
  expect(html).toContain("Status history (1)");
  expect(html).toContain("Download GitHub issue draft");
  expect(html).toContain("Download Jira CSV");
  expect(html).toContain("Mark ready for retest");
});

test("defect preview reports absent reproduction, attachments and unavailable test results", () => {
  const stage = stageProps();
  const empty: Defect = {
    id: 8,
    title: "Legacy defect with missing result",
    case: 13,
    attempt: 9,
    retest: 10,
    status: "ready-for-retest",
  };
  const html = renderToStaticMarkup(
    <DefectPreview
      stage={stage}
      defect={empty}
      current
      label={(id) => `Case ${id}`}
      close={() => {}}
      dirty={false}
      onDirtyChange={() => {}}
    />,
  );

  expect(html).toContain("No reproduction steps recorded.");
  expect(html).toContain("No supporting files attached.");
  expect(html).toContain("Original test result unavailable in this revision.");
  expect(html).toContain("Retest result A10 is unavailable in this revision.");
  expect(html).toContain("A tester must record a new result.");
});

test("defect assignment uses project account IDs and leaves free-text ownership independent", () => {
  const value = { ...defectFields(defect), assigneeId: "account-1" };
  const controls = (members: { id: string; username: string; role: string }[]) =>
    renderToStaticMarkup(<DefectControls value={value} cases={[]} change={() => {}} disabled={false} members={members} />);
  const html = controls([{ id: "account-1", username: "dev-alex", role: "developer" }]);
  expect(html).toContain('aria-label="Assign to"');
  expect(html).toContain("dev-alex");
  expect(controls([])).not.toContain('aria-label="Assign to"');
  expect(defectPayload(value)).toMatchObject({ assigneeId: "account-1", owner: defect.owner });
  expect(defectPayload({ ...value, assigneeId: "" })).toMatchObject({ assigneeId: null, owner: defect.owner });
});

test("reproduction rows accept multiline drafts while test case steps remain required", () => {
  const props = { disabled: false, onChange: () => {} };
  const html = renderToStaticMarkup(<TestSteps {...props} label="Steps to reproduce" required={false}
    value={"Failed at step 2 · Submit order\nActual result · Timeout"} />);
  expect(html).toContain("Steps to reproduce (optional)");
  expect(html).toContain("Add step");
  expect(html).toContain('aria-label="Remove step 2"');
  expect(html).toContain('>Failed at step 2 · Submit order</textarea>');
  expect(html).toContain('>Actual result · Timeout</textarea>');
  const empty = renderToStaticMarkup(<TestSteps {...props} label="Steps to reproduce" required={false} value="" />);
  expect(empty).not.toContain("required=");
  expect(renderToStaticMarkup(<TestSteps {...props} value="" />)).toContain("required=");
});
