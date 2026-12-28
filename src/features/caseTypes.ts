import type { Attempt, Case } from "../workspace";

// Old latency cases were always release-gating cases.
export function releaseRole(test: Case) {
  return test.gate === "optional" ? "optional" : "mandatory";
}
export function isPerformance(test: Case) {
  return test.testType === "performance" || test.gate === "latency";
}
export function isCaseReady(test: Case) {
  return !test.review || test.review === "Ready";
}
export function matchesCaseVersion(test: Case, attempt: Attempt) {
  return (test.version ?? 1) === (attempt.caseVersion ?? 1);
}
