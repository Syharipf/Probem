import { useEffect, useId, useRef, useState } from "react";
import { hosted, mcpEndpoint } from "../hosted";
import { Copy, Check, RefreshCw } from "lucide-react";
import type { StageProps } from "./stage";
import { labels } from "./TeamAccess";
import { Picker } from "./requirements/Picker";
import "./mcpSetup.css";

const lifetimes: Record<string, number> = {
  "1 day": 1440,
  "1 week": 7 * 1440,
  "1 month": 30 * 1440,
  "3 months": 90 * 1440,
  "6 months": 180 * 1440,
  "1 year": 365 * 1440,
};
const timeUnits = new Map([["Minutes", 1], ["Hours", 60], ["Days", 1440]]);

export function tokenMinutes(duration: string, amount: string, unit: string) {
  if (duration !== "Custom") return Object.hasOwn(lifetimes, duration) ? lifetimes[duration] : undefined;
  if (!/^[0-9]+$/.test(amount)) return;
  const minutes = Number(amount) * (timeUnits.get(unit) ?? 0);
  if (minutes >= 1 && minutes <= lifetimes["1 year"]) return minutes;
}

type Setup = { command: string; project: string } | { url: string };

export function CopyConfiguration({
  value,
  guided = false,
}: {
  value: string;
  guided?: boolean;
}) {
  useEffect(() => setMessage(""), [value]);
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
        <h2>{guided ? "2 · Connect your client" : "MCP configuration"}</h2>
        <span role="status">{message}</span>
        <button type="button" onClick={copy}>
          {message === "Copied" ? <Check /> : <Copy />} Copy configuration
        </button>
      </div>
      <p>
        Merge this entry into <code>mcpServers</code> in your client’s JSON
        configuration.{" "}
        {hosted
          ? "For manual setup use Streamable HTTP with the URL below."
          : "For manual setup use stdio with the command and arguments below."}
      </p>
      <pre ref={code} tabIndex={0} aria-label="MCP configuration">
        <code>{value}</code>
      </pre>
    </section>
  );
}

type Access = { file: NonNullable<StageProps["file"]>; role: string; canSwitchRole?: boolean };
const allowsWrites = (role: string) => ["personal", "owner", "lead", "tester", "developer"].includes(role);
type TokenStatus = { role: string; write: boolean; expiresAt: number };

export function ProjectToken({
  cloud = false,
  ci = false,
  ownerRole,
  current,
  file,
  write,
  pending,
  setPending,
}: Pick<Access, "file"> & {
  cloud?: boolean;
  ci?: boolean;
  ownerRole?: string;
  current?: TokenStatus | null;
  write: boolean;
  pending: boolean;
  setPending: (value: boolean) => void;
}) {
  const [token, setToken] = useState("");
  const [issuedWrite, setIssuedWrite] = useState(false);
  const [active, setActive] = useState(current);
  const [expiresAt, setExpiresAt] = useState(current?.expiresAt);
  const ciRestricted = ci && !!ownerRole && ownerRole !== "owner";
  const [duration, setDuration] = useState("1 day");
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState("Days");
  const [issuedMinutes, setIssuedMinutes] = useState<number>();
  const durationMinutes = tokenMinutes(duration, amount, unit);
  const limit = lifetimes["1 year"] / timeUnits.get(unit)!;
  const hint = useId();
  const [message, notify] = useState("");
  const [error, fail] = useState("");
  const [show, reveal] = useState(false);
  async function applyRole() {
    if (!ownerRole || !active || ci) return;
    setPending(true);
    fail("");
    notify("");
    try {
      await file("switch_role", { role: ownerRole });
      const status = await file<TokenStatus>("mcp_status");
      setActive(status);
      setExpiresAt(status?.expiresAt);
    } catch (e) {
      fail(String(e));
    } finally {
      setPending(false);
    }
  }
  async function change(issue: boolean) {
    setPending(true);
    notify("");
    fail("");
    reveal(false);
    try {
      if (issue) {
        if (!durationMinutes) return;
        const grant = await file<{ token: string; expiresAt: number }>(
          ci ? "ci_issue" : "mcp_issue",
          { write, durationMinutes },
        );
        if (!grant?.token) throw new Error("Could not issue a token.");
        setIssuedWrite(write);
        setIssuedMinutes(durationMinutes);
        if (ownerRole && !ci) setActive({ role: ownerRole, write, expiresAt: grant.expiresAt });
        setToken(grant.token);
        setExpiresAt(grant.expiresAt);
        notify("Token issued.");
      } else {
        await file(ci ? "ci_revoke" : "mcp_revoke");
        setActive(null);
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
      <h2>{ci ? "CI import token" : cloud ? "Project token" : "1 · Create a project token"}</h2>
      {ownerRole && !ci && (
        <>
          <p role="status">
            {active ? (
              <>MCP role · {labels[active.role]} · {active.write
                ? allowsWrites(active.role) ? "Writes limited to this role" : "Read only (write token)"
                : "Read-only token"}</>
            ) : "No active MCP token."}
          </p>
          {active && active.role !== ownerRole && (
            <>
              <p>
                Your session uses {labels[ownerRole]}. Applying it {active.write && allowsWrites(ownerRole)
                  ? "allows this token to write within that role’s permissions."
                  : "limits this token to reading."}
              </p>
              <button type="button" disabled={pending} onClick={applyRole}>
                Apply current role to MCP
              </button>
            </>
          )}
          <p>
            Switching roles keeps the same token for this project on {hosted ? "web" : "desktop"}.
            The last role stays in effect after sign-out or restart. Read-only tokens always stay read-only.
          </p>
        </>
      )}
      {ciRestricted && <p>Switch to Installation owner to issue a CI token.</p>}
      <p>
        One {hosted && "web "}token per account in this project. Issuing a token
        replaces the previous one. Token scope and lifetime settings apply to new tokens only.
      </p>
      <p>
        {ci ? (
          <>Set <code>PROBEM_CI_TOKEN</code> in the job that runs <code>probem import-report</code>.</>
        ) : hosted ? (
          <>
            Save the token in your client’s secret manager and send it in the{" "}
            <code>Authorization</code> header as{" "}
            <code>Bearer &lt;token&gt;</code>. Desktop tokens are separate.
          </>
        ) : (
          <>
            Set <code>PROBEM_MCP_TOKEN</code> for this MCP server only, then
            restart the connection. Both read and write access require a token.{" "}
            {!cloud && "Issue a new token after moving the folder."}
          </>
        )}{" "}
        Keep the token out of chat and shared configuration files.
      </p>
      <div className="mcpDuration">
        Token lifetime
        <Picker
          label="Token lifetime"
          options={[...Object.keys(lifetimes), "Custom"]}
          value={duration}
          disabled={pending}
          onChange={setDuration}
        />
      </div>
      {duration === "Custom" && (
        <div className="mcpCustomDuration">
          <label>
            Amount
            <input type="text" inputMode="numeric" value={amount} disabled={pending}
              aria-invalid={!durationMinutes} aria-describedby={hint}
              onChange={event => setAmount(event.target.value)} />
          </label>
          <div>
            Unit
            <Picker label="Unit" options={[...timeUnits.keys()]} value={unit}
              disabled={pending} onChange={setUnit} />
          </div>
          <small id={hint} role={durationMinutes ? undefined : "alert"}>
            Enter a whole number from 1 to {limit} ({unit.toLowerCase()}).
          </small>
        </div>
      )}
      <p>Tokens expire after at most one year. Issue a new token to extend access.</p>
      {typeof expiresAt === "number" && (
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
          disabled={pending || ciRestricted || !durationMinutes}
          onClick={() => change(true)}
        >
          {token || active ? "Replace" : "Issue"} {write ? "write" : "read-only"} token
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
      {token && (
        <small role="status">
          Issued access · {issuedWrite ? "Read and write" : "Read only"}
          {(issuedWrite !== write || issuedMinutes !== durationMinutes) &&
            " · Replace the token to apply your new selection."}
        </small>
      )}
      {show && token && <pre tabIndex={0}>{token}</pre>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function ConnectionPrompt({ remote }: { remote: boolean }) {
  const prompt = [
    "Use Probem MCP to summarize the project with probem_overview and list the first five requirements with their IDs, titles and statuses using probem_list.",
    remote
      ? "Use the project's Streamable HTTP connection."
      : "If the tools are unavailable, follow the MCP instructions in this project's AGENTS.md if available.",
    "Keep the token private.",
  ].join(" ");
  const [status, notify] = useState("");
  return (
    <section>
      <div className="reqHeader">
        <h2>3 · Test in chat</h2>
        <span role="status">{status}</span>
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(prompt);
            notify("Copied");
          } catch {
            notify("Select and copy the prompt below.");
          }
        }}>
          <Copy /> Copy prompt
        </button>
      </div>
      <p>Paste this into your connected AI client.{remote && " Keep the workspace server running."}</p>
      <pre tabIndex={0}>{prompt}</pre>
    </section>
  );
}

function Configuration({ role, file, canSwitchRole, current, ...setup }: Setup & Access & { current?: TokenStatus | null }) {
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
  const folder = remote
    ? "web"
    : (project.split(/[/\\]/).filter(Boolean).at(-1) ?? "");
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
      <div className="mcpContext">
        <strong>{project}</strong>
        <span>{remote ? "Streamable HTTP" : "Local · stdio"}</span>
        <span>
          {labels[role] ?? "Personal"}
        </span>
      </div>
      <section>
        <h2>{canSwitchRole ? "Access for a new token" : "Project access"}</h2>
        {allowsWrites(role) && (
          <label className="mcpWrite">
            <input
              type="checkbox"
              checked={write}
              disabled={pending}
              onChange={(event) => allowWrite(event.target.checked)}
            />
            {remote
              ? "Allow write access for this token"
              : "Include write access in configuration"}
          </label>
        )}
        <p>
          {write
            ? ["lead", "owner"].includes(role)
              ? "Full MCP access, including all Tester tools and defect status changes."
              : role === "developer"
                ? "Read project data and advance defect status through ready for retest."
                : "Read and write access. Use this configuration with a client you trust to add project records."
            : remote
              ? role === "pm"
                ? "Product Managers have read-only MCP access."
                : "Read-only access."
              : role === "pm"
                ? "Product Managers have read-only MCP access. The desktop window can be closed."
                : "Read-only access. The desktop window can be closed."}
        </p>
      </section>
      <ProjectToken
        file={file}
        ownerRole={canSwitchRole ? role : undefined}
        current={current}
        write={write}
        pending={pending}
        setPending={setPending}
      />
      {!remote && ["personal", "owner", "lead", "tester"].includes(role) && (
        <ProjectToken ci ownerRole={canSwitchRole ? role : undefined} file={file} write pending={pending} setPending={setPending} />
      )}
      <CopyConfiguration value={config} guided />
      <ConnectionPrompt remote={remote} />
    </>
  );
}

export function McpSetup({
  file,
  role,
  canSwitchRole,
  visible = true,
  act,
  busy,
  guarded,
}: StageProps) {
  const [setup, setSetup] = useState<Setup & { current?: TokenStatus | null }>();
  const [error, fail] = useState("");
  const [refreshed, setRefreshed] = useState(false);
  useEffect(() => {
    if (!file || !visible) return;
    let active = true;
    setSetup(undefined);
    fail("");
    Promise.all([
      hosted ? { url: mcpEndpoint() } : file<Setup>("mcp_setup"),
      canSwitchRole ? file<TokenStatus>("mcp_status") : undefined,
    ])
      .then(([result, current]) => {
        if (!active) return;
        if (result) setSetup({ ...result, current });
        else fail("Cannot load MCP setup.");
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [file, role, visible, canSwitchRole]);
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
            <RefreshCw /> Refresh project data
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
          canSwitchRole={canSwitchRole}
        />
      ) : (
        <p role="status">Loading project settings…</p>
      )}
    </section>
  );
}
