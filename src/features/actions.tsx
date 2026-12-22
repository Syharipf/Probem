import type { ReactNode } from "react";
import type { Payload, Workspace } from "../workspace";
export type Props = {
  w: Workspace;
  page: string;
  go: (page: string) => void;
  lead: boolean;
  busy?: string;
  draft: string;
  act: (op: string, data?: Payload) => Promise<void>;
  edit: (body: string) => void;
  error: (text: string) => void;
};

type Entry =
  | "case"
  | "requirement"
  | "plan"
  | "manual"
  | "import"
  | "defect"
  | "waive"
  | "ready"
  | "invalidate"
  | "sign"
  | "run";
type Command =
  | "revise"
  | "draft"
  | "approve"
  | "transition"
  | "backup"
  | "export"
  | "snapshot";

// Reset only after the server returns a new record. A failed command can also refresh the workspace.
function entryKey(op: Entry, state: Workspace["state"]) {
  switch (op) {
    case "requirement":
      return state.requirements.length;
    case "case":
      return state.cases.length;
    case "defect":
      return state.defects.length;
    case "import":
    case "manual":
      return state.attempts.length;
    case "waive":
      return state.waivers.length;
    case "sign":
      return state.signoff;
    default:
      return state.revision;
  }
}
function payload(op: Entry, form: HTMLFormElement, quality: string[]): Payload {
  const fields = new FormData(form);
  const data: Payload = {};
  const encoder = new TextEncoder();
  for (const [key, raw] of fields) {
    if (typeof raw !== "string" || !raw.trim())
      throw new Error("Enter a value for " + key + ".");
    const value = raw.trim();
    const limit = key === "key" || quality.includes(key) ? 512 : 4096;
    if (encoder.encode(value).length > limit)
      throw new Error(key + " exceeds " + limit + " bytes.");
    if (op === "ready") data[key] = true;
    else if (["req", "case", "attempt"].includes(key)) {
      const id = Number(value);
      if (!Number.isSafeInteger(id) || id < 1)
        throw new Error("Select a valid " + key + ".");
      data[key] = id;
    } else data[key] = value;
  }
  if (op === "plan")
    return {
      build: data.build,
      plan: data.plan,
      quality: Object.fromEntries(quality.map((q) => [q, data[q] ?? ""])),
    };
  if (op === "waive") {
    const expiry = new Date(String(data.expires));
    if (!(expiry.getTime() > Date.now()))
      throw new Error("Choose an expiry in the future.");
    data.expires = expiry.toISOString();
  }
  return data;
}

export function actions({ w, busy, act, error }: Props) {
  function button(
    name: string,
    op: Command,
    data: Payload = {},
    disabled = false,
  ) {
    return (
      <button disabled={!!busy || disabled} onClick={() => void act(op, data)}>
        {name}
      </button>
    );
  }

  function form(op: Entry, label: string, fields: ReactNode, disabled = false) {
    return (
      <form
        key={op + entryKey(op, w.state)}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || disabled) return;
          try {
            void act(op, payload(op, event.currentTarget, w.quality));
          } catch (e) {
            error(e instanceof Error ? e.message : "Invalid form values");
          }
        }}
      >
        <fieldset disabled={disabled || !!busy}>
          {fields}
          <button className="primary">{label}</button>
        </fieldset>
      </form>
    );
  }
  return { button, form };
}
