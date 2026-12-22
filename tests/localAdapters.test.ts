import { expect, test } from "bun:test";
import { adapters, runnerPages } from "../src/features/execution/adapters";
import { origin } from "../src/features/execution/origin";
import { stages } from "../src/navigation";
import { stageDocument } from "../src/features/stlcDocuments";
import { previewWorkflow } from "../src/features/previewWorkflow";
import { reportDefinition } from "../src/features/stlcPdf";
test("All local report sources resolve to their own Execution menu and PDF label", () => {
  const menus = stages
    .find((stage) => stage.name === "Execution")!
    .menus.flatMap(([name, , children]) => children ?? [name]);
  const w = previewWorkflow([], []).read(undefined, {});
  const sources = new Set<string>();
  expect(runnerPages).toHaveLength(8);
  expect(runnerPages).not.toContain("OWASP ZAP");
  for (const [page, adapter] of Object.entries(adapters)) {
    expect(menus).toContain(page);
    for (const [source, label] of Object.entries(adapter.formats)) {
      expect(sources.has(source)).toBe(false);
      sources.add(source);
      const attempt = {
        id: 1,
        source,
        status: "pass",
        at: "",
        case: 1,
        samples: [],
        evidence: "private",
      };
      w.state.attempts = [attempt];
      expect(origin(attempt)).toBe(page);
      const pdf = JSON.stringify(
        reportDefinition([stageDocument(w, "Demo", "Execution", "outputs")])
          .content,
      );
      expect(pdf).toContain(label);
      expect(pdf).not.toContain("private");
    }
  }
});
test("k6 aggregates export without fabricating a sample count", () => {
  const w = previewWorkflow([], []).read(undefined, {});
  w.state.attempts = [
    {
      id: 1,
      case: 1,
      status: "pass",
      at: "",
      source: "k6",
      samples: [],
      evidence: "private",
      k6: { requests: 5, p95Ms: 28.4, failureRate: 0, thresholdsPassed: true },
    },
  ];
  const report = stageDocument(w, "Demo", "Execution", "outputs");
  const row = report.sections.find((s) => s.name === "Attempts & evidence")!
    .rows[0];
  expect(row["HTTP requests"]).toBe(5);
  expect(row["p95 (ms)"]).toBe(28.4);
  expect(row.Samples).toBeUndefined();
});
