import type { StageDocument } from "../stlcDocuments";
import { browserDownload } from "../StageDownloads";
import { code, type RecordSet, type Store } from "./model";
import type { TraceRow } from "./trace";

export async function downloadTrace(
  format: "pdf" | "xlsx",
  data: RecordSet,
  rows: TraceRow[],
  project: string,
  file?: Store["file"],
) {
  if (!rows.length) throw new Error("No matching requirements to export.");
  if (format === "xlsx" && !file) throw new Error("Open the desktop project to export XLSX.");
  const records = rows.flatMap(({ requirement, result, cases }) => {
    const cells = {
      Requirement: code(requirement.id),
      Title: requirement.title,
      "Coverage result": result,
      ACs: (requirement.criteria?.length ?? 0) + Number(!!requirement.acceptance?.trim()),
      "Unlinked ACs": (requirement.criteria ?? []).filter((ac) =>
        !cases.some(({ test }) => ac.caseIds?.includes(test.id))).map((ac) => "AC-" + ac.id).join(", "),
    };
    return (cases.length ? cases : [undefined]).map((entry) => ({
      ...cells,
      "Test case": entry ? "TC-" + entry.test.id : "",
      "Case title": entry?.test.title ?? "",
      "Linked ACs": (requirement.criteria ?? [])
        .filter((ac) => entry && ac.caseIds?.includes(entry.test.id)).map((ac) => "AC-" + ac.id).join(", "),
      "Result build": entry?.attempts.at(-1)?.build ?? "",
      "Recorded result": entry?.attempts.at(-1)?.status ?? "",
      "Case result": entry?.test.needsRetest ? "Needs retest"
        : entry?.buildStatus === "old" ? "Older build"
        : entry?.buildStatus === "unknown" ? "Unknown build" : entry?.latest?.status ?? "",
      "Latest attempt": entry?.attempts.at(-1)?.id ?? "",
      Defects: entry?.defects.map((defect) => "DEF-" + defect.id).join(", ") ?? "",
    }));
  });
  const filename = "traceability-r" + data.revision + "." + format;
  if (format === "xlsx") {
    const contents = JSON.stringify([
      [...Object.keys(records[0]), "Revision", "Project build"],
      ...records.map((record) => [...Object.values(record).map(String), String(data.revision), data.build ?? ""]),
    ]);
    return !!await file!<string>("download_stage", { filename, contents });
  }
  const { renderPdf } = await import("../stlcPdf");
  const document: StageDocument = {
    project, stage: "Traceability", side: "outputs", revision: data.revision,
    generatedAt: new Date().toISOString(), build: data.build ?? "", version: data.version,
    redacted: false, sections: [{ name: "Traceability matrix", rows: records }],
  };
  const contents = await renderPdf([document]);
  if (file) return !!await file<string>("download_stage", { filename, contents });
  browserDownload(filename, contents, "application/pdf");
  return true;
}
