import type { GuidebookEntry } from "./Guidebook";

export const closureGuidebook: GuidebookEntry[] = [
  {
    id: "Closure/Metrics & Analytics",
    group: "Closure",
    title: "Metrics & Analytics",
    path: "Closure/Metrics & Analytics",
    purpose:
      "Shows requirement, acceptance-criteria, and risk coverage, case results, and defect distribution for the target build.",
    steps: [
      "Review Requirement mapped, Acceptance criteria, Risks, and Pass rate to understand current coverage.",
      "Select a status label or metric to see the underlying cases and defects.",
      "Open Defect distribution to filter defects by module, severity, and age.",
      "Compare results with a snapshot from an earlier revision under Release comparison.",
    ],
  },
  {
    id: "Closure/Quality Gates",
    group: "Closure",
    title: "Quality Gates",
    path: "Closure/Quality Gates",
    purpose:
      "Evaluates release quality rules, adjusts thresholds, and records waivers for failed performance results.",
    steps: [
      "Choose the Hotfix, Major release, or Custom template, then set coverage, pass-rate, and critical-defect thresholds.",
      "Review Decision checks and open blocker links to follow up on Blocking or Conditional results.",
      "For a performance waiver, select a failed mandatory case, enter a reason, owner, and expiry, then select Approve waiver.",
      "Save policy changes with a reason. Review Policy history to see revision history.",
    ],
  },
  {
    id: "Closure/Release Decision",
    group: "Closure",
    title: "Release Decision",
    path: "Closure/Release Decision",
    purpose:
      "Calculates a Go, Conditional, or No-go decision and records a signature with follow-up plans.",
    steps: [
      "Confirm the baseline is approved and Readiness is confirmed before signing the decision.",
      "For Conditional, enter an action, owner, and due date for each condition. Also complete the rollback plan and post-release checks.",
      "Record known issues and workarounds under Defects, then request reviewer approval if policy requires it.",
      "Select Sign decision. Probem saves a backup before recording the current decision.",
    ],
  },
  {
    id: "Closure/Reports",
    group: "Closure",
    title: "Reports",
    path: "Closure/Reports",
    purpose:
      "Freezes project state as a snapshot for release report exports and revision comparisons.",
    steps: [
      "Select Freeze snapshot before exporting to capture the current data.",
      "Choose documents, enable Redact free text if needed, then choose a comparison snapshot or the current workspace.",
      "Open Preview report to review changes, redactions, and release notes.",
      "Select Export HTML or Export one-page PDF. SHA-256 is available as an HTML sidecar file and a PDF checksum.",
    ],
  },
  {
    id: "Closure/Lessons Learned",
    group: "Closure",
    title: "Lessons Learned",
    path: "Closure/Lessons Learned",
    purpose:
      "Records testing lessons, cause categories, related defects, and follow-up impact verification.",
    steps: [
      "Select Add lesson, then enter Observation and Cause, impact and lesson.",
      "Choose a category, link related defects, set the status and owner, then enter a Follow-up action.",
      "Review Impact verification after the action is complete.",
      "Check Show unfinished action in Planning to show open actions in Planning.",
    ],
  },
  {
    id: "Closure/Archive",
    group: "Closure",
    title: "Archive",
    path: "Closure/Archive",
    purpose:
      "Shows local backups and activity history, and restores project data from a verified backup.",
    steps: [
      "Select Create backup to save a local copy. Set Backup retention if needed.",
      "Use Save encrypted backup with a GPG fingerprint to save an encrypted copy outside the project folder, then verify it with Verify encrypted backup.",
      "Select Verify and preview restore to check integrity and changes before restoring.",
      "Select Confirm restore. Probem creates a safety backup, replaces the data, and clears readiness and signatures.",
    ],
  },
];
