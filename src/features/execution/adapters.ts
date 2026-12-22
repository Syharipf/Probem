type Adapter = {
  profile?: string;
  formats: Record<string, string>;
  key?: string;
  latency?: boolean;
  help: string;
};
const junitHelp =
  "Map each JUnit test with suite/classname/testcase. Use a non-latency case.";
export const adapters: Record<string, Adapter> = {
  Playwright: {
    profile: "playwright",
    formats: { pw: "Playwright JSON", junit: "Playwright JUnit XML" },
    help: "Map JSON results by project/suite/test or JUnit by suite/classname/testcase. JSON retains retry history.",
  },
  Cypress: {
    profile: "cypress",
    formats: { cypress: "Cypress JUnit XML" },
    help: junitHelp,
  },
  Selenium: {
    profile: "selenium",
    formats: { selenium: "Selenium JUnit XML" },
    help: junitHelp,
  },
  Newman: {
    profile: "newman",
    formats: { newman: "Newman JSON" },
    key: "newman",
    help: "Import the JSON run report from a Postman collection, not the collection definition. One result per run.",
  },
  JMeter: {
    profile: "jmeter",
    formats: { csv: "JMeter CSV JTL", jtl: "JMeter XML JTL" },
    latency: true,
    help: "Match labels to latency case keys. Passing requires five samples per label, p95 ≤ 300 ms and no failures. End CSV with # end or use <!-- end --> inside testResults for XML.",
  },
  k6: {
    profile: "k6",
    formats: { k6: "k6 summary JSON" },
    key: "k6",
    latency: true,
    help: "At least five HTTP requests, p95 ≤ 300 ms, zero failures and passing checks and thresholds. Raw samples are not required.",
  },
  Lighthouse: {
    profile: "lighthouse",
    formats: { lighthouse: "Lighthouse JSON" },
    key: "lighthouse",
    help: "Checks the accessibility category and scored audits. Review manual checks separately.",
  },
  "axe-core": {
    profile: "axe",
    formats: { axe: "axe-core JSON" },
    key: "axe",
    help: "Violations fail the case. Incomplete checks require review.",
  },
  "OWASP ZAP": {
    formats: { zap: "ZAP JSON" },
    key: "zap",
    help: "Import an existing report only. Low, medium or high alerts fail the case. Only aggregate counts are retained.",
  },
};
export const runnerPages = Object.keys(adapters).filter(
  (page) => adapters[page].profile,
);
export const sourcePages = new Map(
  Object.entries(adapters).flatMap(([page, a]) =>
    Object.keys(a.formats).map((format) => [format, page] as const),
  ),
);
export const manualCategories: Record<string, string> = {
  "Manual API": "API Testing",
  "Manual security": "Security Testing",
  "Manual accessibility": "Accessibility Testing",
};
export const manualPages = new Map(
  Object.entries(manualCategories).map(([page, category]) => [category, page]),
);
