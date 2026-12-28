import type { Payload, Workspace } from "../workspace";
export type RunnerImage = { name: string; id: string };
export type RunnerStatus = {
  ready: boolean;
  message: string;
  pin: string;
  source: "administrator" | "device" | "personal" | "none";
  caseSelection?: boolean;
};
export type StageProps = {
  projectKey?: string;
  canSwitchRole?: boolean;
  file?: import("./requirements/model").Store["file"];
  loadCoverageTrend?: () => Promise<import("./requirements/trace").TraceSnapshot[]>;
  images?: () => Promise<RunnerImage[]>;
  runner?: (
    op: "status" | "device_status" | "pin" | "unpin",
    profile: string,
    image?: string,
  ) => Promise<RunnerStatus | null>;
  accounts?: <T>(op: string, data?: Payload) => Promise<T | null>;
  visible?: boolean;
  preferredRunner?: string;
  w: Workspace;
  page: string;
  role: string;
  busy: boolean;
  temporary: boolean;
  act: (op: string, data?: Payload) => Promise<boolean>;
  go: (page: string) => void;
  writing: (dirty: boolean) => void;
  guarded: boolean;
};

export const canTest = (role: string) =>
  role === "personal" || role === "tester" || role === "lead" || role === "owner";
export const canApprove = (role: string) =>
  role === "personal" || role === "lead" || role === "owner";

export function executionReady(state: Workspace["state"]) {
  const override = state.readinessOverride;
  return state.ready || !!override && override.build === state.build &&
    override.revision === state.revision && Date.parse(override.expires) > Date.now();
}
