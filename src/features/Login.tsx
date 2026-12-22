import { supportsPasskey } from "./passkey";
import {
  discoverHost,
  findServer,
  hosted,
  chooseProject,
  projectSlug,
} from "../hosted";
import { useEffect, useState } from "react";
import { KeyRound, ArrowRight, FolderClosed, Eye, EyeOff } from "lucide-react";
import type { LocalProject } from "../projects";
import type { Payload } from "../workspace";

export function Login({
  invite,
  project,
  busy,
  act,
}: {
  project: LocalProject;
  invite?: string;
  busy?: string;
  act: (data: Payload) => Promise<void>;
}) {
  const [passwordMode, mode] = useState(!hosted);
  const [connection, setConnection] = useState("Checking host…");
  useEffect(() => {
    if (!discoverHost) return;
    let active = true;
    findServer()
      .then(() => {
        if (active)
          setConnection(
            "Open your invitation link or paste your one-time token.",
          );
      })
      .catch(() => {
        if (active)
          setConnection(
            "Server offline. Ask the QA Lead to start the server, then try signing in.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  const [show, reveal] = useState(false);
  const [username, choose] = useState("");
  if (!passwordMode)
    return (
      <div className="access">
        <h1>Join workspace</h1>
        <p role="status">
          {busy
            ? "Connecting…"
            : invite
              ? "Select Join workspace to use this one-time invite."
              : discoverHost
                ? connection
                : "Paste a one-time invite from your host."}
        </p>
        {supportsPasskey && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void act({ passkey: true })}
          >
            <KeyRound /> Use passkey
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const raw = String(data.get("invite") || "").trim();
            const link = raw.includes("#") && URL.canParse(raw, location.href)
              ? new URL(raw, location.href)
              : undefined;
            const token = link
              ? new URLSearchParams(link.hash.slice(1)).get("invite")
              : raw;
            if (token && /^[a-f0-9]{64}$/.test(token)) {
              if (link) chooseProject(link.searchParams.get("project") || "");
              void act({ invite: token, remember: data.has("remember") });
            } else {
              const field = e.currentTarget.querySelector("input")!;
              field.setCustomValidity("Enter a valid invite link or token.");
              field.reportValidity();
            }
          }}
        >
          <label>
            Invite link or token
            <input
              key={invite}
              defaultValue={invite}
              name="invite"
              type="password"
              required
              disabled={!!busy}
              autoComplete="off"
              onInput={(e) => e.currentTarget.setCustomValidity("")}
            />
          </label>
          <small>
            {supportsPasskey
              ? "After joining, save a passkey to return without another invite."
              : "This visit is temporary. Use a supported device on probem.syharipf.my.id to save a passkey."}
          </small>
          <label>
            <input type="checkbox" name="remember" disabled={!!busy} />
            Resume on this trusted browser for up to 8 hours
          </label>
          <button className="primary" disabled={!!busy}>
            Join workspace <ArrowRight />
          </button>
          <button type="button" disabled={!!busy} onClick={() => mode(true)}>
            Use username and password
          </button>
        </form>
      </div>
    );
  return (
    <div className="access">
      <span className="path">
        <FolderClosed />
        {project.folder || project.name}
      </span>
      <h1>Unlock {project.name}</h1>
      <p role="status">Use your project username and password.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          if (hosted) chooseProject(String(data.get("project") || ""));
          void act({
            username,
            password: data.get("password"),
            ...(!hosted && { personal: data.has("personal") }),
          });
        }}
      >
        {hosted && !discoverHost && (
          <label>
            Project (optional)
            <input
              disabled={!!busy}
              name="project"
              autoComplete="off"
              placeholder="main"
              defaultValue={projectSlug}
            />
          </label>
        )}
        <label>
          Username
          <input
            required
            autoComplete="username"
            value={username}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
        <label>
          Password
          <span className="password">
            <input
              required
              type={show ? "text" : "password"}
              name="password"
              minLength={10}
              autoComplete="current-password"
            />
            <button
              type="button"
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => reveal(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </span>
        </label>
        {!hosted && (
          <details>
            <summary>QA Lead · Reset project access</summary>
            <label className="convert">
              <input type="checkbox" name="personal" />
              Delete all project accounts and invitations and use this project
              without login. Anyone with access to this desktop account will be
              able to edit it.
            </label>
          </details>
        )}
        <button className="primary" disabled={!!busy}>
          Unlock project
          <ArrowRight />
        </button>
        {hosted && (
          <button type="button" disabled={!!busy} onClick={() => mode(false)}>
            Use an invitation
          </button>
        )}
      </form>
    </div>
  );
}
