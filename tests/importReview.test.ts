import { expect, test } from "bun:test";
import { reviewImport } from "../src/features/requirements/importReview";
import { fields } from "../src/features/requirements/model";

test("import preview only submits new and changed rows, skips every duplicate ID", () => {
  const items = [1, 2, 3, 4].map((id) => ({
    ...fields(),
    id,
    title: "Login",
    module: "Auth",
    archived: id === 4,
  }));
  const result = reviewImport([
    { title: "New" },
    { id: 1, title: "Changed" },
    { id: 2, title: "Login" },
    { id: 3, title: "First" },
    { id: 3, title: "Second" },
    { id: 4, title: "Archived" },
    { id: 5, title: "Missing" },
  ], items, 7);
  expect(result.items).toEqual([{ title: "New" }, { id: 1, title: "Changed" }]);
  expect(result.preview[1].changed).toEqual(["title · Login → Changed"]);
  expect(result.created).toBe(1);
  expect(result.version).toBe(7);
});
