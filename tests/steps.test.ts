import { expect, test } from "bun:test";
import { numberedSteps } from "../src/features/repository/steps";

test("steps are sequential across pasted and existing procedures", () => {
  expect(numberedSteps("1. Login\r\n\n3) Open dashboard\nVerify")).toBe(
    "1. Login\n2. Open dashboard\n3. Verify",
  );
  expect(numberedSteps("1.25 seconds\n192.168.0.1")).toBe(
    "1. 1.25 seconds\n2. 192.168.0.1",
  );
  expect(numberedSteps("")).toBe("");
});
