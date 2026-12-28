import { expect, test } from "bun:test";
import { similarTitles } from "../src/features/requirements/similar";
import { fields } from "../src/features/requirements/model";

test("similar titles rank exact matches first and ignore empty punctuation", () => {
  const items = ["Checkout total", "Checkout totals", "Sign in"].map((title, id) => ({
    ...fields(), title, id: id + 1,
  }));
  expect(similarTitles(items, "checkout TOTALS!").map(({item}) => item.id)).toEqual([2, 1]);
  expect(similarTitles(items, "!!!")).toEqual([]);
});
