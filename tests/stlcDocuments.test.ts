import { test, expect } from "bun:test";
import { documentSections, stageDocument } from "../src/features/stlcDocuments";
import { previewWorkflow } from "../src/features/previewWorkflow";
import { fields } from "../src/features/requirements/model";
import { stages } from "../src/navigation";
function jsonDocument(
  w: ReturnType<typeof fixture>,
  project: string,
  name: string,
  side: "inputs" | "outputs",
  redacted: boolean,
) {
  return JSON.stringify(stageDocument(w, project, name, side, redacted));
}
function fixture() {
  const w = previewWorkflow(
    [
      {
        ...fields(),
        id: 1,
        title: "<script>private</script>",
        source: "private source",
        attachments: ["secret"],
      },
    ],
    [
      {
        id: 2,
        req: 1,
        key: "secret",
        title: "private title",
        gate: "mandatory",
        expected: "private expected",
      },
    ],
  ).read(undefined, {});
  w.draft = "secret";
  w.state.catalog = {
    variables: [
      {
        id: "var",
        title: "private variable",
        value: "secret",
        notes: "secret",
      },
    ],
    endpoints: [{ id: "url", title: "private url", value: "secret" }],
    caseDetails: [{ id: "2", notes: "private steps" }],
    tools: [{ id: "tool", title: "private tool", value: "tool token value", notes: "private tool setup", status: "Configured", environment: "staging", owner: "private owner" }],
  };
  w.state.attempts = [
    {
      id: 3,
      case: 2,
      at: "2026-01-01T00:00:00Z",
      source: "manual",
      evidence: "private evidence",
      samples: [],
      status: "fail",
    },
  ];
  return w;
}
test("All STLC documents list only requested sections and omit sensitive references", () => {
  const w = fixture();
  for (const { name } of stages)
    for (const side of ["inputs", "outputs"] as const) {
      const data = jsonDocument(
        w,
        "private project",
        name,
        side,

        true,
      );
      const parsed = JSON.parse(data);
      expect(parsed.sections.map((s: { name: string }) => s.name)).toEqual(
        documentSections(name, side),
      );
      expect(parsed.revision).toBe(1);
      expect(data).not.toMatch(/private|secret/);
      expect(jsonDocument(w, "Project", name, side, false)).not.toContain(
        "secret",
      );
    }
});
test("Execution output links evidence to case and requirement without leaking test procedure", () => {
  const w = fixture();
  const json = jsonDocument(
    w,
    "Project",
    "Execution",
    "outputs",

    false,
  );
  for (const detail of [
    "REQ-001",
    "TC-002",
    "A-003",
    "private evidence",
    "2026-01-01",
  ])
    expect(json).toContain(detail);
  expect(json).not.toContain("private steps");
  expect(jsonDocument(w, "Project", "Execution", "inputs", false)).toContain(
    "private steps",
  );
  expect(() => documentSections("__proto__", "inputs")).toThrow();
});

test("Environment maps current Project Tools rows and redacts their free text", () => {
  const w = fixture();
  const redacted = stageDocument(w, "Demo", "Environment", "outputs", true);
  const tools = redacted.sections.find((section) => section.name === "Project Tools");
  expect(tools?.rows).toHaveLength(1);
  expect(tools?.rows[0]).toMatchObject({
    Title: "[redacted]",
    Notes: "[redacted]",
    Value: "[redacted]",
    Status: "Configured",
    Environment: "staging",
  });
  expect(JSON.stringify(tools)).not.toMatch(/private|secret/);

  const full = stageDocument(w, "Demo", "Environment", "outputs", false);
  const fullTools = full.sections.find((section) => section.name === "Project Tools");
  expect(fullTools?.rows[0]).toMatchObject({
    Title: "private tool",
    Notes: "private tool setup",
    Value: "tool token value",
  });
});

test("Planning reads current Analysis records without an intermediate file", () => {
  const w = fixture();
  const inputs = () => jsonDocument(w, "Demo", "Planning", "inputs", false);
  expect(inputs()).toContain("private</script>");
  w.state.requirements[0].title = "Updated checkout";
  expect(inputs()).toContain("Updated checkout");
  expect(inputs()).toContain("TC-002");
  expect(inputs()).not.toContain("private</script>");
});

test("PDF supports a single stage and all six chapters with repeated project metadata", async () => {
  const { renderPdf, reportDefinition } =
    await import("../src/features/stlcPdf");
  const w = fixture();
  const docs = stages.map(({ name }) =>
    stageDocument(w, "Project", name, "outputs", true),
  );
  const definition = reportDefinition(docs);
  expect(definition.pageSize).toBe("A4");
  expect(definition.info?.author).toBeUndefined();
  if (typeof definition.header !== "function")
    throw new Error("Missing report header");
  const header = definition.header(1, 7, {
    width: 595,
    height: 842,
    orientation: "portrait",
  });
  expect(JSON.stringify(header)).not.toMatch(/probem|svg|private/i);
  expect(JSON.stringify(definition.content)).not.toMatch(/private|secret/);
  for (const selected of [[docs[0]], docs]) {
    const pdf = Buffer.from(await renderPdf(selected), "base64");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(
      pdf.toString("latin1").match(/\/Type \/Page\b/g)!.length,
    ).toBeGreaterThanOrEqual(selected.length === 1 ? 1 : 7);
  }
});

test("HTTP checks keep their source in API history and exports", async () => {
  const { origin } = await import("../src/features/execution/origin");
  const w = fixture();
  const attempt = w.state.attempts[0];
  attempt.source = "http";
  attempt.category = "API Testing";
  expect(origin(attempt)).toBe("HTTP Client");
  const output = stageDocument(w, "Demo", "Execution", "outputs");
  const { reportDefinition } = await import("../src/features/stlcPdf");
  expect(JSON.stringify(reportDefinition([output]).content)).toContain(
    "HTTP client",
  );
  const evidence = output.sections.find(
    (s) => s.name === "Attempts & evidence",
  )!;
  expect(evidence.rows[0].Source).toBe("http");
  expect(evidence.rows[0].Evidence).toBe("[redacted]");
});
