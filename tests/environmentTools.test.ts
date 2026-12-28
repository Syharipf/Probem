import { expect, test } from "bun:test";
import { dotenvTemplate, likelySecret, localHttpDraft, missingVariables, versionMatches } from "../src/features/environment/tools";

test("dotenvTemplate keeps env names and excludes synthetic values", () => {
  const rows = [
    { title: "DATABASE_URL", value: "postgres://synthetic-user:synthetic-password@db.invalid/app" },
    { title: "not an env name", value: "${API_TOKEN}" },
    { title: "OPTIONAL_FLAG", value: "synthetic-non-secret-value" },
  ];

  const template = dotenvTemplate(rows);

  expect(template).toBe("API_TOKEN=\nDATABASE_URL=\nOPTIONAL_FLAG=\n");
  expect(template).not.toContain("synthetic-password");
  expect(template).not.toContain("synthetic-non-secret-value");
});

test("missingVariables compares sorted environment names", () => {
  const rows = [
    { environment: "staging", title: "SHARED_FLAG", value: "" },
    { environment: "staging", title: "Z_STAGING", value: "" },
    { environment: "staging", title: "A_STAGING", value: "" },
    { environment: "production", title: "SHARED_FLAG", value: "" },
    { environment: "production", title: "PROD_ONLY", value: "" },
  ];

  expect(missingVariables(rows, "staging", "production")).toEqual({
    onlyLeft: ["A_STAGING", "Z_STAGING"],
    onlyRight: ["PROD_ONLY"],
  });
});

test("localHttpDraft allows only bare loopback HTTP targets", () => {
  expect(localHttpDraft("http://localhost:3000")).toBe(true);
  expect(localHttpDraft("http://127.0.0.1:8080")).toBe(true);
  expect(localHttpDraft("http://[::1]:5173")).toBe(true);
  expect(localHttpDraft("https://localhost:3000", true)).toBe(true);

  expect(localHttpDraft("")).toBe(false);
  expect(localHttpDraft("https://localhost:3000")).toBe(false);
  expect(localHttpDraft("http://example.invalid:3000")).toBe(false);
  expect(localHttpDraft("http://127.example.invalid:3000")).toBe(false);
  expect(localHttpDraft("http://user:pass@localhost:3000")).toBe(false);
  expect(localHttpDraft("http://localhost:3000/path?query=1")).toBe(false);
  expect(localHttpDraft("http://localhost:3000/#fragment")).toBe(false);
  expect(localHttpDraft("http://localhost:0")).toBe(false);
});

test("likelySecret flags plain credentials and accepts variable references", () => {
  expect(likelySecret({ title: "API_PASSWORD", value: "fixture", notes: "" })).toBe(true);
  expect(likelySecret({ title: "API_PASSWORD", value: "env.FIXTURE_PASSWORD", notes: "" })).toBe(false);
  expect(likelySecret({ title: "TEST_SETTING", value: "source", notes: "token = sample" })).toBe(true);
});

test("versionMatches evaluates exact, comparison, tilde, and caret ranges", () => {
  expect(versionMatches("1.2.3", "1.2.3")).toBe(true);
  expect(versionMatches("1.2.3", ">=1.2.0")).toBe(true);
  expect(versionMatches("1.2.3", ">1.2.3")).toBe(false);
  expect(versionMatches("1.2.3", "<=1.2.3")).toBe(true);
  expect(versionMatches("1.2.3", "<1.2.3")).toBe(false);

  expect(versionMatches("1.2.3", "~1.2.0")).toBe(true);
  expect(versionMatches("1.2.3", "~1.1.9")).toBe(false);
  expect(versionMatches("1.2.3", "^1.0.0")).toBe(true);
  expect(versionMatches("1.2.3", "^2.0.0")).toBe(false);
  expect(versionMatches("0.2.4", "^0.2.3")).toBe(true);
  expect(versionMatches("0.3.0", "^0.2.3")).toBe(false);

  expect(versionMatches("1.2.3", "latest")).toBeUndefined();
  expect(versionMatches("1.2", ">=1.2.3")).toBe(false);
});
