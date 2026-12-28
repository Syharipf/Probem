import { expect, test } from "bun:test";
import { executionReady } from "../src/features/stage";
import { previewWorkflow } from "../src/features/previewWorkflow";

function eventState() {
  return previewWorkflow([], []).read(undefined, {}).state;
}

function overrideState(expires = new Date(Date.now() + 60_000).toISOString()) {
  const state = eventState();
  state.ready = false;
  state.build = "build-7";
  state.revision = 12;
  state.readinessOverride = {
    build: "build-7",
    revision: 12,
    expires,
    actor: "lead",
    reason: "Hotfix window",
  };
  return state;
}

test("Execution is ready after normal readiness or with a matching unexpired override", () => {
  const ready = eventState();
  expect(executionReady(ready)).toBe(false);
  ready.ready = true;
  expect(executionReady(ready)).toBe(true);

  expect(executionReady(overrideState())).toBe(true);
});

test("Execution rejects expired or stale readiness overrides", () => {
  expect(executionReady(overrideState(new Date(Date.now() - 60_000).toISOString()))).toBe(false);

  const staleBuild = overrideState();
  staleBuild.readinessOverride!.build = "build-6";
  expect(executionReady(staleBuild)).toBe(false);

  const staleRevision = overrideState();
  staleRevision.readinessOverride!.revision = 11;
  expect(executionReady(staleRevision)).toBe(false);
});
