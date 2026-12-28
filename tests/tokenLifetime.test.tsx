import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectToken, tokenMinutes } from "../src/features/McpSetup";

test("MCP and CI default to one day without issuing a token", () => {
  for (const ci of [false, true]) {
    const html = renderToStaticMarkup(<ProjectToken ci={ci} write={ci} pending={false}
      setPending={() => {}} file={async () => { throw new Error("Unexpected token request"); }} />);
    expect(html).toContain(">1 day</span>");
    expect(html).not.toContain("Amount");
  }
});

test("token lifetimes use fixed day counts and reject unknown presets", () => {
  for (const [label, days] of Object.entries({
    "1 day": 1, "1 week": 7, "1 month": 30, "3 months": 90, "6 months": 180, "1 year": 365,
  })) expect(tokenMinutes(label, "", "")).toBe(days * 1440);
  expect(tokenMinutes("Permanent", "", "")).toBeUndefined();
});

test("custom durations accept whole units from one minute through 365 days", () => {
  for (const [unit, scale] of Object.entries({ Minutes: 1, Hours: 60, Days: 1440 })) {
    const max = 525600 / scale;
    expect(tokenMinutes("Custom", "1", unit)).toBe(scale);
    expect(tokenMinutes("Custom", String(max), unit)).toBe(525600);
    for (const invalid of ["", "0", "-1", "1.5", "1e2", " ", String(max + 1)])
      expect(tokenMinutes("Custom", invalid, unit)).toBeUndefined();
  }
  expect(tokenMinutes("Custom", "1", "Years")).toBeUndefined();
});

function tokenPanel(ownerRole: string, role: string, write: boolean, ci = false) {
  return renderToStaticMarkup(<ProjectToken ownerRole={ownerRole} ci={ci} write={ci}
    current={ci ? undefined : { role, write, expiresAt: 2000000000 }}
    pending={false} setPending={() => {}} file={async () => { throw new Error("Unexpected request"); }} />);
}

test("MCP shows the retained role separately from the new owner session", () => {
  const html = tokenPanel("owner", "viewer", true);
  expect(html).toContain("MCP role · Viewer · Read only (write token)");
  expect(html).toContain("Apply current role to MCP");
  expect(html).toContain("allows this token to write");
  expect(html).toContain("Replace read-only token");
  expect(html).not.toContain("Reveal token");
  expect(tokenPanel("developer", "developer", true)).not.toContain("Apply current role");
});

test("an owner role never upgrades read-only MCP tokens or enables CI issuance in a selected role", () => {
  const html = tokenPanel("owner", "tester", false);
  expect(html).toContain("MCP role · Tester · Read-only token");
  expect(html).not.toContain("allows this token to write");
  const ci = tokenPanel("tester", "tester", true, true);
  expect(ci).toMatch(/<button[^>]+disabled[^>]*>Issue write token/);
  expect(ci).not.toContain("MCP role");
});
