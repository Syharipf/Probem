// src/features/menuGuidebook.settings.ts
import type { GuidebookEntry } from "./Guidebook";

export const settingsGuidebook: GuidebookEntry[] = [
  {
    id: "Project Settings",
    group: "Project Settings",
    title: "Project Overview",
    path: "Project Settings",
    purpose: "Shows a summary of active project progress, recent results, and items that need attention.",
    steps: [
      "Open Project Settings to review the overall project status.",
      "Review the requirement summary, test evidence, recent results, and Needs attention section.",
      "Select an item that needs attention to open its page.",
    ],
  },
  {
    id: "Project Settings/Repositories",
    group: "Project Settings",
    title: "Repositories",
    path: "Project Settings/Repositories",
    purpose: "Manages local repository folders, script mode, and detected components.",
    steps: [
      "Choose a script source or main folder under Project Settings → Repositories.",
      "Choose Single, Multiple, or Dedicated QA Repository mode.",
      "Save settings for this project on this computer.",
    ],
  },
  {
    id: "Tools & Integrations",
    group: "Workspace",
    title: "Tools & Integrations",
    path: "Tools & Integrations",
    purpose: "Configures trusted Podman runner images once for eligible projects on this device.",
    steps: [
      "Open a project with a personal or Installation owner session, then select Tools & Integrations in the sidebar.",
      "Choose a runner and select an installed image or enter its full image ID. Verify the image before confirming the device pin.",
      "Open the runner from the project where you want to run tests. Evidence is recorded in that project.",
    ],
  },
  {
    id: "Project Settings/CI Workflows",
    group: "Project Settings",
    title: "CI Workflows",
    path: "Project Settings/CI Workflows",
    purpose: "Inspects the project's local GitHub Actions and GitLab CI workflow files.",
    steps: [
      "Open Project Settings → CI Workflows and review the branch, commit, and workflow paths.",
      "Select Export CI manifest to save those details for the current revision.",
      "To import a report you downloaded from CI, choose the report source at the bottom of the page.",
    ],
  },
  {
    id: "Project Settings/MCP",
    group: "Project Settings",
    title: "MCP Setup",
    path: "Project Settings/MCP",
    purpose: "Configures AI access through MCP, including tokens, server URL, permissions, and host connection.",
    steps: [
      "Open Project Settings → MCP, choose permissions, create a token, then select Copy configuration.",
      "Add the server entry to mcpServers in the client's JSON configuration.",
      "Store the token in the client's secret manager as PROBEM_MCP_TOKEN.",
    ],
  },
  {
    id: "Project Settings/Workflow",
    group: "Project Settings",
    title: "Workflow",
    path: "Project Settings/Workflow",
    purpose: "Shows the revision lifecycle, stages, and shortcuts to stage pages without changing project data.",
    steps: [
      "Open Project Settings → Workflow to review the active revision lifecycle.",
      "Select a stage such as Analysis to choose a menu, or a parent item such as Requirements.",
      "Drafts remain available when you navigate through this page.",
    ],
  },
  {
    id: "Project Settings/My Access",
    group: "Project Settings",
    title: "My Access",
    path: "Project Settings/My Access",
    purpose: "Shows your roles, channels, delegations, permissions, and access status on desktop or web.",
    steps: [
      "Open Project Settings → My Access to review your roles, channels, delegation expiry, and granted or denied permissions.",
      "Add members under Team access when needed.",
      "If a role or membership changes, sign in again and renew any required tokens.",
    ],
  },
];
