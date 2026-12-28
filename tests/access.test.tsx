import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Access } from "../src/features/access/Access";
import {
  delegationAt,
  parseAccess,
  temporaryAccess,
} from "../src/features/access/accessModel";
import type { StageProps } from "../src/features/stage";

test("parses effective grants and backend denial reasons", () => {
  const grant = parseAccess({
    username: "sari",
    roles: ["tester", "developer"],
    project: "Checkout",
    channel: "web",
    delegatedUntil: 1_800_000_000,
    permissions: [
      { action: "run.create", label: "Start a test run", allowed: true },
      {
        action: "release.sign",
        label: "Sign a release",
        allowed: false,
        reason: "Only a QA Lead can sign releases on web.",
      },
    ],
  });
  expect(grant.roles).toEqual(["tester", "developer"]);
  expect(grant.permissions[1]).toEqual({
    action: "release.sign",
    label: "Sign a release",
    allowed: false,
    reason: "Only a QA Lead can sign releases on web.",
  });
  expect(grant.delegatedUntil).toBe(1_800_000_000);
});

test("rejects an access response without permissions", () => {
  expect(() =>
    parseAccess({
      username: "sari",
      roles: ["tester"],
      project: "Checkout",
      channel: "desktop",
    }),
  ).toThrow("permissions");
});

test("reads delegation expiry from seconds or milliseconds", () => {
  expect(delegationAt(null).state).toBe("none");
  expect(delegationAt(1_800_000_000, 1_700_000_000_000).state).toBe("active");
  expect(delegationAt(1_800_000_000_000, 1_900_000_000_000).state).toBe(
    "expired",
  );
});

test("temporary mode labels sample grants and denial reasons", () => {
  const grant = temporaryAccess();
  expect(grant.username).toBe("Personal");
  expect(grant.channel).toBe("desktop");
  expect(grant.permissions.some((item) => !item.allowed && item.reason)).toBe(
    true,
  );
});

test("My Access renders mock mode explicitly", () => {
  const props: StageProps = {
    role: "personal",
    w: {} as StageProps["w"],
    busy: false,
    temporary: true,
    guarded: false,
    page: "My Access",
    projectKey: "Demo project",
    act: async () => false,
    go: () => {},
    writing: () => {},
  };
  const html = renderToStaticMarkup(<Access {...props} />);
  expect(html).toContain("My Access");
  expect(html).toContain("Akses Saya");
  expect(html).toContain("Demo project");
  expect(html).toContain("Mock mode");
  expect(html).toContain("not read from the server");
  expect(html).toContain("Denied operations");
  expect(html).toContain("Temporary workspaces are not shared");
});
