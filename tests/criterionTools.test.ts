import { expect, test } from "bun:test";
import type { Criterion, Requirement } from "../src/workspace";
import {
  featureText,
  templates,
  vagueWords,
  validateExamples,
} from "../src/features/requirements/criterionTools";

type TestCriterion = Criterion & { examples?: string[][] };

const gherkin = (
  given: string,
  when: string,
  then: string,
  examples?: string[][],
): TestCriterion => ({
  id: 1,
  format: "Gherkin",
  text: "",
  given,
  when,
  then,
  examples,
});

const requirement = (criteria: Criterion[], title = "Checkout"): Requirement =>
  ({ id: 7, title, criteria }) as Requirement;

test("templates cover the four starting points and are measurable", () => {
  expect(Object.keys(templates)).toEqual([
    "Login",
    "Form validation",
    "Permissions",
    "File upload",
  ]);
  for (const template of Object.values(templates)) {
    expect(template.format).toBe("Gherkin");
    expect(template.given && template.when && template.then).toBeTruthy();
    expect(vagueWords(template)).toEqual([]);
    expect(validateExamples(template)).toBe("");
  }
});

test("vagueWords finds Indonesian and English terms without partial matches", () => {
  expect(
    vagueWords({
      id: 1,
      format: "Text",
      text: "Login harus cepat dan mudah, user-friendly, lalu etc.",
      given: "",
      when: "",
      then: "",
    }),
  ).toEqual(["cepat", "mudah", "user-friendly", "etc"]);
  expect(
    vagueWords(
      gherkin(
        "The screen shows a simple form",
        "The user waits for a fast response",
        "Breakfast and amanah",
      ),
    ),
  ).toEqual(["simple", "fast"]);
  expect(vagueWords(gherkin("Given", "When", "Then"))).toEqual([]);
});

test("validateExamples accepts absent, empty and valid tables", () => {
  const bare = gherkin("Given <role>", "When <action>", "Then <result>");
  expect(validateExamples(bare)).toBe("");
  expect(validateExamples({ ...bare, examples: [] })).toBe("");
  expect(
    validateExamples({
      ...bare,
      examples: [
        ["role", "action", "result"],
        ["admin", "save", "200"],
        ["viewer", "save", "403"],
      ],
    }),
  ).toBe("");
  const rows = Array.from({ length: 50 }, (_, i) => ["admin", "save", String(i)]);
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "action", "result"], ...rows],
    }),
  ).toBe("");
});

test("validateExamples rejects invalid shapes and placeholders", () => {
  const bare = gherkin("Given <role>", "When <action>", "Then <result>");
  expect(
    validateExamples({
      id: 1,
      format: "Text",
      text: "Plain",
      given: "",
      when: "",
      then: "",
      examples: [["a"], ["b"]],
    } as TestCriterion),
  ).toContain("Gherkin");
  expect(validateExamples({ ...bare, examples: [["role", "action", "result"]] })).toContain(
    "1 to 50",
  );
  expect(
    validateExamples({
      ...bare,
      examples: [
        ["role", "action", "result"],
        ...Array.from({ length: 51 }, () => ["a", "b", "c"]),
      ],
    }),
  ).toContain("1 to 50");
  expect(validateExamples({ ...bare, examples: [["role"], ["a"]] })).toContain(
    "missing",
  );
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "action", "result", "extra"], ["a", "b", "c", "d"]],
    }),
  ).toContain("no <extra>");
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "role", "result"], ["a", "b", "c"]],
    }),
  ).toContain("Duplicate");
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "action", "result"], ["a", "b"]],
    }),
  ).toContain("3 cells");
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "action", "result"], ["a", "line\nbreak", "c"]],
    }),
  ).toContain("line breaks");
  expect(
    validateExamples({
      ...bare,
      examples: [["role", "action", "result"], [1, "b", "c"] as unknown as string[]],
    }),
  ).toContain("text");
  const eleven = Array.from({ length: 11 }, (_, i) => "h" + i);
  expect(
    validateExamples({
      ...gherkin(
        eleven.map((h) => `<${h}>`).join(" "),
        "When",
        "Then",
      ),
      examples: [eleven, eleven.map(() => "x")],
    }),
  ).toContain("1 to 10");
});

test("featureText emits nothing without Gherkin criteria and skips Text", () => {
  expect(featureText(requirement([]))).toBe("");
  expect(
    featureText(
      requirement([
        {
          id: 1,
          format: "Text",
          text: "Visible total",
          given: "",
          when: "",
          then: "",
        },
      ]),
    ),
  ).toBe("");
  expect(
    featureText(
      requirement([
        {
          id: 1,
          format: "Gherkin",
          text: "",
          given: "Incomplete",
          when: "",
          then: "",
        },
      ]),
    ),
  ).toBe("");
});

test("featureText writes plain scenarios and scenario outlines", () => {
  expect(
    featureText(
      requirement([
        gherkin("a cart has 1 item", "the user checks out", "the order is created"),
      ]),
    ),
  ).toBe(
    "Feature: Checkout\n\n" +
      "Scenario: AC-001\n" +
      "    Given a cart has 1 item\n" +
      "    When the user checks out\n" +
      "    Then the order is created\n",
  );

  expect(
    featureText(
      requirement([
        gherkin(
          "the user has role <role>",
          "the user sends a save request",
          "the response is <status>",
          [
            ["role", "status"],
            ["admin", "200"],
            ["viewer", "403"],
          ],
        ),
      ]),
    ),
  ).toBe(
    "Feature: Checkout\n\n" +
      "Scenario Outline: AC-001\n" +
      "    Given the user has role <role>\n" +
      "    When the user sends a save request\n" +
      "    Then the response is <status>\n" +
      "    Examples:\n" +
      "      | role | status |\n" +
      "      | admin | 200 |\n" +
      "      | viewer | 403 |\n",
  );
});

test("featureText escapes example cells and keeps invalid examples out", () => {
  const escaped = featureText(
    requirement([
      gherkin("the value is <value>", "the user submits", "the result is <result>", [
        ["value", "result"],
        ["a|b", "c\\d"],
        [" spaced ", "normal"],
      ]),
    ]),
  );
  expect(escaped).toContain("      | a\\|b | c\\\\d |\n");
  expect(escaped).toContain("      |  spaced  | normal |\n");

  const invalid = featureText(
    requirement([
      gherkin("the value is <value>", "the user submits", "the result is <result>", [
        ["value"],
        ["bad\ncell"],
      ]),
    ]),
  );
  expect(invalid).toContain("Scenario: AC-001");
  expect(invalid).not.toContain("Examples:");
  expect(invalid).not.toContain("bad");
});

test("featureText handles multiline steps with docstrings", () => {
  const text = featureText(
    requirement([
      gherkin(
        "a note with\nline two\n\"\"\"quoted\"\"\"",
        "the user saves it",
        "the note is stored\nwith both lines",
      ),
    ]),
  );
  expect(text).toBe(
    "Feature: Checkout\n\n" +
      "Scenario: AC-001\n" +
      "    Given a note with\n" +
      '      """\n' +
      "      line two\n" +
      "      \\\"\\\"\\\"quoted\\\"\\\"\\\"\n" +
      '      """\n' +
      "    When the user saves it\n" +
      "    Then the note is stored\n" +
      '      """\n' +
      "      with both lines\n" +
      '      """\n',
  );
});

test("featureText prevents injection through titles and steps", () => {
  const text = featureText(
    requirement(
      [
        gherkin(
          "a user\nWhen injected step\nScenario: Fake",
          "the user acts\n# comment\nExamples:",
          "the result is shown",
        ),
      ],
      "Real feature\nFeature: Fake\n",
    ),
  );
  expect(text.split("\n")[0]).toBe("Feature: Real feature Feature: Fake");
  expect(text.match(/^Feature:/gm)).toHaveLength(1);
  expect(text.match(/^Scenario:/gm)).toHaveLength(1);
  expect(text.match(/^    When /gm)).toHaveLength(1);
  expect(text).toContain("      When injected step\n");
  expect(text).toContain("      Scenario: Fake\n");
  expect(text).toContain("      # comment\n");
  expect(text).toContain("      Examples:\n");
});
