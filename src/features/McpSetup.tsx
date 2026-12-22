import { useEffect, useRef, useState } from "react";
import { hosted, mcpEndpoint } from "../hosted";
import { Copy } from "lucide-react";
import type { StageProps } from "./stage";
import { Picker } from "./requirements/Picker";
import "./mcpSetup.css";

const timeUnits = new Map([
  ["Minutes", 1],
  ["Hours", 60],
  ["Days", 1440],
]);

type Setup = { command: string; project: string } | { url: string };

export function CopyConfiguration({ value }: { value: string }) {
  const code = useRef<HTMLPreElement>(null);
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied");
    } catch {
      if (code.current) {
        const range = document.createRange();
        range.selectNodeContents(code.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setMessage("Copy the selected text manually.");
    }
  }
  return (
    <section>
      <div className="reqHeader">
        <h2>MCP configuration</h2>
        <span role="status">{message}</span>
        <button type="button" onClick={copy}>
          <Copy /> Copy configuration
        </button>
      </div>
      <p>
        Merge this entry into <code>mcpServers</code> if your harness uses that
        format.{" "}
        {hosted
          ? "Otherwise, select Streamable HTTP and use the URL shown below."
          : "Otherwise, use the executable and arguments shown in the JSON."}
      </p>
      <pre ref={code} tabIndex={0} aria-label="MCP configuration">
        <code>{value}</code>
      </pre>
    </section>
  );
}

type Access = { file: NonNullable<StageProps["file"]>; role: string };

export function ProjectToken({
  cloud = false,
  file,
  write,
  pending,
  setPending,
}: Pick<Access, "file"> & {
  cloud?: boolean;
  write: boolean;
  pending: boolean;
  setPending: (value: boolean) => void;
}) {
  const [token, setToken] = useState("");
  const [expiresAt, setExpiresAt] = useState<number>();
  const [duration, setDuration] = useState("24");
  const [unitName, setUnit] = useState("Hours");
  const unit = timeUnits.get(unitName)!;
  const limit = (365 * 24 * 60) / unit;
  const valid =
    /^[0-9]+$/.test(duration) &&
    Number(duration) >= 1 &&
    Number(duration) <= limit;
  const [message, notify] = useState("");
  const [error, fail] = useState("");
  const [show, reveal] = useState(false);
  async function change(issue: boolean) {
    setPending(true);
    notify("");
    fail("");
    reveal(false);
    try {
      if (issue) {
        if (!valid) return;
        const grant = await file<{ token: string; expiresAt: number }>(
          "mcp_issue",
          { write, durationMinutes: Number(duration) * unit },
        );
        if (!grant?.token) throw new Error("Could not issue a token.");
        setToken(grant.token);
        setExpiresAt(grant.expiresAt);
        notify("Token issued.");
      } else {
        await file("mcp_revoke");
        setToken("");
        setExpiresAt(undefined);
        notify("Project token revoked.");
      }
    } catch (e) {
      fail(String(e));
    } finally {
      setPending(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      notify("Token copied.");
      fail("");
    } catch {
      fail("Clipboard unavailable. Reveal the token and copy it manually.");
    }
  }
  return (
    <section>
      <h2>Project token</h2>
      <p>
        One {hosted && "web "}token per account in this project. Issuing a token replaces the
        previous one. Access and lifetime changes apply only when you issue a
        new token.
      </p>
      <p>
        {hosted ? (
          <>
            Save the token in your client’s secret manager and send it in the{" "}
            <code>Authorization</code> header as <code>Bearer &lt;token&gt;</code>.
            The configuration below omits credentials. Desktop tokens are separate.
          </>
        ) : (
          <>
            Set <code>PROBEM_MCP_TOKEN</code> for this MCP server only, then restart
            the connection. Both read and write access require a token.{" "}
            {!cloud && "Issue a new token after moving the folder."}
          </>
        )}{" "}
        Keep the token out of chat and shared configuration files.
      </p>
      <div className="mcpDuration">
        <label>
          Token lifetime
          <input
            type="number"
            min={1}
            max={limit}
            step={1}
            disabled={pending}
            value={duration}
            aria-invalid={!valid}
            onChange={(event) => setDuration(event.target.value)}
          />
        </label>
        <div>
          Unit
          <Picker
            label="Unit"
            options={[...timeUnits.keys()]}
            value={unitName}
            disabled={pending}
            onChange={setUnit}
          />
        </div>
      </div>
      {!valid && <p role="alert">Enter a whole number from 1 to {limit}.</p>}
      {expiresAt && (
        <p>
          Issued token expires{" "}
          <time dateTime={new Date(expiresAt * 1000).toISOString()}>
            {new Date(expiresAt * 1000).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "long",
            })}
          </time>
        </p>
      )}
      <div className="mcpTokenActions">
        <button
          className="primary"
          disabled={pending || !valid}
          onClick={() => change(true)}
        >
          Issue {write ? "write" : "read-only"} token
        </button>
        <button disabled={pending} onClick={() => change(false)}>
          Revoke my token
        </button>
        {token && (
          <>
            <button disabled={pending} onClick={copy}>
              <Copy /> Copy token
            </button>
            <button disabled={pending} onClick={() => reveal(!show)}>
              {show ? "Hide" : "Reveal"} token
            </button>
          </>
        )}
      </div>
      {show && token && <pre tabIndex={0}>{token}</pre>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Configuration({ role, file, ...setup }: Setup & Access) {
  const remote = "url" in setup;
  const project = remote ? setup.url : setup.project;
  const team = role !== "personal";
  const [pending, setPending] = useState(false);
  const [write, allowWrite] = useState(false);
  const args = [
    "mcp",
    "--project",
    project,
    ...(team ? ["--team"] : []),
    ...(write ? ["--write"] : []),
  ];
  const folder = remote ? "web" : project.split(/[/\\]/).filter(Boolean).at(-1) ?? "";
  const label = folder
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  // Distinguish projects with the same display name.
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(project)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  const name = ["probem", label, hash.toString(36)].filter(Boolean).join("-");
  const config = JSON.stringify(
    {
      mcpServers: {
        [name]: remote
          ? { type: "http", url: setup.url }
          : { command: setup.command, args },
      },
    },
    null,
    2,
  );
  return (
    <>
      {remote ? (
        <p>
          Connect your AI client using Streamable HTTP. Keep the workspace
          server running. You can close this browser after setup.
        </p>
      ) : (
        <p>
          Use the same Probem executable for all projects. Each local MCP
          connection uses <code>--project</code> to open one folder. This applies
          to every role. Add a separate server entry and token for each project.
        </p>
      )}
      <p>
        {remote ? "Server URL" : "Project folder"} <strong>{project}</strong>
        <br />
        Current role{" "}
        <strong>
          {role === "lead" ? "QA Lead" : role[0].toUpperCase() + role.slice(1)}
        </strong>
      </p>
      {(!team || role === "lead" || role === "developer" || role === "tester") && (
        <label className="mcpWrite">
          <input
            type="checkbox"
            checked={write}
            disabled={pending}
            onChange={(event) => allowWrite(event.target.checked)}
          />
          {remote ? "Allow write access for this token" : "Include write access in configuration"}
        </label>
      )}
      <p>
        {write
          ? role === "lead"
            ? "Full MCP access, including all Tester tools and defect status changes."
            : role === "developer"
              ? "Read project data and advance defect status through ready for retest."
              : "Read and write access. Use this configuration with a client you trust to add project records."
          : remote
            ? "Read-only access."
            : "Read-only access. The desktop window can be closed."}
      </p>
      <ProjectToken
        key={String(write)}
        file={file}
        write={write}
        pending={pending}
        setPending={setPending}
      />
      <CopyConfiguration key={config} value={config} />
    </>
  );
}

export function McpSetup({
  file,
  role,
  visible = true,
  act,
  busy,
  guarded,
}: StageProps) {
  const [setup, setSetup] = useState<Setup>();
  const [error, fail] = useState("");
  const [refreshed, setRefreshed] = useState(false);
  useEffect(() => {
    if (!file || !visible) return;
    if (hosted) {
      setSetup({ url: mcpEndpoint() });
      return;
    }
    let active = true;
    setSetup(undefined);
    fail("");
    file<Setup>("mcp_setup")
      .then((result) => {
        if (!active) return;
        if (result) setSetup(result);
        else fail("Cannot load MCP setup.");
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [file, role, visible]);
  return (
    <section className="execPage mcpSetup">
      <div className="reqHeader">
        <h1>MCP setup</h1>
        {setup && (
          <button
            type="button"
            disabled={busy || guarded}
            title={guarded ? "Save or discard open edits first" : undefined}
            onClick={async () => {
              setRefreshed(false);
              setRefreshed(await act("read"));
            }}
          >
            Refresh project data
          </button>
        )}
      </div>
      {refreshed && <p role="status">Project data refreshed.</p>}
      {!visible ? null : !file ? (
        <p>Open a project folder in the desktop app to configure MCP.</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : setup ? (
        <Configuration
          key={("url" in setup ? setup.url : setup.project) + role}
          {...setup}
          file={file}
          role={role}
        />
      ) : (
        <p role="status">Loading project settings…</p>
      )}
    </section>
  );
}
