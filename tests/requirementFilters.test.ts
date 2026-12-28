import { expect, test } from "bun:test";
import { fields } from "../src/features/requirements/model";
import { temporaryStore } from "../src/features/requirements/store";
import {
  coverageIndex,
  emptyFilters,
  filterRows,
  parseSavedFilters,
} from "../src/features/requirements/filters";

test("coverage includes legacy text and excludes defects from earlier revisions", () => {
  const items = [
    { ...fields(), id: 1, acceptance: "Visible", title: "Checkout" },
    { ...fields(), id: 2, module: "Cart", title: "Buy", tags: ["shop"] },
    { ...fields(), id: 3, title: "Removed", archived: true },
  ];
  const defect = {
    id: 1,
    case: 2,
    title: "Wrong total",
    attempt: 1,
    status: "open",
  };
  const index = coverageIndex({
    items,
    revision: 2,
    attempts: [],
    cases: [
      {
        id: 2,
        req: 1,
        title: "Test",
        key: "key",
        expected: "OK",
        gate: "mandatory",
      },
    ],
    defects: [defect, { ...defect, revision: 1, id: 2 }],
  });
  expect(index.get(1)).toEqual({ criteria: 1, cases: 1, defects: 1 });
  for (const coverage of [
    "Missing either",
    "No test cases",
    "No acceptance criteria",
  ]) {
    expect(filterRows(items, { ...emptyFilters, coverage }, index)).toEqual([
      items[1],
    ]);
  }
  const filters = { ...emptyFilters, query: "bu", module: "Cart", tag: "shop" };
  const saved = parseSavedFilters(
    JSON.stringify([{ name: "Mine", filters }, {}, null]),
  );
  expect(saved).toHaveLength(1);
  expect(filterRows(items, saved[0].filters, index)).toEqual([items[1]]);
  expect(filterRows(items, { ...filters, feature: "Other" }, index)).toEqual(
    [],
  );
});

test("bulk tag operations preserve other tags and reject invalid batches atomically", async () => {
  const store = temporaryStore();
  await store.save({ ...fields(), title: "Checkout", tags: ["shop"] });
  await store.save({
    ...fields(),
    title: "Payment",
    tags: Array.from({ length: 50 }, (_, i) => String(i)),
  });
  await expect(store.bulk([1, 2], { addTag: "smoke" })).rejects.toThrow();
  expect((await store.read()).items[0].tags).toEqual(["shop"]);
  await store.bulk([1, 2], {
    module: "Cart",
    feature: "Orders",
    assignee: "Ayu",
    removeTag: "49",
  });
  await store.bulk([1, 2], { addTag: "SHOP" });
  const [first, second] = (await store.read()).items;
  expect(first.tags).toEqual(["shop"]);
  expect(second.tags).toContain("SHOP");
  expect(second.tags).not.toContain("49");
  expect(first.assignee).toBe("Ayu");
  expect(second.module).toBe("Cart");
  expect(first.feature).toBe("Orders");
});
