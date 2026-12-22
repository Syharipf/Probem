import { hosted } from "../../hosted";
import { canTest } from "../stage";
import {
  call,
  type Requirement,
  type Case,
  type Scope,
  type Workspace,
  type Payload,
  type Session,
} from "../../workspace";
import { previewWorkflow } from "../previewWorkflow";
import type { Planning } from "../planning/sections";
import type { Store, RecordSet } from "./model";

export function desktopStore(project: string, session: Session): Store {
  let version: number | undefined;
  const request = <T>(op: string, data: Payload = {}) =>
    call<T>(project, session.token, op, { ...data, version });
  async function write(data: Payload) {
    const saved = await request<{ id: number; version: number }>(
      "requirement",
      data,
    );
    version = saved.version;
    return saved.id;
  }
  return {
    role: session.role,
    command: (op, data) => request<string>(op, data),
    async savePlanning(section, rows) {
      await request("planning", { section, rows });
    },
    async saveScope({ plan, build, ...scope }) {
      await request("scope", { scope, plan, build });
    },
    async read() {
      const readAt = Date.now();
      const workspace = await request<Workspace>("read");
      const { state } = workspace;
      version = state.version;
      return {
        workspace,
        readAt,
        items: state.requirements,
        scope: {
          ...(state.scope ?? {
            objectives: "",
            included: "",
            excluded: "",
            assumptions: "",
            requirements: [],
          }),
          plan: state.plan,
          build: state.build,
        },
        planning: state.planning,
        quality: state.quality,
        cases: state.cases,
        attempts: state.attempts,
        defects: state.defects,
        revision: state.revision,
        version,
        locked:
          session.role !== "personal" &&
          (state.approved || !canTest(session.role)),
      };
    },
    async addCase(test) {
      await request("case", test);
    },
    save: (draft, id) => write({ ...draft, id }),
    async updateAnalysis(id, patch) {
      await write({ id, ...patch });
    },
    async bulk(ids, change) {
      await request("requirements_bulk", { ids, ...change });
    },
    async importRows(items) {
      await request("requirements_import", { items });
    },
    accounts: request,
    file: hosted ? undefined : request,
    images: () => request("runner_images"),
    runner: (op, profile, image) => request("runner_" + op, { profile, image }),
  };
}

// Workspace without a local project is an explicitly temporary scratch list.
export function temporaryStore(): Store {
  const items: Requirement[] = [];
  let planning: Planning = {};
  let scope: Scope | undefined;
  const cases: Case[] = [];
  const preview = previewWorkflow(items, cases);
  const history: Workspace["history"] = [];
  function log(op: string, detail = "") {
    history.unshift({
      id: (history[0]?.id ?? 0) + 1,
      op,
      detail,
      role: "personal",
      at: new Date().toISOString(),
    });
    history.length = Math.min(history.length, 200);
  }
  function update(id: number, patch: Partial<Requirement>) {
    const before = items[id - 1];
    const next = { ...before, ...patch, id };
    const at = new Date().toISOString();
    const changes: Record<string, string> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (
        JSON.stringify(before?.[key as keyof Requirement]) !==
        JSON.stringify(value)
      )
        changes[key] =
          Array.isArray(value) &&
          ["criteria", "risks", "clarifications"].includes(key)
            ? (key === "criteria"
                ? "Acceptance criteria"
                : key === "risks"
                  ? "Risks"
                  : "Clarifications") +
              " updated (" +
              value.length +
              " total)"
            : key === "testability"
              ? "Testability assessment updated"
              : String(value);
    }
    const history = before?.history ?? [];
    items[id - 1] = {
      ...next,
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
      history: [
        ...history,
        { at, version: history.length + 1, actor: "Workspace", changes },
      ],
    };
  }
  return {
    role: "personal",
    async command(op, data) {
      const message = await preview.command(op, data);
      log(op, String(data?.section ?? data?.category ?? ""));
      return message;
    },
    async savePlanning(section, rows) {
      planning = { ...planning, [section]: rows };
      log("planning", section);
    },
    async saveScope(value) {
      scope = value;
      log("scope");
    },
    async read(): Promise<RecordSet> {
      const workspace = preview.read(scope, planning);
      workspace.history = history.slice();
      return {
        workspace,
        items: [...items],
        planning,
        scope,
        cases: [...cases],
        revision: 1,
        attempts: workspace.state.attempts,
        defects: workspace.state.defects,
        locked: false,
      };
    },
    async addCase(test) {
      if (!items.some((r) => !r.archived && r.id === test.req))
        throw new Error("Unknown requirement");
      if (cases.some((c) => c.key === test.key))
        throw new Error("Mapping key already used");
      cases.push({ ...test, id: cases.length + 1 });
      log("case");
    },
    async updateAnalysis(id, patch) {
      if (
        "risks" in patch &&
        planning.mitigation?.some(
          (row) =>
            row.risk?.startsWith(id + ":") &&
            !patch.risks.some((r) => row.risk === id + ":" + r.id),
        )
      )
        throw new Error(
          "Unlink the risk in Risk Mitigation before deleting it.",
        );
      if ("clarifications" in patch) {
        const at = new Date().toISOString();
        const previous = items[id - 1].clarifications ?? [];
        const clarifications = patch.clarifications.map((q) => {
          const old = previous.find((r) => r.id === q.id);
          return old === q
            ? q
            : { ...q, createdAt: old?.createdAt ?? at, updatedAt: at };
        });
        update(id, { clarifications });
      } else update(id, patch);
      log("requirement");
    },
    async save(draft, id = items.length + 1) {
      update(id, draft);
      log("requirement");
      return id;
    },
    async bulk(ids, change) {
      if (change.archived && cases.some((c) => ids.includes(c.req)))
        throw new Error("Cannot archive requirements linked to test cases");
      for (const id of ids) update(id, change);
      log("requirements_bulk");
    },
  };
}
