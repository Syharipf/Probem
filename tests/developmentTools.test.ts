import { expect, test } from "bun:test";
import {
  regressionCases,
  scenarioTests,
  suiteCases,
  type ScenarioTestDraft,
} from "../src/features/repository/developmentTools";
import {
  datasetWarnings,
  splitRefs,
  validEnvNames,
  validateEntry,
} from "../src/features/repository/catalog";
import type { Attempt, Case, Criterion, Requirement } from "../src/workspace";

const testCase = (id: number, overrides: Partial<Case> = {}): Case => ({
  id,
  title: `Case ${id}`,
  req: 1,
  expected: "Works",
  gate: "G1",
  key: `K${id}`,
  ...overrides,
});

const requirement = (id: number, overrides: Partial<Requirement> = {}): Requirement => ({
  id,
  title: `Requirement ${id}`,
  description: "",
  kind: "Functional",
  priority: "High",
  module: "Core",
  category: "Functional",
  feature: "",
  sourceType: "Manual",
  tags: [],
  dependencies: [],
  source: "",
  assignee: "",
  status: "Approved",
  attachments: [],
  ...overrides,
});

const criterion = (overrides: Partial<Criterion> = {}): Criterion => ({
  id: 1,
  format: "Text",
  text: "Account is created",
  given: "A <role> user",
  when: "The user submits <email>",
  then: "The account exists",
  ...overrides,
});

test("suiteCases preserves explicit case order when no tags or changed-only filter is set", () => {
  const cases = [testCase(1), testCase(2), testCase(3)];
  const row = { cases: "3, 1", filterTags: "", changedOnly: "false", orderBy: "Priority" };
  expect(suiteCases(row, cases, []).map((c) => c.id)).toEqual([3, 1]);
});

test("suiteCases filters tags case-insensitively and sorts by priority, estimate, then ID", () => {
  const row = { cases: "", filterTags: " SmOkE , api ", changedOnly: "false", orderBy: "Priority" };
  const cases = [
    testCase(1, { tags: ["smoke", "api"], priority: "Low", estimateMinutes: 1 }),
    testCase(2, { tags: ["SMOKE", "API"], priority: "Critical", estimateMinutes: 8 }),
    testCase(3, { tags: ["smoke", "api"], priority: "Critical", estimateMinutes: 3 }),
    testCase(4, { tags: ["smoke"], priority: "Critical" }),
    testCase(5, { tags: ["api"], priority: "Critical" }),
  ];
  expect(suiteCases(row, cases, []).map((c) => c.id)).toEqual([2, 3, 1]);

  const byEstimate = suiteCases({ ...row, orderBy: "Estimate" }, cases, []);
  expect(byEstimate.map((c) => c.id)).toEqual([1, 3, 2]);
});

test("suiteCases changedOnly selects regression cases and combines with tags and ordering", () => {
  const regression = [
    testCase(4, { tags: ["regression"], priority: "Medium", estimateMinutes: 1 }),
    testCase(2, { tags: ["regression"], priority: "High", estimateMinutes: 5 }),
    testCase(1, { tags: ["other"], priority: "Critical" }),
  ];
  const cases = [testCase(3, { tags: ["regression"], priority: "Critical" })];

  expect(
    suiteCases({ filterTags: "regression", changedOnly: "true", orderBy: "Priority" }, cases, regression)
      .map((c) => c.id),
  ).toEqual([2, 4]);
  expect(
    suiteCases({ filterTags: "regression", changedOnly: "true", orderBy: "Estimate" }, cases, regression)
      .map((c) => c.id),
  ).toEqual([4, 2]);
});

test("regressionCases includes needs-retest and cases changed after their latest attempt", () => {
  const cases = [
    testCase(1, { req: 1 }),
    testCase(2, { req: 2 }),
    testCase(3, { needsRetest: true }),
    testCase(4, { req: 2 }),
  ];
  const requirements = [
    requirement(1, {
      history: [
        { at: "2026-01-01T00:00:00Z", actor: "a", version: 1, changes: { title: "initial" } },
        { at: "2026-01-02T00:00:00Z", actor: "a", version: 2, changes: { description: "changed" } },
      ],
    }),
    requirement(2, {
      history: [
        { at: "2026-01-01T00:00:00Z", actor: "a", version: 1, changes: { title: "initial" } },
        { at: "2026-01-05T00:00:00Z", actor: "a", version: 2, changes: { status: "Approved" } },
      ],
    }),
  ];
  const attempts: Attempt[] = [
    { id: 1, case: 1, status: "Pass", evidence: "", attachments: [], samples: [], at: "2026-01-01T00:00:00Z", source: "manual" },
    { id: 2, case: 2, status: "Pass", evidence: "", attachments: [], samples: [], at: "2026-01-03T00:00:00Z", source: "manual" },
    { id: 3, case: 3, status: "Pass", evidence: "", attachments: [], samples: [], at: "2026-01-03T00:00:00Z", source: "manual" },
  ];
  expect(regressionCases(cases, requirements, attempts).map((c) => c.id)).toEqual([1, 3]);
});

test("scenarioTests expands each example row and fills placeholders by header", () => {
  const drafts: ScenarioTestDraft[] = scenarioTests(
    "Login",
    criterion({
      format: "Gherkin",
      examples: [
        ["role", "email"],
        ["admin", "a@example.com"],
        ["guest", "g@example.com"],
      ],
      then: "Welcome <role>",
    }),
  );

  expect(drafts).toHaveLength(2);
  expect(drafts[0]).toMatchObject({
    title: "Login · Example 1",
    preconditions: "A admin user",
    steps: "The user submits a@example.com",
    expected: "Welcome admin",
  });
  expect(drafts[1]).toMatchObject({
    title: "Login · Example 2",
    preconditions: "A guest user",
    steps: "The user submits g@example.com",
    expected: "Welcome guest",
  });
  expect(drafts[0].id).not.toBe(drafts[1].id);
});

test("scenarioTests keeps unknown placeholders, uses criterion text for Text format, and falls back to one draft", () => {
  const drafts = scenarioTests(
    "Password policy",
    criterion({
      format: "Text",
      examples: [["role"], ["<missing>"]],
      text: "Password for <role> meets rules",
    }),
  );
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    title: "Password policy",
    preconditions: "A <missing> user",
    expected: "Password for <missing> meets rules",
  });

  const noExamples = scenarioTests("Plain", criterion({ format: "Text", text: "Expected <kept>" }));
  expect(noExamples).toHaveLength(1);
  expect(noExamples[0]).toMatchObject({
    title: "Plain",
    preconditions: "A <role> user",
    expected: "Expected <kept>",
  });
});

test("datasetWarnings flags literal credentials but allows environment references and redaction", () => {
  for (const line of [
    "password: hunter2",
    "Token = abc123",
    "api-key: live-key",
    '- "client_secret": s3cr3t',
    "PASSWD=v",
  ]) {
    expect(datasetWarnings({ title: "Fixture", notes: line }).assignments).toBe(true);
  }
  for (const line of [
    "password: ${DB_PASSWORD}",
    "token=$API_TOKEN",
    "api_key: env.API_KEY",
    "secret: process.env.CLIENT_SECRET",
    "password: [redacted]",
    "pwd: <redacted>",
  ]) {
    expect(datasetWarnings({ title: "Fixture", notes: line }).assignments).toBe(false);
  }
});

test("datasetWarnings ignores reserved emails and flags possible PII", () => {
  expect(datasetWarnings({ title: "Data", notes: "owner: qa@example.com" }).possiblePii).toBe(false);
  expect(datasetWarnings({ title: "Data", notes: "owner: qa@mail.test" }).possiblePii).toBe(false);
  expect(datasetWarnings({ title: "Data", notes: "owner: qa@real-domain.com" }).possiblePii).toBe(true);
  expect(datasetWarnings({ title: "Data", notes: "ID 1234567890123456" }).possiblePii).toBe(true);
  expect(datasetWarnings({ title: "Data", notes: "Phone +62 812-3456-7890" }).possiblePii).toBe(true);
});

test("dataset validation separates environment variable names from secret assignments", () => {
  const spec = { section: "datasets", noun: "dataset", title: "Dataset name", notes: "Setup", description: "" };
  const base = { title: "Accounts", notes: "Seeded users", secretEnv: "DB_PASSWORD, API_TOKEN" };

  expect(splitRefs(base.secretEnv)).toEqual(["DB_PASSWORD", "API_TOKEN"]);
  expect(validEnvNames(base.secretEnv)).toBe(true);
  expect(validEnvNames("DB_PASSWORD, 1BAD, not-valid")).toBe(false);
  expect(validateEntry(spec, base, true)).toBeUndefined();

  expect(validateEntry(spec, { ...base, notes: "password: ${DB_PASSWORD}" }, true)).toBeUndefined();
  expect(validateEntry(spec, { ...base, notes: "password: hunter2" }, true)).toBe(
    "Replace the secret value with an environment variable reference.",
  );
  expect(validateEntry(spec, { ...base, secretEnv: "DB_PASSWORD, bad-name" }, true)).toBe(
    "Enter environment variable names only, separated by commas.",
  );
});
