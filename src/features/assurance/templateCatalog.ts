// Draft template copy — claims are prompts to verify, not measured results.

export interface Template {
  readonly title: string;
  readonly description: string;
  readonly goals: string[];
}

export const templates: readonly Template[] = [
  {
    title: "Login",
    description: "Draft checks for sign-in behavior and account lockout safeguards.",
    goals: [
      "Verify valid credentials sign in for the user's own account only.",
      "Verify invalid credentials return a generic error without revealing whether an account exists.",
      "Verify repeated failed sign-in attempts are rate-limited or temporarily locked as configured in the project.",
      "Verify sign-out ends the session so protected pages and actions require a new sign-in.",
    ],
  },
  {
    title: "Access control",
    description: "Draft checks that users act only within their role and project scope.",
    goals: [
      "Verify each role sees only permitted pages, actions, and data.",
      "Verify users of one project cannot read or change another project's records.",
      "Verify protected server actions reject requests from users without the required permission.",
    ],
  },
  {
    title: "Input validation",
    description: "Draft checks that submitted input is validated and rejected safely.",
    goals: [
      "Verify required fields reject empty values with a clear message.",
      "Verify inputs outside allowed length, format, or range are rejected before saving.",
      "Verify validation messages identify the field and do not alter stored data.",
    ],
  },
  {
    title: "Performance",
    description: "Draft checks for response time and stability under expected load; targets are decided per project.",
    goals: [
      "Verify common pages respond within the response-time target agreed for the project.",
      "Verify long-running operations show progress and complete without blocking the workspace.",
      "Verify the app stays responsive at the user concurrency expected for the project.",
    ],
  },
  {
    title: "Data recovery",
    description: "Draft checks that data can be restored after failure or accidental loss.",
    goals: [
      "Verify a backup can be created and restored into a separate environment without losing project records.",
      "Verify restoring a backup preserves attachments and audit history as expected.",
      "Verify an interrupted save or crash does not leave the project unreadable.",
    ],
  },
  {
    title: "Functional suitability",
    description: "Draft checks that each requirement is complete and behaves as specified.",
    goals: [
      "Verify every acceptance criterion linked to a requirement passes its test case.",
      "Verify each required feature produces the expected output for valid and boundary inputs.",
      "Verify unimplemented or deferred requirements are marked rather than reported as passed.",
    ],
  },
  {
    title: "Performance efficiency",
    description: "Draft checks for time, resource use, and capacity against project-defined targets.",
    goals: [
      "Verify response time meets the project's agreed target at expected load.",
      "Verify CPU, memory, and storage remain within the expected budget during representative use.",
      "Verify quality degrades gracefully when load exceeds the expected capacity.",
    ],
  },
  {
    title: "Compatibility",
    description: "Draft checks that the app works across supported environments and data formats.",
    goals: [
      "Verify the app launches and core flows work on each supported operating system and screen size.",
      "Verify backups and exports can be imported by the next compatible version.",
      "Verify sharing works with the supported browsers and viewport sizes.",
    ],
  },
  {
    title: "Interaction capability",
    description: "Draft checks that the interface is learnable, usable, and accessible.",
    goals: [
      "Verify primary workflows complete with keyboard alone and show visible focus.",
      "Verify errors and status messages are announced to assistive technology.",
      "Verify labels, empty states, and confirmation steps are clear on first use.",
    ],
  },
  {
    title: "Reliability",
    description: "Draft checks that the app stays available and consistent under faults.",
    goals: [
      "Verify a failed save reports the error and leaves previously saved data intact.",
      "Verify a restart recovers the workspace to a consistent state without losing committed changes.",
      "Verify offline or interrupted network operations retry or fail with a clear message.",
    ],
  },
  {
    title: "Security",
    description: "Draft checks for protecting accounts, permissions, and data at rest and in transit.",
    goals: [
      "Verify sessions expire and invalid tokens are rejected by protected endpoints.",
      "Verify project data is isolated to its authorized members on every access path.",
      "Verify secrets and tokens are not written to logs, URLs, or error pages.",
    ],
  },
  {
    title: "Maintainability",
    description: "Draft checks that the codebase can be changed and verified predictably.",
    goals: [
      "Verify the project's lint and type checks pass after a change.",
      "Verify automated tests for a changed behavior run and report results.",
      "Verify configuration and environment assumptions are documented where changed.",
    ],
  },
  {
    title: "Flexibility",
    description: "Draft checks that the app adapts to changing projects, load, and environments.",
    goals: [
      "Verify new projects, roles, or statuses can be added without changing core flows.",
      "Verify the app scales to the expected project and record growth with the agreed resources.",
      "Verify the app can run in each supported deployment mode.",
    ],
  },
  {
    title: "Safety",
    description: "Draft checks that the app limits harm from data loss and unsafe actions.",
    goals: [
      "Verify destructive actions ask for confirmation and can be undone or recovered.",
      "Verify data loss risks are reported before an irreversible operation proceeds.",
      "Verify failed operations leave the workspace recoverable and inform the user.",
    ],
  },
];

export default templates;
