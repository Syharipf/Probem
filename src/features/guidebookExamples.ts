export const guidebookExamples: Record<string, string> = {
  Overview:
    "Checkout project · build 1.8.0-rc2 · 3 failed cases · 2 open High risks.",
  "Analysis/Requirements":
    "As a customer, I want to save my primary address so my next checkout is faster.",
  "Analysis/Requirements/Details":
    "REQ-024 · Module: Checkout · Priority: High · Source: payment specification v2.",
  "Analysis/Requirements/Acceptance Criteria":
    "Given the cart contains items\nWhen the customer saves a valid address\nThen the address appears as the primary option.",
  "Analysis/Requirements/Risks":
    "Risk: payment timeout on submit · likelihood 4 × impact 5 = Critical (20) · mitigation: idempotency key and retry testing.",
  "Analysis/Requirements/Testability":
    "Pass: success is visible · Blocked: sandbox account unavailable · note: request a QA account by May 12.",
  "Analysis/Requirements/Clarifications":
    "Question: can the primary address be deleted while an order is active? · Status: Open · Blocks testing: yes.",
  "Analysis/Risk Register":
    "Show the Critical risk for REQ-024, assign it to the QA Lead, then record a mitigation and due date.",
  "Analysis/Open Questions":
    "Group unanswered blocking questions by owner; request a decision before the test plan is frozen.",
  "Analysis/Traceability":
    "REQ-024 → AC-02 → TC-118 → Run build 1.8.0-rc2 → Evidence EV-44 → Defect BUG-19.",
  "Planning/Test Plan":
    "Release goal: checkout continues to work in build 1.8.0-rc2; deliverables: regression results, defects, and release decision.",
  "Planning/Test Plan/Scope & Objectives":
    "In scope: save an address, calculate the total, and pay; out of scope: product catalog management.",
  "Planning/Test Plan/Resources & Estimation":
    "2 testers × 3 days; 1 QA Lead × 0.5 day for review; reserve 1 day for retesting.",
  "Planning/Test Plan/Schedule & Milestones":
    "May 12: test data ready · May 14: regression complete · May 15: retest and release review.",
  "Planning/Test Plan/Deliverables":
    "Before sign-off: coverage matrix, target-build run results, known issues, and release report.",
  "Planning/Test Strategy":
    "Run a smoke test for each checkout change, regression testing before release, and security testing in Staging.",
  "Planning/Test Strategy/Test Types":
    "REQ-024: Functional and Regression are mandatory; run Performance tests against the payment endpoint.",
  "Planning/Test Strategy/Test Techniques":
    "For item counts from 1–100, test boundary values 0, 1, 100, and 101, plus valid and invalid partitions.",
  "Planning/Test Strategy/Quality Characteristics":
    "Usability target: checkout can be completed without help; performance target: p95 below 300 ms.",
  "Planning/Risk Mitigation":
    "Timeout risk: add retry tests in Staging, owner Sari, due May 14, then measure the residual score.",
  "Planning/Entry & Exit Criteria":
    "Entry: target build and data are available. Exit: all mandatory tests are complete and no open Critical risk lacks a decision.",
  "Development/Test Repository":
    "Save the Checkout scenario and test case TC-118, then group them in the Release smoke suite.",
  "Development/Test Repository/Scenarios":
    "Scenario: the customer saves an address, returns to checkout, then selects that address.",
  "Development/Test Repository/Test Cases":
    "TC-118 · Priority: High · Preconditions: active account · Step: save an address · Expected: the address is saved and displayed.",
  "Development/Test Repository/Test Suites":
    "The Release smoke suite contains TC-118, TC-121, and TC-130; run them in order on the target build.",
  "Development/Test Data":
    "The checkout-staging dataset uses a synthetic address and the env.CHECKOUT_TEST_TOKEN reference; do not store the token value.",
  "Development/Automation Scripts":
    "The `checkout.save-address` mapping key links the Playwright script to TC-118.",
  "Development/Coverage":
    "Build 1.8.0-rc2: REQ-024 has acceptance criteria and test cases, but one criterion has no passing result.",
  "Environment/Environments":
    "Use Staging for the payment API and Local for UI testing; do not change the Production target.",
  "Environment/Environments/Configuration":
    "Staging · build 1.8.0-rc2 · reset procedure: clear the test cart and reseed the sandbox account.",
  "Environment/Environments/Variables":
    "The CHECKOUT_TEST_TOKEN variable uses the `env.CHECKOUT_TEST_TOKEN` reference, not a secret value.",
  "Environment/Environments/Endpoints":
    "Checkout API · http://127.0.0.1:4100/health · local health check expects HTTP 200.",
  "Environment/Environments/Dependencies":
    "Redis 7.x · status: Blocked · verification: check the connection and prepare an in-memory fallback for the local suite.",
  "Environment/Devices & Browsers":
    "Android 14 · Chrome · viewport 412 × 915 · environment: Staging.",
  "Environment/Project Tools":
    "Playwright runner · image pinned · setup verified in the Staging environment.",
  "Environment/Readiness":
    "Build matches, endpoint health check passes, sandbox account is available, data is reset, and the runner adapter is connected.",
  "Execution/Test Runs":
    "Run RUN-42 uses build 1.8.0-rc2; TC-118 is assigned to Dita and each step result is recorded.",
  "Execution/Manual Testing":
    "Run TC-118 in Staging on Android Chrome; record Pass when the address is saved and remains visible.",
  "Execution/Project Scripts":
    "The `test:e2e` script runs in the QA repository; the terminal reports exit code 0 before the timeout.",
  "Execution/UI Automation":
    "Choose Playwright to import browser results or run a suite with a pinned runner image.",
  "Execution/UI Automation/Playwright":
    "The `playwright-report.json` report maps `checkout.save-address` to TC-118; one failed test appears in Evidence.",
  "Execution/UI Automation/Cypress":
    "The JUnit report `checkout.cy.ts / saves address` is mapped to TC-118 before import.",
  "Execution/UI Automation/Selenium":
    "JUnit `CheckoutSuite / saveAddress` is mapped to TC-118; review unmatched entries before import.",
  "Execution/API Testing":
    "Use HTTP Client for direct requests, Newman for Postman reports, or Manual API for results recorded outside the app.",
  "Execution/API Testing/HTTP Client":
    "GET http://127.0.0.1:4100/health · expected status 200 · actual result 200 · record as Pass.",
  "Execution/API Testing/Newman":
    "Newman JSON report for the `Checkout smoke` collection with mapping key `checkout.save-address`.",
  "Execution/API Testing/Manual API":
    "PATCH /addresses/primary · expected 200 · actual 200 · response body contains `primary: true`.",
  "Execution/Performance Testing":
    "Compare load results against the 300 ms p95 target and pass criteria on the same build.",
  "Execution/Performance Testing/JMeter":
    "JTL records 20 checkout samples; p95 is 280 ms with no errors, then the report is imported into the Performance case.",
  "Execution/Performance Testing/k6":
    "k6 summary: 60 requests, checks passed, p95 280 ms, thresholds met.",
  "Execution/Security Testing":
    "Record authorization tests in Staging, import an approved ZAP report, then triage each alert.",
  "Execution/Security Testing/Manual security":
    "A customer account must not open another account's order; evidence: the request is denied and no data is exposed.",
  "Execution/Security Testing/OWASP ZAP":
    "Import an approved Staging scan JSON report; triage Medium alerts before evaluating the gate.",
  "Execution/Accessibility Testing":
    "Combine manual keyboard checks with Lighthouse and axe-core results; follow up on findings that did not pass.",
  "Execution/Accessibility Testing/Manual accessibility":
    "Navigate checkout with Tab, Shift+Tab, Enter, and Escape only; confirm focus is visible and follows a logical order.",
  "Execution/Accessibility Testing/Lighthouse":
    "Import an LHR JSON report with an accessibility category; review the automated audit as one piece of evidence.",
  "Execution/Accessibility Testing/axe-core":
    "Import `axe.run` results; triage the `button-name` violation and verify it again.",
  "Execution/Compatibility Testing":
    "Run TC-118 on Android Chrome and Windows Edge; compare device results for build 1.8.0-rc2.",
  "Execution/Defects":
    "BUG-19 · Severity: Major · build 1.8.0-rc2 · Ready for retest after the primary-address fix.",
  "Execution/Evidence":
    "EV-44 links to RUN-42 and includes the previous failed result and a redacted screenshot attachment.",
  "Closure/Metrics & Analytics":
    "Build 1.8.0-rc2: 72 of 80 mandatory cases passed; open the failures list to choose cases for retesting.",
  "Closure/Quality Gates":
    "The performance gate failed because p95 of 340 ms exceeds the 300 ms threshold; open the related JMeter result.",
  "Closure/Release Decision":
    "Conditional: accept the Minor risk through May 20, assign Dita as owner, and schedule a retest after the fix.",
  "Closure/Reports":
    "Freeze the `Checkout RC2` snapshot, review text redactions, then export HTML for the release notes.",
  "Closure/Lessons Learned":
    "Lesson: data seeding is unstable; action: add a fixture reset, assign QA as owner, and verify in the next sprint.",
  "Closure/Archive":
    "Verify the `checkout-2026-05-12` backup, review the preview, then restore only after choosing the correct copy.",
  "Assurance Case":
    "Release claim: checkout is safe for build 1.8.0-rc2; each argument branch must be supported by current evidence.",
  "Assurance Case/Overview":
    "The Checkout case has 1 Stale gap and 2 Supported branches; review the gap before the release review.",
  "Assurance Case/Editor":
    "Goal G1 is supported by Strategy S1; S1 links Goal G2, and Solution Sn1 contains the TC-118 result.",
  "Assurance Case/Evidence Links":
    "Solution Sn1 links to attempt RUN-42; open the source to confirm the build and status are still current.",
  "Assurance Case/Gaps":
    "Gap: Goal G2 is Undeveloped because there is no test result for the retry condition; create a test case and link evidence.",
  "Assurance Case/Review":
    "The QA Lead approves the Supported branch; accepted gaps need a reason and expiry date.",
  "Assurance Case/Templates":
    "Start a draft from REQ-024's acceptance criteria, then review the claims and link new evidence before requesting review.",
  "Assurance Case/Snapshots":
    "The `RC2 review` snapshot freezes build 1.8.0-rc2; compare it with the RC1 snapshot to find new gaps.",
  "Project Settings":
    "Confirm repositories, CI workflows, and project access are ready before testing begins.",
  "Project Settings/Repositories":
    "Link `/work/checkout-qa` as the dedicated QA repository, then select the Checkout component.",
  "Project Settings/CI Workflows":
    "Check the branch and commit before exporting the workflow manifest.",
  "Tools & Integrations":
    "Pin the approved Playwright runner, check its connection, then run the test suite from Execution.",
  "Project Settings/MCP":
    "Enable only the required read tools; store the MCP token in the keyring and limit permissions per project.",
  "Project Settings/Workflow":
    "Review the requirement transition from In Review → Approved and retest rules before the team changes statuses.",
  "Project Settings/My Access":
    "The QA account has the Tester role; the QA Lead delegation is active through May 30 for the release review.",
};
