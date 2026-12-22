import type { Payload, Workspace } from "../workspace";
export type RunnerImage = { name: string; id: string };
export type RunnerStatus = {
  ready: boolean;
  message: string;
  pin: string;
  source: "administrator" | "personal" | "none";
};
export type StageProps = {
  file?: import("./requirements/model").Store["file"];
  images?: () => Promise<RunnerImage[]>;
  runner?: (
    op: "status" | "pin" | "unpin",
    profile: string,
    image?: string,
  ) => Promise<RunnerStatus | null>;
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
  role === "personal" || role === "tester" || role === "lead";
export const canApprove = (role: string) =>
  role === "personal" || role === "lead";
