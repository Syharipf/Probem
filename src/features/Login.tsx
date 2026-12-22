import { useState } from "react";
import { ArrowRight, FolderClosed, Eye, EyeOff } from "lucide-react";
import type { LocalProject } from "../projects";
import type { Payload } from "../workspace";

export function Login({
  project,
  busy,
  act,
}: {
  project: LocalProject;
  busy?: string;
  act: (data: Payload) => Promise<void>;
}) {
  const [show, reveal] = useState(false);
  const [username, choose] = useState("");
  return (
    <div className="access">
      <span className="path">
        <FolderClosed />
        {project.folder || project.name}
      </span>
      <h1>Unlock {project.name}</h1>
      <p>Use your project account or the built-in username tester or lead.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void act({
            username,
            password: data.get("password"),
            personal: data.has("personal"),
          });
        }}
      >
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
        {username.trim().toLowerCase() === "lead" && (
          <label className="convert">
            <input type="checkbox" name="personal" />
            Delete all project accounts and use this project without login.
            Anyone with access to this desktop account will be able to edit it.
          </label>
        )}
        <button className="primary" disabled={!!busy}>
          Unlock project
          <ArrowRight />
        </button>
      </form>
    </div>
  );
}
