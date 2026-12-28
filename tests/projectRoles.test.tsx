import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DefectPreview, Defects, Readiness } from "../src/features/execution/Review";
import { previewWorkflow } from "../src/features/previewWorkflow";
import type { StageProps } from "../src/features/stage";

function props(role: string): StageProps {
  const w = previewWorkflow([], []).read(undefined, {});
  w.state.ready = true;
  w.state.approved = true;
  w.state.defects = [
    { id: 1, title: "Bug", case: 1, attempt: 1, status: "fixing" },
  ];
  return {
    role,
    w,
    busy: false,
    temporary: false,
    guarded: false,
    page: "Defects",
    act: async () => false,
    go: () => {},
    writing: () => {},
  };
}

test("developer and tester can hand off a fix for retest", () => {
  for (const role of ["personal", "tester", "lead", "developer", "viewer"]) {
    const stage = props(role);
    const html = renderToStaticMarkup(
      <DefectPreview
        stage={stage}
        defect={stage.w.state.defects[0]}
        current
        label={(id) => `Case ${id}`}
        close={() => {}}
        dirty={false}
        onDirtyChange={() => {}}
      />,
    );
    expect(html).toContain("Mark ready for retest");
    expect(html).toMatch(
      role === "viewer"
        ? /<button[^>]*disabled[^>]*>Mark ready/
        : /<button class="primary">Mark ready/,
    );
  }
});

test("developer and viewer cannot invalidate readiness", () => {
  for (const role of ["developer", "viewer"]) {
    const html = renderToStaticMarkup(<Readiness {...props(role)} />);
    expect(html).toMatch(/<input[^>]*disabled/);
  }
});
