import type { GuidebookEntry } from "./Guidebook";
import { closureGuidebook } from "./menuGuidebook.closure";
import { assuranceGuidebook } from "./menuGuidebook.assurance";
import { settingsGuidebook } from "./menuGuidebook.settings";
import { guidebookExamples } from "./guidebookExamples";

const baseMenuGuidebook: GuidebookEntry[] = [
  {
    id: "Overview",
    group: "Overview",
    title: "Overview",
    path: "Overview",
    purpose:
      "Summarizes active project progress, recent results, and items that need attention.",
    steps: [
      "Select a project in the sidebar or open a project folder with Open local folder.",
      "Review the requirement summary, test evidence, recent results, and Needs attention section.",
      "Select an item that needs attention to open its page.",
    ],
  },
  {
    id: "Analysis/Requirements",
    group: "Analysis",
    title: "Requirements",
    path: "Analysis/Requirements",
    purpose:
      "Record and manage project requirements as the basis for analysis and testing.",
    steps: [
      "Select New requirement, enter a title, then select Create requirement.",
      "Open a requirement row to change its properties, status, priority, dependencies, and attachments.",
      "Use filters and search, or select multiple rows to make bulk changes.",
      "Open Details, Acceptance Criteria, Risks, Testability, or Clarifications for further analysis.",
    ],
  },
  {
    id: "Analysis/Requirements/Details",
    group: "Analysis",
    title: "Details",
    path: "Analysis/Requirements/Details",
    purpose:
      "Stores requirement details, including its description, properties, source, dependencies, and attachments.",
    steps: [
      "Open a requirement and update its title, description, status, priority, module, feature, or category.",
      "Add a source, tags, dependencies, or attachments when needed.",
      "Changes save automatically after a short pause; open Version history to review revisions.",
    ],
  },
  {
    id: "Analysis/Requirements/Acceptance Criteria",
    group: "Analysis",
    title: "Acceptance Criteria",
    path: "Analysis/Requirements/Acceptance Criteria",
    purpose:
      "Records verifiable acceptance criteria for the active requirement.",
    steps: [
      "Select the active requirement, then select Add criterion.",
      "Enter Plain text or Given / When / Then, then select Save criterion.",
      "Reorder criteria with the arrow buttons, or select Link or create test case to link a test case.",
      "Review each criterion's status from the latest results of its linked test cases.",
    ],
  },
  {
    id: "Analysis/Requirements/Risks",
    group: "Analysis",
    title: "Risks",
    path: "Analysis/Requirements/Risks",
    purpose:
      "Records risks for the active requirement, including scores, mitigations, and residual values.",
    steps: [
      "Select the active requirement, then select Add risk.",
      "Enter the title, likelihood, impact, cause, consequence, and mitigation.",
      "Select Save risk. The list sorts highest scores first, and the matrix can filter risks.",
      "Link related test cases and enter a residual value when mitigation effectiveness has been estimated.",
    ],
  },
  {
    id: "Analysis/Requirements/Testability",
    group: "Analysis",
    title: "Testability",
    path: "Analysis/Requirements/Testability",
    purpose:
      "Assesses whether a requirement is ready to test and records any blockers.",
    steps: [
      "Select the active requirement and review each readiness item.",
      "Select Pass, Blocked, or N/A. Add Review notes for Blocked and N/A items.",
      "Select Save review to save the assessment.",
    ],
  },
  {
    id: "Analysis/Requirements/Clarifications",
    group: "Analysis",
    title: "Clarifications",
    path: "Analysis/Requirements/Clarifications",
    purpose:
      "Records questions and decisions that affect requirement clarity.",
    steps: [
      "Select a requirement, then select Add question.",
      "Enter the question and answer, set the status to Open, Answered, or Resolved, and mark Blocks testing until resolved when needed.",
      "Select Save question. A Resolved question can be converted into an acceptance criterion.",
      "Use the discussion and answer owner fields to record the decision.",
    ],
  },
  {
    id: "Analysis/Risk Register",
    group: "Analysis",
    title: "Risk Register",
    path: "Analysis/Risk Register",
    purpose:
      "Summarizes risks from all active requirements in one list and matrix.",
    steps: [
      "Select a summary or matrix cell to filter risks.",
      "Select Add risk, then choose the target requirement before saving.",
      "Open a risk row to review its mitigation, edit or delete it, or change its status.",
      "Use Accept risk or Create risk from defect when your role and project data allow it.",
    ],
  },
  {
    id: "Analysis/Open Questions",
    group: "Analysis",
    title: "Open Questions",
    path: "Analysis/Open Questions",
    purpose:
      "Shows open questions from all active requirements so they can be tracked and resolved.",
    steps: [
      "Select the Unresolved, Blocking, Overdue blockers, or Resolved summary.",
      "Open a question row to review its context, answer, discussion, and available actions.",
      "Select Add question and confirm the target requirement before saving.",
      "Use Group by answer owner, Copy recap, or Export decisions to share decisions.",
    ],
  },
  {
    id: "Analysis/Traceability",
    group: "Analysis",
    title: "Traceability",
    path: "Analysis/Traceability",
    purpose:
      "Traces links between requirements, criteria, risks, questions, test cases, evidence, and defects.",
    steps: [
      "Search or filter requirements, execution results, or coverage gaps.",
      "Open a requirement row to review its criteria, risks, questions, test cases, evidence, and defects.",
      "Select Add test case or use the action on an uncovered acceptance criterion to create a linked test case.",
      "Use Compare previous revision, Export PDF, or Export XLSX to compare and export the matrix.",
    ],
  },
  {
    id: "Planning/Test Plan",
    group: "Planning",
    title: "Test Plan",
    path: "Planning/Test Plan",
    purpose:
      "Provides an entry point for test planning across scope, estimates, schedule, and test deliverables.",
    steps: [
      "Open Scope & Objectives to define goals, the target build, and requirements in scope.",
      "Complete Resources & Estimation, Schedule & Milestones, and Deliverables as needed for the release.",
      "Use Planning overview and Plan baseline to track completeness and approve the baseline.",
    ],
  },
  {
    id: "Planning/Test Plan/Scope & Objectives",
    group: "Planning",
    title: "Scope & Objectives",
    path: "Planning/Test Plan/Scope & Objectives",
    purpose:
      "Defines test objectives, scope boundaries, assumptions, and requirements included in release testing.",
    steps: [
      "Enter Test objectives, Plan summary & test basis, Target build, In scope, and Constraints & notes.",
      "Add measurable objectives linked to Exit criteria, exclusions with reasons, and assumption reviews.",
      "Select requirements under Requirements in scope; review any Not approved or Missing AC warnings.",
      "Select Save scope.",
    ],
  },
  {
    id: "Planning/Test Plan/Resources & Estimation",
    group: "Planning",
    title: "Resources & Estimation",
    path: "Planning/Test Plan/Resources & Estimation",
    purpose:
      "Estimates effort and allocates testing capacity to each work item.",
    steps: [
      "Select Add allocation, then enter Activity or resource, Owner or role, and Estimated hours.",
      "Enter Allocated hours, Allocation week, Weekly capacity, and Retest and Regression reserves when available.",
      "Use Use historical estimate, or enter Actual hours and Number of test cases to compare with the plan.",
      "Select Save allocation. The summary shows planned, allocated, actual, reserved, and shortfall values.",
    ],
  },
  {
    id: "Planning/Test Plan/Schedule & Milestones",
    group: "Planning",
    title: "Schedule & Milestones",
    path: "Planning/Test Plan/Schedule & Milestones",
    purpose:
      "Schedules testing activities and milestones with their dependencies and statuses.",
    steps: [
      "Select Add milestone, then enter Milestone, Start date, Due date, and Status.",
      "Set Dependent on and Planned effort, and enter Dependencies & completion conditions.",
      "If a date changes, enter Reason for date change before selecting Save milestone.",
    ],
  },
  {
    id: "Planning/Test Plan/Deliverables",
    group: "Planning",
    title: "Deliverables",
    path: "Planning/Test Plan/Deliverables",
    purpose:
      "Records test deliverables, recipients, acceptance status, and decision evidence.",
    steps: [
      "Select Add deliverable, then enter Deliverable, Owner, Due date, and Status.",
      "Complete Acceptance & communication. For Accepted items, include an Evidence or decision reference.",
      "For Rejected items, enter Revision / rejection notes; use Generate draft report if needed.",
      "Select Save deliverable.",
    ],
  },
  {
    id: "Planning/Test Strategy",
    group: "Planning",
    title: "Test Strategy",
    path: "Planning/Test Strategy",
    purpose:
      "Provides an entry point for test strategy through test types, design techniques, and quality characteristics.",
    steps: [
      "Open Test Types to select test types and levels.",
      "Complete Test Techniques and Quality Characteristics based on project risks and requirements.",
      "Use the suggested test types to add recommended coverage.",
    ],
  },
  {
    id: "Planning/Test Strategy/Test Types",
    group: "Planning",
    title: "Test Types",
    path: "Planning/Test Strategy/Test Types",
    purpose:
      "Defines test types and levels, along with the required approach, data, tools, and environment.",
    steps: [
      "Select Add test type, then choose a Test type and Test level.",
      "Enter Owner, Tools & environment, and Approach & data.",
      "Link test cases, requirements, and environments.",
      "Select Save test type.",
    ],
  },
  {
    id: "Planning/Test Strategy/Test Techniques",
    group: "Planning",
    title: "Test Techniques",
    path: "Planning/Test Strategy/Test Techniques",
    purpose:
      "Connects the test basis to test design techniques and measurable coverage targets.",
    steps: [
      "Select Add technique, then enter Technique, Test basis, How to apply, and Coverage target.",
      "Under Technique design, select a Linked requirement and enter Target test cases.",
      "For boundary/equivalence, decision table, state transition, or exploratory testing, complete the design and select Generate draft cases when relevant.",
      "Review the draft, select Save technique, then select Create linked test case after the design is saved.",
    ],
  },
  {
    id: "Planning/Test Strategy/Quality Characteristics",
    group: "Planning",
    title: "Quality Characteristics",
    path: "Planning/Test Strategy/Quality Characteristics",
    purpose:
      "Reviews the nine ISO/IEC 25010:2023 quality characteristics and defines measures or exclusion reasons.",
    steps: [
      "Open a characteristic row and set Decision to Include or Exclude.",
      "Enter a Rationale; for Include, provide a measurable Measure & threshold.",
      "Link non-functional requirements, test types, and test cases. Select Automatic measurement when using k6 or Lighthouse metrics.",
      "Select Save review.",
    ],
  },
  {
    id: "Planning/Risk Mitigation",
    group: "Planning",
    title: "Risk Mitigation",
    path: "Planning/Risk Mitigation",
    purpose:
      "Defines and tracks mitigation actions for registered risks or unlinked project risks.",
    steps: [
      "Select Add action, or select an open risk under Open risks without an action.",
      "Choose a Registered risk when linked, or leave Project risk · Unlinked for a project-level risk.",
      "Enter Action, Owner, Due date, Status, and Response & residual risk.",
      "For Done, enter an Evidence or decision reference. For Blocked, enter a Blocker reason. After saving, you can create a verification case for a linked risk.",
    ],
  },
  {
    id: "Planning/Entry & Exit Criteria",
    group: "Planning",
    title: "Entry & Exit Criteria",
    path: "Planning/Entry & Exit Criteria",
    purpose:
      "Defines test entry, exit, suspension, and resumption criteria, then tracks whether they are met.",
    steps: [
      "Select Add criterion, then enter Criterion, Phase, Owner, and Verification rule.",
      "Choose Manual measurement or an automatic metric such as Requirement coverage (%), Executed cases (%), Open critical defects, or Build readiness. Set Comparison and Threshold for metric-based criteria.",
      "Set the status to Pending, Met, Not met, or Waived and add an Evidence or decision reference.",
      "For Waived, enter Waiver reason, Waiver approver, and Waiver expiry, then select Save criterion.",
    ],
  },
  {
    id: "Development/Test Repository",
    group: "Development",
    title: "Test Repository",
    path: "Development/Test Repository",
    purpose:
      "Provides a central place to manage scenarios, test cases, and test suites.",
    steps: [
      "Open Scenarios to describe workflows and link acceptance criteria.",
      "Manage procedures under Test Cases, including reviews, data sets, and shared steps.",
      "Build Test Suites for ordered or dynamic execution, then run them with Run saved suite.",
    ],
  },
  {
    id: "Development/Test Repository/Scenarios",
    group: "Development",
    title: "Scenarios",
    path: "Development/Test Repository/Scenarios",
    purpose:
      "Describes positive, negative, or alternative workflows and links them to acceptance criteria and test cases.",
    steps: [
      "Select Add scenario, then enter Scenario, Requirement, Flow type, and Acceptance criterion.",
      "Enter Preconditions and User journey & expected outcome, or select Use AC as scenario draft.",
      "Select Save scenario. After linking a requirement and acceptance criterion, select Prepare test cases to prepare variants.",
      "Select Create linked test cases to save the linked test cases.",
    ],
  },
  {
    id: "Development/Test Repository/Test Cases",
    group: "Development",
    title: "Test Cases",
    path: "Development/Test Repository/Test Cases",
    purpose:
      "Manages test cases linked to requirements, including procedures, data sets, shared steps, reviews, and history.",
    steps: [
      "Select Add test case, then enter Test case title, Requirement, Acceptance criteria, Release role, Test type, Priority, and Review status.",
      "Enter Owner, Estimate (minutes), Tags, Mapping key, Preconditions, Data sets, and Shared steps.",
      "Add Test steps with an Expected result for each step and an Overall expected result, then select Create test case or Save test case.",
      "Use Shared steps, Import CSV/XLSX, Edit selected for bulk changes, Duplicate, or Version history as needed.",
    ],
  },
  {
    id: "Development/Test Repository/Test Suites",
    group: "Development",
    title: "Test Suites",
    path: "Development/Test Repository/Test Suites",
    purpose:
      "Organizes test cases for ordered runs or dynamic selection based on tags, order, and changes.",
    steps: [
      "Select Add suite and enter Suite name. Choose Test cases for a static suite, or set Required tags, Dynamic ordering, and Only changed requirements or retest cases for a dynamic suite.",
      "For a static suite, reorder test cases with the arrow buttons, then select Save suite.",
      "Select Run saved suite to open the execution checklist.",
      "Enter Outcome and Actual result, then select Record and advance. Use Continue without recording when needed.",
    ],
  },
  {
    id: "Development/Test Data",
    group: "Development",
    title: "Test Data",
    path: "Development/Test Data",
    purpose:
      "Documents synthetic datasets or fixtures for testing and cleanup in each environment.",
    steps: [
      "Select Add dataset, then enter Dataset name, Environment, and Status.",
      "Enter Setup, expected values & cleanup, Fixture or generator reference, and Data classification.",
      "Link Test cases and enter Secret environment variable names when needed; use synthetic or masked data.",
      "Select Save dataset.",
    ],
  },
  {
    id: "Development/Automation Scripts",
    group: "Development",
    title: "Automation Scripts",
    path: "Development/Automation Scripts",
    purpose:
      "Records automation scripts and their sources and test case mappings, and checks project mappings and Playwright scaffolds.",
    steps: [
      "Select Add script, then enter Script name, Source path or repository reference, Framework, and Purpose & setup.",
      "Link the Test cases run by the script, then select Save script.",
      "Under Automation mappings, select a project folder and choose Scan project mappings to check probem-key markers, duplicate or unmatched keys, and cases without scripts. Open results in VS Code if needed.",
      "Select Download Playwright scaffold for selected test cases when you need a script template.",
    ],
  },
  {
    id: "Development/Coverage",
    group: "Development",
    title: "Coverage",
    path: "Development/Coverage",
    purpose:
      "Measures requirement, acceptance-criteria, risk, and execution coverage for the selected build.",
    steps: [
      "Choose Coverage build, Execution source, Release role, and either All active or In scope.",
      "Turn on Only gaps to see missing coverage, or search for a requirement or test case.",
      "Open a requirement row to review its acceptance-criteria, risk-verification, and test case status.",
      "Select Show revision trend to compare revisions, or Export CSV to download development-coverage.csv.",
    ],
  },
  {
    id: "Environment/Environments",
    group: "Environment",
    title: "Environments",
    path: "Environment/Environments",
    purpose:
      "Manages environment profiles for variables, endpoints, dependencies, and devices.",
    steps: [
      "Open Environment → Environments in the sidebar to access Configuration, Variables, Endpoints, and Dependencies.",
      "Select Configuration to add or edit environments used by the other menus.",
      "Open another submenu to add variables, endpoints, or dependencies to that environment.",
    ],
  },
  {
    id: "Environment/Environments/Configuration",
    group: "Environment",
    title: "Configuration",
    path: "Environment/Environments/Configuration",
    purpose:
      "Defines environments and compares builds, tiers, deployments, procedures, and variable names across environments.",
    steps: [
      "Select Add environment, then enter Environment name, Tier, Build or version, Deployment reference, and Configuration & reset procedure.",
      "Select Save environment, then open the row to edit it.",
      "Under Configuration comparison, choose Environment and Compare with to view differences and variables present in only one environment.",
      "Choose a Version endpoint in the same environment, then select Read build version to read the JSON build or version field.",
    ],
  },
  {
    id: "Environment/Environments/Variables",
    group: "Environment",
    title: "Variables",
    path: "Environment/Environments/Variables",
    purpose:
      "Records variable names and value sources for each environment without storing credentials as plain text.",
    steps: [
      "Select Add variable, then enter Variable name, Value source or secret reference such as env.PROBEM_TEST_TOKEN, Purpose & usage, and Environment.",
      "Select Save variable. Values that look like passwords, tokens, or API keys are rejected; use a reference instead.",
      "Under Variable checks, select an Environment and variable, then choose Check presence. Or select Download .env template to download variable names only.",
    ],
  },
  {
    id: "Environment/Environments/Endpoints",
    group: "Environment",
    title: "Endpoints",
    path: "Environment/Environments/Endpoints",
    purpose:
      "Documents service addresses without credentials and checks their health locally.",
    steps: [
      "Select Add endpoint, then enter Service name, Base URL or route, Expected behavior & health check, Protocol, and Environment.",
      "Select Save endpoint. Saving does not send a network request.",
      "Under Endpoint checks, select an Environment and endpoint, then choose Check health to send a HEAD request to a loopback address. Open Recent health checks to review history.",
      "In a personal project, select Open in HTTP Client to pass a saved local or HTTPS Staging/Production endpoint to the client.",
    ],
  },
  {
    id: "Environment/Environments/Dependencies",
    group: "Environment",
    title: "Dependencies",
    path: "Environment/Environments/Dependencies",
    purpose:
      "Records external services, packages, and prerequisites for each environment, including affected test cases.",
    steps: [
      "Select Add dependency, then enter Dependency, Version constraint, Verification & fallback, Status, and Environment.",
      "Link the Affected test cases that need the dependency, then select Save dependency.",
      "Under Dependency verification, select an Environment and dependency, then choose Detect local version to compare a system tool with the version constraint.",
      "Linked cases appear under Linked test cases, or Test cases affected by this blocker when the status is Blocked.",
    ],
  },
  {
    id: "Environment/Devices & Browsers",
    group: "Environment",
    title: "Devices & Browsers",
    path: "Environment/Devices & Browsers",
    purpose:
      "Stores device, emulator, and browser targets, then shows a compatibility matrix of the latest test results.",
    steps: [
      "Select Add target, then enter Device or browser, OS, browser version & viewport, Target configuration & coverage, Platform, and Environment.",
      "Select Save target.",
      "Under Compatibility results, select a Build to view the latest status for each test case on each device.",
      "Select Environment and Device or browser when recording execution results to populate the compatibility matrix.",
    ],
  },
  {
    id: "Environment/Project Tools",
    group: "Environment",
    title: "Project Tools",
    path: "Environment/Project Tools",
    purpose:
      "Documents tool and integration setup for each environment and checks configured runners.",
    steps: [
      "Select Add tool, then enter Tool or integration, Version, Configuration reference, Setup & verification, Status, and Environment.",
      "Select Save tool. An integration record does not grant runner permissions.",
      "Under Version and integration checks, select an Environment and tool, then choose Detect local version to compare its version with the constraint.",
      "For tools with a runner profile, select Check runner connection. Open Tools & Integrations in the sidebar to manage device runner images.",
    ],
  },
  {
    id: "Environment/Readiness",
    group: "Environment",
    title: "Readiness",
    path: "Environment/Readiness",
    purpose:
      "Checks environment readiness and lets you confirm or invalidate test readiness.",
    steps: [
      "Under Automatic checklist, select an Environment, then choose Run local checks to check version endpoints, endpoints, variables, and tools. Choose Stop after current check to stop.",
      "Select Review environment to open Configuration, then fix any build or configuration that differs from the Planning target.",
      "Check each manual item, such as Build verified, Access verified, Test data prepared, Target approved, and Adapters verified, then select Confirm readiness.",
      "If the environment changes, select Invalidate readiness and enter a reason. A QA Lead can grant a temporary readiness exception with a reason for up to 24 hours.",
    ],
  },
  {
    id: "Execution/Test Runs",
    group: "Execution",
    title: "Test Runs",
    path: "Execution/Test Runs",
    purpose:
      "Groups test cases by build and revision, assigns testers, and records step-by-step results with resumable drafts.",
    steps: [
      "Set a target build in Planning and prepare test cases, then select Create test run, enter a name, choose cases, and assign a Tester.",
      "Select a case under Assignments, enter an outcome for each step or press 1–4 while Step outcome is focused, then enter the actual result and attach files.",
      "Select Save case draft to pause, or Record run result to save. Blocked and Skipped results require a reason.",
      "Pause or resume the run, compare it with another run, or select Rerun failed or blocked cases to create a retest run.",
    ],
  },
  {
    id: "Execution/Manual Testing",
    group: "Execution",
    title: "Manual Testing",
    path: "Execution/Manual Testing",
    purpose:
      "Records manual results for non-performance cases, including actual results, environment, device, and evidence attachments.",
    steps: [
      "Select a Test case and choose an Outcome: pass, fail, blocked, or skipped.",
      "Choose an Environment and Device with TargetPicker. For Blocked or Skipped, enter an Outcome reason.",
      "If the case links a Data set, choose one that is Ready or Used. Enter Duration (seconds), up to 86400, then add the Actual result and attach files.",
      "Select Record result. Previous results appear under Result history below the form.",
    ],
  },
  {
    id: "Execution/Project Scripts",
    group: "Execution",
    title: "Project Scripts",
    path: "Execution/Project Scripts",
    purpose:
      "Runs package.json scripts named test, e2e, or their variants on the computer with desktop account permissions.",
    steps: [
      "Open a personal project in the desktop app. To run scripts from a separate folder, go to Project Settings → Repositories, set Source to Dedicated QA Repository, save, then return to Project Scripts, choose a Target, and select Apply target.",
      "Open a component group and select Run on a test or e2e script. Review the folder, command, and unsandboxed-process warning in the confirmation dialog, then approve the run.",
      "Monitor Script output for the status, Exit code, and output, up to 64 KiB. The process stops after 120 seconds.",
      "To attach case-level evidence, import the report in the relevant tool menu. The process exit status is not recorded for each case.",
    ],
  },
  {
    id: "Execution/UI Automation",
    group: "Execution",
    title: "UI Automation",
    path: "Execution/UI Automation",
    purpose:
      "Provides an entry point for report imports and local Playwright, Cypress, and Selenium UI automation runners.",
    steps: [
      "Open the Playwright, Cypress, or Selenium submenu.",
      "On the tool page, import an existing report or run a suite with a pinned image.",
      "Open Evidence to review results, attachments, and the original report.",
    ],
  },
  {
    id: "Execution/UI Automation/Playwright",
    group: "Execution",
    title: "Playwright",
    path: "Execution/UI Automation/Playwright",
    purpose:
      "Imports Playwright JSON or JUnit XML reports and can run a pinned Playwright runner image when available.",
    steps: [
      "Select a Ready non-performance Test case and choose Playwright JSON or Playwright JUnit XML as the Report format. Enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, review imported rows, map unmatched entries or check Skip unmatched report entries, then select Import mapped results.",
      "To run tests, pin an image under Tools & Integrations → Local test runners, then select Run Playwright under Local run. Results are saved to Evidence.",
    ],
  },
  {
    id: "Execution/UI Automation/Cypress",
    group: "Execution",
    title: "Cypress",
    path: "Execution/UI Automation/Cypress",
    purpose:
      "Imports Cypress JUnit XML reports and can run a pinned Cypress runner image when available.",
    steps: [
      "Select a Ready non-performance Test case and choose Cypress JUnit XML as the Report format. Enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, review suite/classname/testcase mappings, map unmatched entries, then select Import mapped results.",
      "To run tests, pin a Cypress image under Tools & Integrations, then select Run Cypress under Local run. Results are saved to Evidence.",
    ],
  },
  {
    id: "Execution/UI Automation/Selenium",
    group: "Execution",
    title: "Selenium",
    path: "Execution/UI Automation/Selenium",
    purpose:
      "Imports Selenium JUnit XML reports and can run a pinned Selenium runner image when available.",
    steps: [
      "Select a Ready non-performance Test case and choose Selenium JUnit XML as the Report format. Enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, review suite/classname/testcase mappings, map unmatched entries, then select Import mapped results.",
      "To run tests, pin a Selenium image under Tools & Integrations, then select Run Selenium under Local run. Results are saved to Evidence.",
    ],
  },
  {
    id: "Execution/API Testing",
    group: "Execution",
    title: "API Testing",
    path: "Execution/API Testing",
    purpose:
      "Provides an entry point for API testing with the built-in HTTP Client, Newman report imports, and manual result recording.",
    steps: [
      "Open HTTP Client, Newman, or Manual API.",
      "Use HTTP Client to send requests and save results, Newman to import Postman run reports, or Manual API to record results run elsewhere.",
      "Open Evidence to review results and evidence for each attempt.",
    ],
  },
  {
    id: "Execution/API Testing/HTTP Client",
    group: "Execution",
    title: "HTTP Client",
    path: "Execution/API Testing/HTTP Client",
    purpose:
      "Sends HTTP requests to loopback addresses or saved endpoints and stores response status and check results in Evidence.",
    steps: [
      "Open a personal project in the desktop app and select a Ready non-performance Test case without a data set. Choose a Saved endpoint or enter Request URL and Method.",
      "For a saved endpoint, enter a Bearer token environment variable if needed, then set Expected status from 200–599. For POST, PUT, or PATCH, you can enter a JSON body up to 65,536 characters.",
      "Open Optional response checks to set Body contains, Response header, and header timeout, or select Save endpoint and status to test case.",
      "Select Send & record. Requests to saved Production endpoints require confirmation when the method is not GET or HEAD.",
    ],
  },
  {
    id: "Execution/API Testing/Newman",
    group: "Execution",
    title: "Newman",
    path: "Execution/API Testing/Newman",
    purpose:
      "Imports Newman JSON reports from Postman collection runs and can use a local Newman runner when an image is pinned.",
    steps: [
      "Select a Ready Test case with a newman mapping key, choose Newman JSON as the Report format, and enter a Receipt key. Enter Build used to generate the report when a target build is set.",
      "Select Choose and preview report, review each result, map unmatched entries if needed, then select Import mapped results.",
      "To run tests, prepare an image under Tools & Integrations, then select Run Newman under Local run when available.",
    ],
  },
  {
    id: "Execution/API Testing/Manual API",
    group: "Execution",
    title: "Manual API",
    path: "Execution/API Testing/Manual API",
    purpose:
      "Records API test results run outside the app, including method, endpoint, response status, and text evidence.",
    steps: [
      "Select a non-performance Test case and an Outcome, plus an Environment and Device if needed.",
      "Enter Method & endpoint and Response status, then write the Actual result.",
      "For Blocked or Skipped, enter an Outcome reason, attach files if available, then select Record result.",
    ],
  },
  {
    id: "Execution/Performance Testing",
    group: "Execution",
    title: "Performance Testing",
    path: "Execution/Performance Testing",
    purpose:
      "Provides an entry point for performance testing with JMeter or k6 report imports and local runners.",
    steps: [
      "Open the JMeter or k6 submenu.",
      "Prepare a Ready performance test case, then import an existing report or run a suite with a pinned runner image.",
      "Open Evidence to review results and evidence for each attempt.",
    ],
  },
  {
    id: "Execution/Performance Testing/JMeter",
    group: "Execution",
    title: "JMeter",
    path: "Execution/Performance Testing/JMeter",
    purpose:
      "Imports JMeter CSV JTL or XML JTL reports for performance test cases and can run a local JMeter runner when an image is pinned.",
    steps: [
      "Select a Ready performance test case whose mapping key matches the report label. Choose JMeter CSV JTL or JMeter XML JTL as the Report format, enter a Receipt key and report build when a target build is set, then select Choose and preview report.",
      "Review label mappings in Import preview. A report passes only when each label has five samples, p95 ≤ 300 ms, and no failures. Map unmatched entries or check Skip unmatched report entries, then select Import mapped results.",
      "To run tests, prepare an image under Tools & Integrations, then select Run JMeter under Local run. Results are saved to Evidence.",
    ],
  },
  {
    id: "Execution/Performance Testing/k6",
    group: "Execution",
    title: "k6",
    path: "Execution/Performance Testing/k6",
    purpose:
      "Imports k6 summary JSON reports for performance test cases and can run a local k6 runner when an image is pinned.",
    steps: [
      "Select a Ready performance test case with a k6 mapping key and choose k6 summary JSON as the Report format. Enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, review the results, then select Import mapped results. A summary passes only with at least five HTTP requests, p95 ≤ 300 ms, no failures, and passing checks and thresholds.",
      "To run tests, prepare an image under Tools & Integrations, then select Run k6 under Local run. Results are saved to Evidence.",
    ],
  },
  {
    id: "Execution/Security Testing",
    group: "Execution",
    title: "Security Testing",
    path: "Execution/Security Testing",
    purpose:
      "Provides an entry point for security testing through Manual security results and OWASP ZAP report imports.",
    steps: [
      "Open Manual security or OWASP ZAP.",
      "Use Manual security to record results run separately, or OWASP ZAP to import an existing JSON report.",
      "Open Evidence to review results and evidence for each attempt.",
    ],
  },
  {
    id: "Execution/Security Testing/Manual security",
    group: "Execution",
    title: "Manual security",
    path: "Execution/Security Testing/Manual security",
    purpose:
      "Records manual security results for non-performance test cases, including the control tested, authorized scope, and evidence.",
    steps: [
      "Select a Ready non-performance Test case and an Outcome, plus an Environment and Device if needed.",
      "Enter Control reference, Authorized scope, and Actual result. For Blocked or Skipped, enter an Outcome reason, then attach sanitized evidence.",
      "Select Record result.",
    ],
  },
  {
    id: "Execution/Security Testing/OWASP ZAP",
    group: "Execution",
    title: "OWASP ZAP",
    path: "Execution/Security Testing/OWASP ZAP",
    purpose:
      "Imports existing OWASP ZAP JSON reports for non-performance test cases. Only aggregate alert counts are stored; Low, Medium, or High alerts fail the case.",
    steps: [
      "Select a Ready non-performance test case with a zap mapping key and choose ZAP JSON as the Report format. Enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, map unmatched entries or check Skip unmatched report entries, then select Import mapped results.",
      "Open Evidence to review results. This page imports reports only; it does not provide a local ZAP runner.",
    ],
  },
  {
    id: "Execution/Accessibility Testing",
    group: "Execution",
    title: "Accessibility Testing",
    path: "Execution/Accessibility Testing",
    purpose:
      "Provides an entry point for accessibility testing through Manual accessibility results and Lighthouse and axe-core report imports.",
    steps: [
      "Open Manual accessibility, Lighthouse, or axe-core.",
      "Use Manual accessibility to record results checked separately, or use Lighthouse and axe-core to import generated JSON reports.",
      "Open Evidence to review results, evidence, and attempt history.",
    ],
  },
  {
    id: "Execution/Accessibility Testing/Manual accessibility",
    group: "Execution",
    title: "Manual accessibility",
    path: "Execution/Accessibility Testing/Manual accessibility",
    purpose:
      "Records manual accessibility results for non-performance test cases, including success criteria, assistive technology, and observed evidence.",
    steps: [
      "Select a Ready non-performance Test case and choose an Outcome: pass, fail, blocked, or skipped. Select an Environment and Device or browser if needed.",
      "Enter Success criterion and Assistive technology, then describe the steps and observed barriers in Actual result.",
      "For Blocked or Skipped, enter an Outcome reason, attach evidence files if available, then select Record result.",
    ],
  },
  {
    id: "Execution/Accessibility Testing/Lighthouse",
    group: "Execution",
    title: "Lighthouse",
    path: "Execution/Accessibility Testing/Lighthouse",
    purpose:
      "Imports Lighthouse JSON (LHR) reports to assess the accessibility category and automated audits, separately from manual checks.",
    steps: [
      "Open a local project in the desktop app and select a Ready non-performance Test case with a lighthouse mapping key. Choose Lighthouse JSON as the Report format, then enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, map unmatched entries or check Skip unmatched report entries, then select Import mapped results. A result passes only when the accessibility score is 1 and all measured audits pass.",
      "To run tests, pin a Lighthouse image under Tools & Integrations, then select Run Lighthouse under Local run. Results are saved to Evidence; record manual checks separately.",
    ],
  },
  {
    id: "Execution/Accessibility Testing/axe-core",
    group: "Execution",
    title: "axe-core",
    path: "Execution/Accessibility Testing/axe-core",
    purpose:
      "Imports axe-core JSON reports from axe.run for non-performance test cases. Violations fail the case, and incomplete checks need review.",
    steps: [
      "Open a local project in the desktop app and select a Ready non-performance Test case with an axe mapping key. Choose axe-core JSON as the Report format, then enter a Receipt key and report build when a target build is set.",
      "Select Choose and preview report, map unmatched entries or check Skip unmatched report entries, then select Import mapped results. Violations fail the case; if there are no violations, incomplete checks or no passing rules result in unknown.",
      "Open Evidence to review results and add triage notes. To run tests, pin an axe-core image under Tools & Integrations, then select Run axe-core under Local run when available.",
    ],
  },
  {
    id: "Execution/Compatibility Testing",
    group: "Execution",
    title: "Compatibility Testing",
    path: "Execution/Compatibility Testing",
    purpose:
      "Records manual compatibility results for non-performance test cases on specific devices and browsers; results populate the matrix for each build.",
    steps: [
      "Select a Ready non-performance Test case and an Outcome: pass, fail, blocked, or skipped. Choose an Environment and Device or browser with TargetPicker.",
      "Enter Device & OS and Browser & version, write the Actual result, attach evidence if available, and add an Outcome reason for Blocked or Skipped. Then select Record result.",
      "Open Environment → Devices & Browsers to view Compatibility results. Choose a Build and review the latest status for each test case on each device.",
    ],
  },
  {
    id: "Execution/Defects",
    group: "Execution",
    title: "Defects",
    path: "Execution/Defects",
    purpose:
      "Creates defects from the latest failed results, tracks their status lifecycle, and manages retesting.",
    steps: [
      "Confirm the environment is ready, then select Log defect and choose Latest failure. Review the original result, severity, priority, owner, other affected cases, workaround, and attachments.",
      "Select Log defect. A new defect starts as open; select Triage, Start fix, then Mark ready for retest.",
      "Retest on the same target: a pass closes the defect, while any other result reopens it. Open Ready for retest or Known issues to track the queue.",
      "Select Preview on a defect row to inspect its reproduction, metadata, status history, original result, retest, and attachments.",
      "Select Edit defect details to update metadata for the active revision, or download a GitHub issue draft or Jira CSV.",
    ],
  },
  {
    id: "Execution/Evidence",
    group: "Execution",
    title: "Evidence",
    path: "Execution/Evidence",
    purpose:
      "Shows recent attempt history with results, evidence, attachments, corrections, and failure analysis.",
    steps: [
      "Filter attempts by search, source, build, Latest per case, or outcome buttons. Use Reset filters when needed.",
      "Select Preview on an attempt row to review expected and actual results, step outcomes, build metadata, attachments, and previous corrections.",
      "Select Add evidence correction to add a reason and correction. For ZAP or axe-core findings, choose Valid, False positive, or Accepted and mark flaky attempts.",
      "Open Result analysis and export to review Failure groups and p95, and save evidence as a ZIP. Original attachments are included only when selected.",
    ],
  },
];
export const menuGuidebook: GuidebookEntry[] = [
  ...baseMenuGuidebook,
  ...closureGuidebook,
  ...assuranceGuidebook,
  ...settingsGuidebook,
].map((entry) => ({
  ...entry,
  example: guidebookExamples[entry.id],
}));
