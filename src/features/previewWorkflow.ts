import type {
  Case,
  Requirement,
  Workspace,
  Payload,
  Scope,
} from "../workspace";
import type { Planning } from "./planning/sections";

// Browser and unbound workspace sessions never issue a release decision.
export function previewWorkflow(items: Requirement[], cases: Case[]) {
  type State = Workspace["state"];
  const attempts: State["attempts"] = [];
  const defects: State["defects"] = [];
  const catalog: NonNullable<State["catalog"]> = {};
  let ready = false;
  let invalidated: string | undefined;
  function read(scope: Scope | undefined, planning: Planning): Workspace {
    const latest = new Map(attempts.map((a) => [a.case, a]));
    const results = [...latest.values()];
    const metrics = {
      total: items.filter((r) => !r.archived).length,
      mapped: new Set(cases.map((c) => c.req)).size,
      planned: cases.length,
      retries: attempts.length - latest.size,
      conclusive: results.filter((a) => ["pass", "fail"].includes(a.status))
        .length,
      passes: results.filter((a) => a.status === "pass").length,
    };
    return {
      state: {
        catalog: { ...catalog },
        planning,
        scope,
        plan: scope?.plan ?? "",
        build: scope?.build ?? "",
        revision: 1,
        approved: false,
        ready,
        invalidated,
        decision: "No-go",
        signoff: "",
        quality: {},
        waivers: [],
        requirements: [...items],
        cases: [...cases],
        attempts: [...attempts],
        defects: structuredClone(defects),
        metrics,
      },
      history: [],
      snapshots: [],
      draft: "",
      quality: [],
    };
  }
  async function command(op: string, data: Payload = {}) {
    if (op === "catalog") {
      const section = String(data.section);
      const rows = data.rows as Record<string, string>[];
      if (
        section === "configuration" &&
        Object.values(catalog)
          .flat()
          .some(
            (r) => r.environment && !rows.some((e) => e.id === r.environment),
          )
      )
        throw new Error("Unlink dependent records first.");
      catalog[section] = rows;
      return "Saved for this session";
    }
    if (op === "case") {
      if (
        !items.some((r) => !r.archived && r.id === data.req) ||
        cases.some((c) => c.key === data.key)
      )
        throw new Error("Check requirement and unique mapping key.");
      const { steps, preconditions, ...test } = data;
      const id = cases.length + 1;
      if (steps)
        catalog.caseDetails = [
          ...(catalog.caseDetails ?? []),
          {
            id: String(id),
            title: String(data.title),
            notes: String(steps),
            value: String(preconditions ?? ""),
          },
        ];
      cases.push({ ...(test as Omit<Case, "id">), id });
    } else if (op === "ready") {
      if (
        !["build", "access", "data", "target", "plugins"].every(
          (k) => data[k] === true,
        )
      )
        throw new Error("Complete all readiness checks.");
      ready = true;
      invalidated = undefined;
    } else if (op === "invalidate") {
      ready = false;
      invalidated = String(data.reason);
    } else if (!ready) throw new Error("Complete readiness first.");
    else if (op === "manual") {
      const c = cases.find((test) => test.id === data.case);
      const evidence = String(data.evidence ?? "").trim();
      const status = String(data.status);
      if (
        !c ||
        c.gate === "latency" ||
        !["pass", "fail", "blocked", "skipped"].includes(status) ||
        !evidence ||
        new TextEncoder().encode(evidence).length > 4096
      )
        throw new Error("Check case, status and evidence.");
      const id = attempts.length + 1;
      const previous = attempts.filter((a) => a.case === c.id).at(-1);
      attempts.push({
        id,
        case: c.id,
        status,
        evidence,
        category: data.category as string | undefined,
        retryOf: previous?.id,
        at: new Date().toISOString(),
        source: "manual",
        samples: [],
      });
      for (const d of defects)
        if (d.case === c.id && d.status === "ready-for-retest") {
          d.status = status === "pass" ? "closed" : "reopened";
          d.retest = id;
        }
    } else if (op === "defect") {
      const a = attempts.find((a) => a.id === data.attempt);
      if (
        !a ||
        a.status !== "fail" ||
        attempts.some((t) => t.case === a.case && t.id > a.id) ||
        !String(data.title ?? "").trim()
      )
        throw new Error("Select the latest failed attempt and enter a title.");
      defects.push({
        id: defects.length + 1,
        case: a.case,
        attempt: a.id,
        title: String(data.title),
        reproduction: data.reproduction as string | undefined,
        status: "open",
        createdAt: new Date().toISOString(),
        owner: data.owner as string | undefined,
        severity: data.severity as string | undefined,
      });
    } else if (op === "transition") {
      const d = defects.find((d) => d.id === data.id);
      const next: Record<string, string> = {
        open: "triaged",
        reopened: "triaged",
        triaged: "fixing",
        fixing: "ready-for-retest",
      };
      if (!d || !next[d.status]) throw new Error("Retest required.");
      d.status = next[d.status];
    } else throw new Error("Open a local project in Probem desktop.");
    return "Saved for this session";
  }
  return { command, read };
}
