import type { GuidebookEntry } from "./Guidebook";

export const assuranceGuidebook: GuidebookEntry[] = [
  {
    id: "Assurance Case",
    group: "Assurance Case",
    title: "Assurance Case",
    path: "Assurance Case",
    purpose:
      "Builds a reviewable release argument linked to project evidence.",
    steps: [
      "Select a case in the Case selector, or create a draft from Overview or Templates.",
      "Open Overview, Editor, Evidence Links, Gaps, Review, Templates, or Snapshots for the task at hand.",
      "Assurance Case complements Traceability: the argument explains why linked evidence is sufficient.",
      "Check your status and role before editing an argument, approving a branch, or freezing a snapshot.",
    ],
  },
  {
    id: "Assurance Case/Overview",
    group: "Assurance Case",
    title: "Overview",
    path: "Assurance Case/Overview",
    purpose:
      "Shows cases, current status, open gaps, approvals, history, archived cases, and an optional release gate.",
    steps: [
      "Select New case to create a draft, then open it with Open editor.",
      "Review the Cases, Supported, Open gaps, and Approved counts, status metrics, and Recent case history.",
      "A QA Lead can select Archive or Restore. Archived cases remain available for review but become read-only.",
      "A QA Lead can select cases under Release gate and choose Save gate policy. The gate is off by default. Selected cases must be Supported, have an active root approval, and not be archived to avoid blocking Closure.",
    ],
  },
  {
    id: "Assurance Case/Editor",
    group: "Assurance Case",
    title: "Editor",
    path: "Assurance Case/Editor",
    purpose:
      "Builds a GSN argument, links elements, adds context and source links, and reviews automatically calculated statuses.",
    steps: [
      "A Tester, QA Lead, or project owner can add Goal, Strategy, Solution, Context, Assumption, or Justification elements, enter a title and description, then link them with SupportedBy or InContextOf.",
      "Mark intentionally incomplete branches with Mark as undeveloped. Link Source references from project records, then select Save case.",
      "Use Diagram or Outline view, search, zoom, branch folding, Auto layout, x/y positions, Undo, and Redo while editing.",
      "If a source changes or disappears, review its Stale status. Select Rebind changed source records only after confirming the replacement still supports the claim.",
    ],
  },
  {
    id: "Assurance Case/Evidence Links",
    group: "Assurance Case",
    title: "Evidence Links",
    path: "Assurance Case/Evidence Links",
    purpose:
      "Reviews all project records linked from the selected case and opens their argument elements or source pages.",
    steps: [
      "Review each row's element, source, status, and status reason.",
      "Select Open element to view the element in Editor, or Open source to open its project record.",
      "If a source changed, open its element in Editor and review it before selecting Rebind changed source records.",
      "If there are no links yet, select Open editor to add a source from the element inspector.",
    ],
  },
  {
    id: "Assurance Case/Gaps",
    group: "Assurance Case",
    title: "Gaps",
    path: "Assurance Case/Gaps",
    purpose:
      "Finds Failed, Challenged, Stale, Undeveloped, or Accepted elements, explains their status, and helps track follow-up.",
    steps: [
      "Review the gap list, including each status, reason, warning, and Approved branch marker.",
      "Select Review element to open it in Editor and fix the argument or source links.",
      "A QA Lead can select Record acceptance to open Review and record a gap acceptance with a reason and expiry.",
      "A PM or project owner can select Endorse acceptance to support an active gap acceptance.",
    ],
  },
  {
    id: "Assurance Case/Review",
    group: "Assurance Case",
    title: "Review",
    path: "Assurance Case/Review",
    purpose:
      "Approves supported branches, verifies document evidence, handles comments and challenges, and records gap acceptances.",
    steps: [
      "Select an element under Branch review or in the Review status index. Review its status, reason, comments, challenges, and approval history.",
      "A QA Lead can select Approve this branch only for Supported elements, Verify linked document for a Solution with a document or deliverable, and Resolve challenge for an open challenge.",
      "A Tester can add comments and raise challenges. A Developer can review and comment without changing the graph or approving it.",
      "A QA Lead recording Accept a remaining gap must enter a reason and expiry. A PM or project owner can select Endorse acceptance. Evidence changes invalidate related approvals or acceptances.",
    ],
  },
  {
    id: "Assurance Case/Templates",
    group: "Assurance Case",
    title: "Templates",
    path: "Assurance Case/Templates",
    purpose:
      "Creates argument drafts from general quality templates, requirement acceptance criteria or risks, or a Goal branch copied from another case.",
    steps: [
      "Select Create draft under Argument templates to start a claim from a template. Evidence starts unlinked.",
      "Under Start from project data, select Draft from ACs or Draft from risks for an active requirement with available data.",
      "Under Reuse an argument branch, choose a Source case and Branch to copy, then select Copy as new draft. Existing evidence and attempts are not copied.",
      "Review each claim and strategy in the draft under Editor, then link current evidence for the target release before requesting review.",
    ],
  },
  {
    id: "Assurance Case/Snapshots",
    group: "Assurance Case",
    title: "Snapshots",
    path: "Assurance Case/Snapshots",
    purpose:
      "Freezes the graph, assessments, reviews, source labels, build, and revision; compares snapshots; and exports current or frozen case data.",
    steps: [
      "A QA Lead enters a Snapshot label, then selects Freeze snapshot. The snapshot stores the current graph, statuses, reviews, source labels, build, and revision.",
      "Select Inspect snapshot to choose a snapshot. Use Compare with to review changes to elements, relationships, statuses, and build.",
      "Use Export snapshot JSON or the SVG, JSON, SACM XMI, and PDF actions under Snapshot exports to export the selected snapshot.",
      "For current data, use Export current case. Review project text and source IDs before sharing; exporting does not change approvals or publish the case.",
    ],
  },
];
