import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Evidence, EvidencePreview } from "../src/features/execution/Evidence";
import { previewWorkflow } from "../src/features/previewWorkflow";
import type { Attempt, Case } from "../src/workspace";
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
    page: "Evidence",
    act: async () => true,
    go: () => {},
    writing: () => {},
  };
}

const attempt: Attempt = {
  id: 24,
  case: 8,
  status: "fail",
  evidence: "The search result pane truncates the long account name.",
  samples: [],
  at: "2026-11-19T09:15:00Z",
  source: "Playwright",
  build: "build-42",
  caseVersion: 3,
  durationMs: 2400,
  runId: "nightly-checkout",
  steps: [{ index: 1, status: "fail", note: "The expected row is missing." }],
};

const testCase: Case = {
  id: 8,
  title: "Search by account name",
  req: 2,
  expected: "All matching accounts are shown.",
  gate: "mandatory",
  key: "search-account",
  steps: "1. Open account search\n2. Search for the encoded account name",
  stepExpected: ["Search is available.", "All matching rows are shown."],
};

test("Evidence rows expose a visible, named Preview action on the Evidence menu", () => {
  const stage = stageProps();
  stage.w.state.cases = [testCase];
  const html = renderToStaticMarkup(<Evidence stage={stage} cases={[testCase]} attempts={[attempt]} />);

  expect(html).toContain('aria-label="Preview attempt A24: Search by account name"');
  expect(html).toContain('aria-pressed="false"');
  expect(html).toContain(">Preview</span>");
  expect(html).not.toContain("evidenceExpanded");
  expect(html).toContain("Filter outcome");
  expect(html).toContain("Newest first");
});

test("Evidence preview shows run metadata, step outcomes and existing evidence actions", () => {
  const stage = stageProps();
  const html = renderToStaticMarkup(
    <EvidencePreview
      stage={stage}
      attempt={attempt}
      test={testCase}
      close={() => {}}
      dirty={false}
      onDirtyChange={() => {}}
    />,
  );

  expect(html).toContain('aria-label="Preview attempt A24 · Search by account name"');
  expect(html).toContain("build-42");
  expect(html).toContain("nightly-checkout");
  expect(html).toContain("Step results");
  expect(html).toContain("Search for the encoded account name");
  expect(html).toContain("The expected row is missing.");
  expect(html).toContain("The search result pane truncates the long account name.");
  expect(html).toContain("Add evidence correction");
});

test("Evidence preview shows clear empty states for missing test and attachments", () => {
  const stage = stageProps();
  const empty: Attempt = { ...attempt, status: "unknown", evidence: "", steps: undefined, runId: undefined };
  const html = renderToStaticMarkup(
    <EvidencePreview
      stage={stage}
      attempt={empty}
      close={() => {}}
      dirty={false}
      onDirtyChange={() => {}}
    />,
  );

  expect(html).toContain("Unknown case");
  expect(html).toContain("No expected result recorded.");
  expect(html).toContain("No text evidence recorded.");
  expect(html).toContain("No supporting files attached.");
});

test("empty evidence shows either an upload action or a read-only message", () => {
  const stage = stageProps();
  stage.file = async () => null;
  const render = () => renderToStaticMarkup(
    <EvidencePreview stage={stage} attempt={attempt} test={testCase} close={() => {}} dirty={false} onDirtyChange={() => {}} />,
  );
  const editable = render();
  expect(editable).toContain("Attach file");
  expect(editable).not.toContain("No supporting files attached.");
  stage.role = "viewer";
  const readOnly = render();
  expect(readOnly).not.toContain("Attach file");
  expect(readOnly).toContain("No supporting files attached.");
});
