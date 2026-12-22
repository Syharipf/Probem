import { adapters } from "./execution/adapters";
import pdfMake from "pdfmake/build/pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type {
  Content,
  ContentText,
  TDocumentDefinitions,
  TableCell,
} from "pdfmake/interfaces";
import type { StageDocument } from "./stlcDocuments";

const ink = "#202936",
  muted = "#526173";
function table(
  headers: string[],
  rows: TableCell[][],
  widths: (string | number)[],
  compact = true,
): Content {
  return {
    margin: [0, 5, 0, 8],
    table: {
      headerRows: 1,
      dontBreakRows: compact,
      keepWithHeaderRows: compact ? 1 : 0,
      widths,
      body: [
        headers.map((text) => ({
          text,
          bold: true,
          fillColor: "#ecf0f4",
          color: ink,
        })),
        ...rows,
      ],
    },
    layout: {
      hLineColor: () => "#d9dfe5",
      hLineWidth: () => 0.5,
      vLineWidth: () => 0,
      paddingLeft: () => 7,
      paddingRight: () => 7,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
  };
}
function valueText(value: unknown) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value).replace(/(\S{20})(?=\S)/gu, "$1\u200b");
}
function fieldText(key: string, value: unknown) {
  if (key === "p95 (ms)" && typeof value === "number") return value.toFixed(3);
  if (key === "Failure rate" && typeof value === "number")
    return (value * 100).toFixed(2) + "%";
  if (typeof value === "string") {
    if (key === "Status" || key === "Latest") {
      if (value === "pass") return "Passed";
      if (value === "fail") return "Failed";
      return value.charAt(0).toUpperCase() + value.slice(1);
    }
    if (
      ["At", "Updated", "Created", "Baseline approved at", "Expires"].includes(
        key,
      ) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)
    )
      return value.slice(0, 19).replace("T", " ") + " UTC";
  }
  return valueText(value);
}
const sourceLabels = new Map<string, string>([
  ...Object.values(adapters).flatMap((a) => Object.entries(a.formats)),
  ["http", "HTTP client"],
  ["manual", "Manual"],
]);
function sectionTable(section: StageDocument["sections"][number]): Content {
  const rows = section.rows.map((row) => {
    const [first, ...rest] = Object.entries(row);
    return [
      { text: valueText(first?.[1] ?? "—"), bold: true },
      {
        text: rest.flatMap(([key, value], i) => {
          const previous = rest[i - 1]?.[1];
          const line =
            String(value).length > 32 || String(previous).length > 32;
          return [
            { text: i === 0 ? "" : line ? "\n" : "   ·   ", color: muted },
            {
              text: (key === "At" ? "Recorded" : key) + "  ",
              color: muted,
              bold: true,
            },
            section.name === "Attempts & evidence" && key === "Source"
              ? (sourceLabels.get(String(value)) ?? valueText(value))
              : fieldText(key, value),
          ];
        }),
      },
    ];
  });
  // Allow multi-page evidence without splitting short records across pages.
  const compact = section.rows.every(
    (row) =>
      Object.values(row).join("").length < 650 &&
      Object.values(row).join("").split("\n").length < 12,
  );
  return table([section.name, "Details"], rows, [132, "*"], compact);
}
export function reportDefinition(
  documents: StageDocument[],
): TDocumentDefinitions {
  const first = documents[0];
  const all = documents.length > 1;
  const title = all
    ? first.side === "inputs"
      ? "Test inputs"
      : "Test summary"
    : first.stage;
  const project =
    first.project?.replace(/\s+/g, " ").trim() || "Unnamed project";
  const shortProject =
    Array.from(project).length > 40
      ? Array.from(project).slice(0, 39).join("") + "…"
      : project;
  // pdfmake populates heading positions during layout, before rendering running headers.
  const chapters: Array<
    ContentText & { positions?: Array<{ pageNumber: number }> }
  > = [];
  function chapterAt(page: number) {
    let label = all ? "Overview" : first.stage;
    for (const heading of chapters) {
      const start = heading.positions?.[0]?.pageNumber;
      if (start && start <= page) label = String(heading.text);
    }
    return label;
  }
  const side = first.side === "inputs" ? "Inputs" : "Outputs";
  const content: Content[] = [];
  const metadata = (): Content => ({
    text: [
      ...(shortProject !== project ? [valueText(project)] : []),
      first.build ? "Build " + valueText(first.build) : "Build not specified",

      first.generatedAt.slice(0, 19).replace("T", " ") + " UTC",
    ].join("   ·   "),
    color: muted,
    margin: [0, 6, 0, 16],
  });
  if (all) {
    const metrics = documents
      .flatMap((d) => d.sections)
      .find((s) => s.name === "Execution metrics")?.rows[0];
    content.push({ text: title, style: "title" }, metadata());
    if (metrics)
      content.push(
        { text: "Execution summary", style: "heading" },
        table(
          ["Requirements mapped", "Cases with a result", "Passed", "Retries"],
          [
            [
              metrics.Mapped + " of " + metrics.Requirements,
              metrics.Conclusive + " of " + metrics.Cases,
              String(metrics.Passed),
              String(metrics.Retries),
            ],
          ],
          ["*", "*", 75, 65],
        ),
      );
    content.push(
      { text: "Stage summary", style: "heading" },
      table(
        ["Stage", "Sections with data", "Review items"],
        documents.map((doc) => {
          const data = doc.sections.slice(1);
          return [
            { text: doc.stage, bold: true },
            data.filter((s) => s.rows.length).length + " of " + data.length,
            doc.sections[0].rows.map((r) => r.Criterion).join(" · "),
          ];
        }),
        [92, 105, "*"],
      ),
      {
        text: "Counts indicate data availability. Review the criteria and supporting records for each stage before approval.",
        color: muted,
      },
    );
  }
  const seen = new Map<string, string>();
  for (const doc of documents) {
    const heading: ContentText = {
      text: doc.stage,
      style: "title",
      pageBreak: all ? "before" : undefined,
    };
    chapters.push(heading);
    content.push(heading, metadata());
    const [criteria, ...sections] = doc.sections;
    content.push(
      { text: criteria.name, style: "heading" },
      table(
        ["Criterion", "Recorded evidence or review needed"],
        criteria.rows.map((row) => [
          String(row.Criterion),
          String(row.Evidence),
        ]),
        [174, "*"],
      ),
    );
    const missing: string[] = [],
      references: string[] = [];
    for (const section of sections) {
      if (!section.rows.length) {
        missing.push(section.name);
        continue;
      }
      const prior = seen.get(section.name);
      if (prior) {
        references.push(section.name + " (" + prior + ")");
        continue;
      }
      seen.set(section.name, doc.stage);
      content.push(sectionTable(section));
    }
    if (references.length)
      content.push({
        unbreakable: true,
        stack: [
          { text: "See earlier sections", style: "heading" },
          { text: references.join(" · "), color: muted },
        ],
      });
    if (missing.length)
      content.push({
        unbreakable: true,
        stack: [
          { text: "No records", style: "heading" },
          { text: missing.join(" · "), color: muted },
        ],
      });
  }
  return {
    info: { title: title + " — " + side },
    pageSize: "A4",
    pageMargins: [52, 78, 52, 62],
    defaultStyle: {
      font: "Roboto",
      fontSize: 10,
      lineHeight: 1.22,
      color: ink,
    },
    styles: {
      title: { fontSize: 25, bold: true },
      heading: { fontSize: 13, bold: true, margin: [0, 8, 0, 4] },
    },
    header: (page) => ({
      margin: [52, 29, 52, 0],
      stack: [
        {
          columns: [
            {
              text: shortProject,
              color: ink,
              bold: true,
              fontSize: 11,
              margin: [0, 3, 0, 0],
            },
            {
              text: chapterAt(page) + "   /   " + side,
              alignment: "right",
              width: 146,
              color: muted,
              bold: true,
              fontSize: 10,
              margin: [0, 3, 0, 0],
            },
          ],
        },
        {
          canvas: [
            {
              type: "line",
              x1: 0,
              x2: 491,
              y1: 10,
              y2: 10,
              lineWidth: 0.7,
              lineColor: "#c5cbd2",
            },
          ],
        },
      ],
    }),
    footer: (page, total) => ({
      margin: [52, 4, 52, 0],
      color: muted,
      fontSize: 9,
      stack: [
        {
          canvas: [
            {
              type: "line",
              x1: 0,
              x2: 491,
              y1: 0,
              y2: 0,
              lineWidth: 0.7,
              lineColor: "#c5cbd2",
            },
          ],
        },
        {
          margin: [0, 10, 0, 0],
          columns: [
            {
              text: first.redacted ? "Redacted copy" : "Unredacted copy",
              bold: true,
            },
            {
              text:
                "Revision " +
                first.revision +
                "    ·    " +
                first.generatedAt.slice(0, 10),
              alignment: "center",
            },
            { text: "Page " + page + " of " + total, alignment: "right" },
          ],
        },
      ],
    }),
    content,
  };
}

export function renderPdf(documents: StageDocument[]) {
  return new Promise<string>((resolve) =>
    pdfMake
      .createPdf(reportDefinition(documents), undefined, undefined, fonts)
      .getBase64(resolve),
  );
}
