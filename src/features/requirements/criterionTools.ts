import type { Criterion, Requirement } from "../../workspace";

type GherkinCriterion = Criterion & { format: "Gherkin" };


export const templates: Record<string, Criterion> = {
  Login: {
    id: 1,
    format: "Gherkin",
    text: "",
    given: "The user is on the sign-in page",
    when: "The user enters a registered email and the correct password and selects Sign in",
    then: "The account overview opens within 2 seconds and the session remains after reopening the app",
  },
  "Form validation": {
    id: 1,
    format: "Gherkin",
    text: "",
    given: "The user is on the registration form",
    when: "The user submits the form with an empty email field",
    then: "The email field shows \"Email is required\" and the form is not submitted",
  },
  Permissions: {
    id: 1,
    format: "Gherkin",
    text: "",
    given: "A viewer is signed in to project P",
    when: "The viewer opens project settings and sends a save request",
    then: "The Save button is disabled and the request returns HTTP 403",
  },
  "File upload": {
    id: 1,
    format: "Gherkin",
    text: "",
    given: "A user with upload access is on the attachment page",
    when: "The user selects a 4 MB PNG file and chooses Upload",
    then: "The attachment list shows the file name, 4 MB size and a download link",
  },
};

const vaguePattern = new RegExp(
  "\\b(?:" +
    [
      "user-friendly",
      "user friendly",
      "ramah pengguna",
      "kurang lebih",
      "kadang-kadang",
      "approximately",
      "reasonable",
      "acceptable",
      "appropriate",
      "sufficient",
      "intuitive",
      "intuitif",
      "efficient",
      "efisien",
      "flexible",
      "fleksibel",
      "reliable",
      "andal",
      "robust",
      "seamless",
      "smooth",
      "properly",
      "adequate",
      "memadai",
      "cukup",
      "wajar",
      "sesuai",
      "tepat",
      "layak",
      "sometimes",
      "often",
      "sering",
      "kadang",
      "sederhana",
      "beberapa",
      "berbagai",
      "several",
      "various",
      "many",
      "banyak",
      "some",
      "few",
      "around",
      "sekitar",
      "dll",
      "dsb",
      "etc",
      "modern",
      "optimal",
      "clean",
      "proper",
      "quickly",
      "quick",
      "fast",
      "cepat",
      "slow",
      "lambat",
      "easily",
      "easy",
      "mudah",
      "simple",
      "simply",
      "good",
      "baik",
      "best",
      "better",
      "bagus",
      "nice",
      "safe",
      "secure",
      "aman",
      "stabil",
      "stable",
      "nyaman",
    ]
      .sort((a, b) => b.length - a.length)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|") +
    ")\\b",
  "gi",
);

export function vagueWords(criterion: Criterion): string[] {
  const text =
    criterion.format === "Gherkin"
      ? [criterion.given, criterion.when, criterion.then].join("\n")
      : criterion.text;
  const found: string[] = [];
  for (const match of text.matchAll(vaguePattern)) {
    const word = match[0].toLowerCase();
    if (!found.includes(word)) found.push(word);
  }
  return found;
}

export function validateExamples(criterion: Criterion): string {
  const examples = criterion.examples;
  if (examples === undefined) return "";
  if (criterion.format !== "Gherkin")
    return "Examples are only supported for Gherkin criteria.";
  if (!Array.isArray(examples) || examples.length === 0) return "";
  if (examples.length < 2 || examples.length > 51)
    return "Examples need a header row and 1 to 50 data rows.";
  const header = examples[0];
  if (!Array.isArray(header) || header.length < 1 || header.length > 10)
    return "Examples need 1 to 10 headers.";
  const names: string[] = [];
  for (const cell of header) {
    if (typeof cell !== "string")
      return "Example headers must be text.";
    const name = cell.trim();
    if (!name || /[<>|\r\n]/.test(name))
      return "Example headers must be single-line placeholder names.";
    if (names.includes(name)) return `Duplicate example header "${name}".`;
    names.push(name);
  }
  const used = new Set<string>();
  for (const match of [criterion.given, criterion.when, criterion.then]
    .join("\n")
    .matchAll(/<([^<>\n]+)>/g))
    used.add(match[1]);
  for (const name of names) {
    if (!used.has(name))
      return `Example header "${name}" has no <${name}> placeholder in the scenario.`;
  }
  for (const name of used) {
    if (!names.includes(name))
      return `Placeholder <${name}> is missing from the Examples header.`;
  }
  for (let index = 1; index < examples.length; index++) {
    const row = examples[index];
    if (!Array.isArray(row) || row.length !== names.length)
      return `Examples row ${index} must have ${names.length} cells.`;
    for (const cell of row) {
      if (typeof cell !== "string")
        return `Examples row ${index} must contain text cells.`;
      if (new TextEncoder().encode(cell).length > 4096 || cell.includes("\0")) return "Use text up to 4096 bytes per example cell.";
      if (/[\r\n]/.test(cell))
        return `Examples row ${index} cannot contain line breaks.`;
    }
  }
  return "";
}

function stepBlock(keyword: string, value: string) {
  const lines = value
    .replace(/\r\n?/g, "\n")
    .trim()
    .split("\n");
  if (lines.length === 1) return `    ${keyword} ${lines[0].trim()}`;
  const first = lines[0].trim();
  const body = lines.slice(1).map((line) => {
    const safe = line.replace(/"""/g, '\\"\\"\\"');
    return safe ? "      " + safe : "";
  });
  return [
    `    ${keyword}${first ? " " + first : ""}`,
    '      """',
    ...body,
    '      """',
  ].join("\n");
}

export function featureText(requirement: Requirement): string {
  const criteria = (requirement.criteria ?? []).filter(
    (criterion): criterion is GherkinCriterion =>
      criterion.format === "Gherkin" &&
      criterion.given.trim() !== "" &&
      criterion.when.trim() !== "" &&
      criterion.then.trim() !== "",
  );
  if (criteria.length === 0) return "";
  const title = (requirement.title ?? "")
    .replace(/\r\n?|\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const name =
    title || `Requirement REQ-${String(requirement.id).padStart(3, "0")}`;
  const lines = [`Feature: ${name}`, ""];
  for (const criterion of criteria) {
    const id = "AC-" + String(criterion.id).padStart(3, "0");
    const examples = criterion.examples;
    const valid =
      examples !== undefined &&
      examples.length > 0 &&
      validateExamples(criterion) === "";
    lines.push(`${valid ? "Scenario Outline" : "Scenario"}: ${id}`);
    lines.push(stepBlock("Given", criterion.given));
    lines.push(stepBlock("When", criterion.when));
    lines.push(stepBlock("Then", criterion.then));
    if (valid) {
      lines.push("    Examples:");
      for (const row of examples) {
        lines.push(
          "      | " +
            row
              .map((cell) =>
                cell
                  .replace(/\\/g, "\\\\")
                  .replace(/\|/g, "\\|")
                  .replace(/\r\n?|\n/g, "\\n"),
              )
              .join(" | ") +
            " |",
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
