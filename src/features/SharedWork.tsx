import { useRef, useState } from "react";
import { rpc } from "./cloudTransport";
import { CopyConfiguration, ProjectToken } from "./McpSetup";

type Finding = {
  id: string;
  title?: string;
  status: string;
  severity?: string;
  case?: string;
};
type EventRow = {
  id: string;
  defect: string;
  status: string;
  role: string;
  evidence?: string;
  at: string;
  image: boolean;
};
export type Collaboration = { board: Finding[]; activity: EventRow[] };
type Props = Collaboration & {
  project: string;
  role: string;
  version: number;
  mutate: (op: string, args: Record<string, unknown>, done: () => void) => void;
};
const advances = new Map([
  ["open", "Triage"],
  ["reopened", "Triage"],
  ["triaged", "Start fix"],
  ["fixing", "Ready for retest"],
]);

function CloudMcp({
  project,
  canWrite,
}: {
  project: string;
  canWrite: boolean;
}) {
  const [write, setWrite] = useState(false);
  const [pending, setPending] = useState(false);
  const config = JSON.stringify(
    {
      mcpServers: {
        ["probem-cloud-" + project]: {
          command: "probem",
          args: ["mcp", "--cloud", project, ...(write ? ["--write"] : [])],
        },
      },
    },
    null,
    2,
  );
  return (
    <details className="mcpSetup reqPage cloudMcp">
      <summary>Connect AI via cloud MCP</summary>
      <p>
        Use a Probem executable configured for this Supabase service. No project
        folder is required. Set the executable path if Probem is not on PATH.
      </p>
      <p>
        AI can read published reports and live defect statuses. Screenshots,
        private files and team notes stay outside MCP.
      </p>
      {canWrite && (
        <label className="cloudToggle">
          <input
            type="checkbox"
            checked={write}
            disabled={pending}
            onChange={(e) => setWrite(e.target.checked)}
          />
          Allow defect transitions up to ready for retest
        </label>
      )}
      <ProjectToken
        cloud
        key={String(write)}
        file={(op, data) =>
          rpc("cloud_token", {
            p_id: project,
            p_minutes: op === "mcp_issue" ? data?.durationMinutes : null,
            p_write: write,
          })
        }
        write={write}
        pending={pending}
        setPending={setPending}
      />
      <CopyConfiguration value={config} key={config} />
    </details>
  );
}

function Screenshot({ project, event }: { project: string; event: EventRow }) {
  const [image, setImage] = useState("");
  const [loading, wait] = useState(false);
  const [error, fail] = useState("");
  return (
    <>
      <button
        type="button"
        disabled={loading}
        aria-expanded={!!image}
        onClick={async () => {
          if (image) return setImage("");
          wait(true);
          fail("");
          try {
            const bytes = await rpc<string>("screenshot", {
              p_id: project,
              p_event: event.id,
            });
            if (!bytes) throw new Error("Screenshot unavailable.");
            setImage("data:image/jpeg;base64," + bytes);
          } catch (e) {
            fail(String(e));
          } finally {
            wait(false);
          }
        }}
      >
        {image ? "Hide screenshot" : loading ? "Loading…" : "View screenshot"}
      </button>
      {error && <small role="alert">{error}</small>}
      {image && <img alt={"Evidence for " + event.defect} src={image} />}
    </>
  );
}

// Re-encode a selected screenshot to discard metadata and limit the shared payload.
async function screenshot(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error("Choose a PNG, JPEG or WebP image up to 10 MiB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.84);
    if (result.length > 1398100)
      throw new Error("Crop the screenshot to fit the 1 MiB sharing limit.");
    return result;
  } finally {
    bitmap.close();
  }
}

function Update({
  item,
  role,
  version,
  mutate,
}: Pick<Props, "role" | "version" | "mutate"> & { item: Finding }) {
  const [message, setMessage] = useState("");
  const [image, preview] = useState("");
  const [loading, wait] = useState(false);
  const [error, fail] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [base, setBase] = useState<number>();
  const stale =
    base !== undefined && base !== version && !!(message || image || loading);
  const next = advances.get(item.status);
  const retest = item.status === "ready-for-retest" && role !== "developer";
  const send = (action: string) =>
    mutate(
      "finding",
      {
        p_version: version,
        p_ref: item.id,
        p_action: action,
        p_text: message.trim() || null,
        p_image: image.split(",")[1] ?? null,
      },
      () => {
        setMessage("");
        preview("");
        setBase(undefined);
        fail("");
        if (inputRef.current) inputRef.current.value = "";
      },
    );
  return (
    <div className="sharedUpdate">
      <label>
        Evidence or update
        <textarea
          value={message}
          onChange={(e) => {
            if (!message && !image) setBase(version);
            setMessage(e.target.value);
          }}
          maxLength={4000}
          placeholder="Describe what you observed. Retests require a result."
        />
      </label>
      <label>
        Screenshot (optional)
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={loading}
          onChange={async (e) => {
            if (!message && !image) setBase(version);
            const input = e.currentTarget;
            const file = input.files?.[0];
            preview("");
            fail("");
            if (!file) return;
            wait(true);
            try {
              preview(await screenshot(file));
            } catch (err) {
              fail(String(err));
              input.value = "";
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {image && (
        <img src={image} alt="Screenshot to share with project members" />
      )}
      <small>
        Visible to all members. Remove credentials and personal information
        before sharing.
      </small>
      {stale && (
        <p role="alert">
          The project changed. Review the latest status before sharing your
          draft.{" "}
          <button type="button" onClick={() => setBase(version)}>
            Use version {version}
          </button>
        </p>
      )}
      <div className="mcpTokenActions">
        <button
          disabled={stale || loading || !message.trim()}
          onClick={() => send("evidence")}
        >
          Share evidence
        </button>
        {next && (
          <button
            className="primary"
            disabled={stale || loading || (!!image && !message.trim())}
            onClick={() => send("advance")}
          >
            {next}
          </button>
        )}
        {retest && (
          <>
            <button
              disabled={stale || loading || !message.trim()}
              onClick={() => send("fail")}
            >
              Failed · Reopen
            </button>
            <button
              className="primary"
              disabled={stale || loading || !message.trim()}
              onClick={() => send("pass")}
            >
              Passed · Close
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function SharedWork({
  project,
  role,
  board,
  activity,
  mutate,
  version,
}: Props) {
  const canWrite = ["owner", "tester", "developer"].includes(role);
  return (
    <>
      <CloudMcp project={project} canWrite={canWrite} />
      <section className="sharedWork">
        <h3>Live defects · {board.length}</h3>
        <small>
          Cloud version {version} · Updates here do not change the desktop
          baseline or release decision.
        </small>
        {!board.length && <p>No defects in the published revision.</p>}
        {board.map((item) => (
          <details key={item.id}>
            <summary>
              {item.id} · {item.title || item.case}{" "}
              <strong>{item.status.replaceAll("-", " ")}</strong>
            </summary>
            <small>
              {item.case} · {item.severity || "Unrated"}
            </small>
            {canWrite && (
              <Update
                item={item}
                role={role}
                version={version}
                mutate={mutate}
              />
            )}
          </details>
        ))}
        {activity.length > 0 && (
          <details>
            <summary>Recent activity and evidence · {activity.length}</summary>
            {activity.map((event) => (
              <article key={event.id}>
                <strong>
                  {event.defect} · {event.status.replaceAll("-", " ")}
                </strong>
                <small>
                  {event.role} · {new Date(event.at).toLocaleString()}
                </small>
                {event.evidence && <p>{event.evidence}</p>}
                {event.image && <Screenshot project={project} event={event} />}
              </article>
            ))}
          </details>
        )}
      </section>
    </>
  );
}
