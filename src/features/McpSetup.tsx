import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import type { StageProps } from "./stage";
import "./mcpSetup.css";

type Setup = { command: string; project: string };

function CopyConfiguration({ value }: { value: string }) {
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
        format. Otherwise, use the executable and arguments shown in the JSON.
      </p>
      <pre ref={code} tabIndex={0} aria-label="MCP configuration">
        <code>{value}</code>
      </pre>
    </section>
  );
}

type Access = { file: NonNullable<StageProps["file"]>; role: string };

function ProjectToken({
  file,
  write,
  pending,
  setPending,
}: Pick<Access, "file"> & {
  write: boolean;
  pending: boolean;
  setPending: (value: boolean) => void;
}) {
  const [token, setToken] = useState("");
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
        const grant = await file<{ token: string }>("mcp_issue", { write });
        if (!grant?.token) throw new Error("Could not issue a token.");
        setToken(grant.token);
        notify("Token issued for 24 hours.");
      } else {
        await file("mcp_revoke");
        setToken("");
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
        One token per account in this project folder. Issuing a token replaces
        the previous one and grants the selected access for 24 hours. Changing
        the checkbox alone does not change an existing token.
      </p>
      <p>
        Set <code>PROBEM_MCP_TOKEN</code> for this MCP server only, then restart
        the connection. Both read and write access require a token. Issue a new
        token after moving the folder. Keep it out of chat and shared
        configuration files.
      </p>
      <div className="mcpTokenActions">
        <button
          className="primary"
          disabled={pending}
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

function Configuration({ command, project, role, file }: Setup & Access) {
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
  const folder = project.split(/[/\\]/).filter(Boolean).at(-1) ?? "";
  const label = folder
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  // Hash the full path so same-named folders can be registered together.
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(project)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  const name = ["probem", label, hash.toString(36)].filter(Boolean).join("-");
  const config = JSON.stringify(
    { mcpServers: { [name]: { command, args } } },
    null,
    2,
  );
  return (
    <>
      <p>
        Connect any harness that supports local MCP over STDIO. The harness
        starts Probem on the machine that has the executable and project folder.
      </p>
      <p>
        Project folder <strong>{project}</strong>
      </p>
      {(!team || role === "developer" || role === "tester") && (
        <label className="mcpWrite">
          <input
            type="checkbox"
            checked={write}
            disabled={pending}
            onChange={(event) => allowWrite(event.target.checked)}
          />
          Include write access in configuration
        </label>
      )}
      <p>
        {write
          ? role === "developer"
            ? "Read project data and advance defect status through ready for retest."
            : "Read and write access. Use this configuration with a client you trust to add project records."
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
          key={setup.project + role}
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
