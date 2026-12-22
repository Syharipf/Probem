import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  FolderGit2,
  FolderPlus,
  Link2Off,
  Play,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import type { StageProps } from "./stage";
import "./repositories.css";

const modes = {
  single: "Single Repository",
  qa: "Dedicated QA Repository",
  linked: "Multiple Repositories",
};
type Profile = "local" | "staging" | "production";
type Config = { mode: keyof typeof modes; active: Profile } & Record<
  Profile,
  { base: string; api: string }
>;
type Component = { path: string; name: string; scripts: string[] };
type Repository = {
  id: string;
  name: string;
  path: string;
  available: boolean;
  components: Component[];
};
type Result = {
  success: boolean;
  exitCode: number | null;
  output: string;
  truncated: boolean;
  timedOut: boolean;
};
type Run = { label: string; result?: Result; error?: string };

function ScriptOutput({ run, dismiss }: { run: Run; dismiss: () => void }) {
  const { result, error } = run;
  const output = useRef<HTMLElement>(null);
  useEffect(() => {
    output.current?.scrollIntoView({ block: "nearest" });
  }, [run]);
  const status = error
    ? "Could not run"
    : !result
      ? "Running…"
      : result.timedOut
        ? "Timed out"
        : result.success
          ? "Succeeded"
          : "Failed";
  return (
    <section ref={output} className="repoOutput" aria-label="Script output">
      <div className="reqHeader">
        <strong>
          <Terminal />
          {run.label}
        </strong>
        <span
          role="status"
          data-outcome={
            error
              ? "fail"
              : result
                ? result.success
                  ? "pass"
                  : "fail"
                : undefined
          }
        >
          {status}
          {result?.exitCode != null && " · Exit " + result.exitCode}
        </span>
        {(result || error) && (
          <button
            className="icon"
            onClick={dismiss}
            aria-label="Dismiss output"
          >
            <X />
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <pre tabIndex={0}>{result.output || "No output."}</pre>
          {result.truncated && <small>Output truncated at 64 KiB.</small>}
        </>
      )}
    </section>
  );
}

export default function Repositories({
  file,
  role,
  busy,
  page,
  go,
  visible = true,
  writing,
}: StageProps) {
  const scriptsOnly = page === "Project Scripts";
  const [repos, setRepos] = useState<Repository[]>();
  const [config, setConfig] = useState<Config>();
  const [draft, setDraft] = useState<Config>();
  const dirty = JSON.stringify(config) !== JSON.stringify(draft);
  const [error, fail] = useState("");
  const [pending, setPending] = useState("");
  const [unlink, setUnlink] = useState("");
  const [query, filter] = useState("");
  const [run, setRun] = useState<Run>();
  const sequence = useRef(0);
  const enabled = role === "personal" && !!file;
  const running = !!run && !run.result && !run.error;
  const disabled = busy || !!pending || running;

  const load = useCallback(
    async (
      op:
        | "repository_config"
        | "repositories"
        | "link_repository"
        | "unlink_repository",
      id?: string,
      draftConfig?: Config,
    ) => {
      if (!enabled) return;
      const request = ++sequence.current;
      setPending(op);
      fail("");
      setUnlink("");
      try {
        const list = await file<{ repos: Repository[]; config: Config }>(
          op,
          op === "repository_config"
            ? { config: draftConfig }
            : id
              ? { id }
              : undefined,
        );
        if (sequence.current === request && list) {
          setRepos(list.repos);
          setConfig(list.config);
          setDraft(list.config);
          if (op === "link_repository") filter("");
        }
      } catch (e) {
        if (sequence.current === request) fail(String(e));
      } finally {
        if (sequence.current === request) setPending("");
      }
    },
    [enabled, file],
  );
  useEffect(() => {
    if (visible) void load("repositories");
    return () => {
      sequence.current++;
    };
  }, [visible, load]);

  async function execute(
    repo: Repository,
    component: Component,
    script: string,
  ) {
    if (!file || disabled || dirty || !config) return;
    const label = [
      config.mode === "qa" ? config.active : "",
      repo.name,
      component.path === "." ? "" : component.path,
      script,
    ]
      .filter(Boolean)
      .join(" / ");
    setRun({ label });
    writing(true);
    fail("");
    setUnlink("");
    try {
      const result = await file<Result>("repository_run", {
        config,
        id: repo.id,
        component: component.path,
        script,
      });
      setRun(result ? { label, result } : undefined);
    } catch (e) {
      setRun({ label, error: String(e) });
    } finally {
      writing(false);
    }
  }

  const term = query.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(term);
  const listed = (repos ?? [])
    .filter((repo) => config?.mode === "linked" || repo.id === "root")
    .map((repo) => {
      const whole = matches(repo.name) || matches(repo.path);
      const components = repo.components
        .map((component) => {
          if (whole || matches(component.name) || matches(component.path))
            return component;
          return { ...component, scripts: component.scripts.filter(matches) };
        })
        .filter(
          (c) =>
            c.scripts.length ||
            (!scriptsOnly && (whole || matches(c.name) || matches(c.path))),
        );
      return { ...repo, components };
    })
    .filter(
      (repo) =>
        repo.components.length ||
        (!scriptsOnly && (matches(repo.name) || matches(repo.path))),
    );
  if (!enabled)
    return (
      <section className="execPage repoPage">
        <h1>{page}</h1>
        <p>
          Open a personal project folder in the desktop app to use{" "}
          {page.toLowerCase()}.
        </p>
      </section>
    );
  const scriptCount = listed.reduce(
    (count, repo) =>
      count + repo.components.reduce((n, c) => n + c.scripts.length, 0),
    0,
  );
  return (
    <section className="execPage repoPage">
      <div className="reqHeader">
        <h1>{page}</h1>
        <div className="reqButtons">
          <button
            disabled={disabled || dirty}
            onClick={() => load("repositories")}
          >
            <RefreshCw />
            Refresh
          </button>
          {scriptsOnly ? (
            <button onClick={() => go("Repositories")}>
              <FolderGit2 />
              Manage repositories
            </button>
          ) : config?.mode === "linked" ? (
            <button
              className="primary"
              disabled={disabled || dirty}
              onClick={() => load("link_repository")}
            >
              <FolderPlus />
              Link folder
            </button>
          ) : null}
        </div>
      </div>
      <p>
        {scriptsOnly
          ? "Run trusted package.json scripts on this computer with your account permissions. Review the command before confirming."
          : "Link local folders without moving their files. Refresh to rescan the project root and up to three levels of subfolders."}
      </p>
      {scriptsOnly && (
        <p>
          Requires Linux, GNU timeout and installed project dependencies. The
          lockfile selects Bun, pnpm or Yarn. Otherwise npm is used. Runs stop
          after 120 seconds.
        </p>
      )}
      {draft && config && (
        <section className="repoConfig" aria-label="Repository mode">
          <div className="repoHead">
            <FolderGit2 />
            <strong>{scriptsOnly ? "Script source" : "Repository mode"}</strong>
          </div>
          {scriptsOnly ? (
            <strong>{modes[config.mode]}</strong>
          ) : (
            <label>
              Source
              <select
                disabled={disabled}
                value={draft.mode}
                onChange={(e) =>
                  setDraft({ ...draft, mode: e.target.value as Config["mode"] })
                }
              >
                {(Object.keys(modes) as Config["mode"][]).map((mode) => (
                  <option
                    key={mode}
                    value={mode}
                    disabled={
                      mode !== "linked" && !repos?.some((r) => r.id === "root")
                    }
                  >
                    {modes[mode]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {draft.mode === "qa" ? (
            <>
              <small>
                Run scripts from the QA folder only. The selected target is
                passed to each script. Keep secrets out of URLs.
              </small>
              <label>
                Target
                <select
                  disabled={disabled}
                  value={draft.active}
                  onChange={(e) =>
                    setDraft({ ...draft, active: e.target.value as Profile })
                  }
                >
                  <option value="local">Local</option>
                  <option value="staging">Staging</option>
                  <option value="production">Production</option>
                </select>
              </label>
              <div className="repoUrls">
                {(["base", "api"] as const).map((key) => (
                  <label key={key}>
                    {key === "base" ? "Base URL" : "API URL"}
                    <input
                      type="url"
                      placeholder={
                        key === "base"
                          ? "https://app.example.com"
                          : "https://api.example.com"
                      }
                      disabled={disabled}
                      readOnly={scriptsOnly}
                      value={draft[draft.active][key]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [draft.active]: {
                            ...draft[draft.active],
                            [key]: e.target.value.trim(),
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              {draft.active === "production" && (
                <strong role="alert">
                  Production selected. Scripts can modify live data.
                </strong>
              )}
              {scriptsOnly &&
                !draft[draft.active].base &&
                !draft[draft.active].api && (
                  <small>Set a URL in Manage repositories first.</small>
                )}
            </>
          ) : (
            <small>
              {draft.mode === "single"
                ? "Only the project folder and its components are used. Linked folders are kept for later."
                : "Use the project folder and any linked repositories."}
            </small>
          )}
          {dirty && (
            <div className="reqButtons">
              <button disabled={disabled} onClick={() => setDraft(config)}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={disabled}
                onClick={() => load("repository_config", undefined, draft)}
              >
                {scriptsOnly ? "Apply target" : "Save settings"}
              </button>
            </div>
          )}
        </section>
      )}
      {run && <ScriptOutput run={run} dismiss={() => setRun(undefined)} />}
      {error && <p role="alert">{error}</p>}
      {pending && (
        <p role="status">
          {pending === "repository_config"
            ? "Saving settings…"
            : pending === "repositories"
              ? "Scanning local folders…"
              : pending === "link_repository"
                ? "Choosing a folder…"
                : "Unlinking folder…"}
        </p>
      )}
      {repos && (
        <>
          <div className="repoToolbar">
            <input
              type="search"
              placeholder="Filter folders, components or scripts"
              aria-label="Filter folders, components or scripts"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            <small role="status">
              {listed.length} {listed.length === 1 ? "folder" : "folders"} ·{" "}
              {scriptCount} {scriptCount === 1 ? "script" : "scripts"}
            </small>
          </div>
          {!listed.length && !pending && (
            <p className="execContext">
              {term
                ? "No matching folders, components or scripts."
                : scriptsOnly
                  ? "No runnable scripts found. Only package.json scripts named test, e2e or variants such as test:unit and e2e-smoke can run here. Other project types are listed in Repositories."
                  : "No repositories yet. Link a local folder to start."}
            </p>
          )}
          {listed.map((repo) => (
            <section key={repo.id} className="repoGroup">
              <div className="repoHead">
                <FolderGit2 />
                <div>
                  <strong>{repo.name}</strong>{" "}
                  <small>
                    {repo.id === "root" ? "Project root" : "Linked folder"}
                  </small>
                  <code>{repo.path}</code>
                </div>
                {!scriptsOnly && repo.id !== "root" && (
                  <button
                    disabled={disabled || dirty}
                    onClick={() => setUnlink(repo.id)}
                    aria-label={"Unlink " + repo.name}
                  >
                    <Link2Off />
                    Unlink
                  </button>
                )}
              </div>
              {unlink === repo.id && (
                <div className="repoConfirm">
                  <span>Remove this link? Files will stay in place.</span>
                  <button onClick={() => setUnlink("")}>Cancel</button>
                  <button
                    disabled={disabled}
                    onClick={() => load("unlink_repository", repo.id)}
                  >
                    Remove link
                  </button>
                </div>
              )}
              {!repo.available ? (
                <p data-outcome="blocked">
                  Folder unavailable. Check its location and refresh.
                </p>
              ) : (
                repo.components.map((c) => (
                  <details
                    key={c.path}
                    open={scriptsOnly || !!term || repo.components.length === 1}
                  >
                    <summary>
                      <ChevronRight />
                      <span>{c.name}</span>
                      <code>{c.path}</code>
                      <small>
                        {c.scripts.length === 1
                          ? "1 script"
                          : c.scripts.length + " scripts"}
                      </small>
                    </summary>
                    {!c.scripts.length && (
                      <p>No test or e2e scripts detected in package.json.</p>
                    )}
                    {c.scripts.map((script) => (
                      <div className="repoScript" key={script}>
                        <code>{script}</code>
                        {scriptsOnly ? (
                          <button
                            disabled={disabled || dirty}
                            onClick={() => execute(repo, c, script)}
                            aria-label={
                              "Run " +
                              script +
                              " in " +
                              repo.name +
                              " / " +
                              c.path
                            }
                          >
                            <Play />
                            Run
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </details>
                ))
              )}
            </section>
          ))}
          {!scriptsOnly && (
            <div className="repoFoot">
              <small>
                Settings are saved on this computer for this project.
              </small>
              <button onClick={() => go("Project Scripts")}>
                <Terminal />
                Open project scripts
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
