import {
  FileSearch,
  CalendarDays,
  CodeXml,
  Layers,
  Play,
  ClipboardList,
  Archive,
  BookOpen,
  BookOpenCheck,
  Boxes,
  Bug,
  ChartNoAxesCombined,
  ClipboardCheck,
  Database,
  FileChartColumn,
  FileCode2,
  FileText,
  Fingerprint,
  Gauge,
  GitPullRequest,
  Images,
  LayoutDashboard,
  ListChecks,
  MessageCircleQuestion,
  MonitorSmartphone,
  MousePointer2,
  Network,
  PanelsTopLeft,
  Plug,
  ScanLine,
  Server,
  Settings,
  ShieldCheck,
  ShieldHalf,
  Signpost,
  SquareTerminal,
  Terminal,
  TriangleAlert,
  Unplug,
  Accessibility,
  ShieldQuestionMark,
  type LucideIcon,
} from "lucide-react";

export type Menu = [name: string, icon: LucideIcon, children?: string[]];
type Stage = { name: string; icon: LucideIcon; menus: Menu[] };
export const overview: Menu = ["Overview", LayoutDashboard];

export const stages: Stage[] = [
  {
    name: "Analysis",
    icon: FileSearch,
    menus: [
      [
        "Requirements",
        BookOpenCheck,
        [
          "Details",
          "Acceptance Criteria",
          "Risks",
          "Testability",
          "Clarifications",
        ],
      ],
      ["Risk Register", TriangleAlert],
      ["Open Questions", MessageCircleQuestion],
      ["Traceability", Network],
    ],
  },
  {
    name: "Planning",
    icon: CalendarDays,
    menus: [
      [
        "Test Plan",
        FileText,
        [
          "Scope & Objectives",
          "Resources & Estimation",
          "Schedule & Milestones",
          "Deliverables",
        ],
      ],
      [
        "Test Strategy",
        Signpost,
        ["Test Types", "Test Techniques", "Quality Characteristics"],
      ],
      ["Risk Mitigation", ShieldHalf],
      ["Entry & Exit Criteria", ClipboardCheck],
    ],
  },
  {
    name: "Development",
    icon: CodeXml,
    menus: [
      ["Test Repository", Boxes, ["Scenarios", "Test Cases", "Test Suites"]],
      ["Test Data", Database],
      ["Automation Scripts", FileCode2],
      ["Coverage", ScanLine],
    ],
  },
  {
    name: "Environment",
    icon: Layers,
    menus: [
      [
        "Environments",
        Server,
        ["Configuration", "Variables", "Endpoints", "Dependencies"],
      ],
      ["Devices & Browsers", MonitorSmartphone],
      ["Project Tools", Plug],
      ["Readiness", ListChecks],
    ],
  },
  {
    name: "Execution",
    icon: Play,
    menus: [
      ["Test Runs", ClipboardList],
      ["Manual Testing", MousePointer2],
      ["Project Scripts", Terminal],
      ["UI Automation", PanelsTopLeft, ["Playwright", "Cypress", "Selenium"]],
      ["API Testing", SquareTerminal, ["HTTP Client", "Newman", "Manual API"]],
      ["Performance Testing", Gauge, ["JMeter", "k6"]],
      ["Security Testing", Fingerprint, ["Manual security", "OWASP ZAP"]],
      [
        "Accessibility Testing",
        Accessibility,
        ["Manual accessibility", "Lighthouse", "axe-core"],
      ],
      ["Compatibility Testing", Unplug],
      ["Defects", Bug],
      ["Evidence", Images],
    ],
  },
  {
    name: "Closure",
    icon: ClipboardList,
    menus: [
      ["Metrics & Analytics", ChartNoAxesCombined],
      ["Quality Gates", ShieldCheck],
      ["Release Decision", GitPullRequest],
      ["Reports", FileChartColumn],
      ["Lessons Learned", BookOpen],
      ["Archive", Archive],
    ],
  },
];
export const settings: Menu = [
  "Project Settings",
  Settings,
  ["Repositories", "CI Workflows", "MCP", "Workflow", "My Access"],
];
export const toolsIntegrations: Menu = ["Tools & Integrations", Plug];

export const assurancePages = [
  "Assurance Overview",
  "Assurance Editor",
  "Assurance Evidence Links",
  "Assurance Gaps",
  "Assurance Review",
  "Assurance Templates",
  "Assurance Snapshots",
] as const;
export const assuranceMenu: Menu = ["Assurance Case", ShieldQuestionMark, [...assurancePages]];
export const navigationLabel = (page: string) =>
  assurancePages.some(entry => entry === page) ? page.slice("Assurance ".length) : page;
