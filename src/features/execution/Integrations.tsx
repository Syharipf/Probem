import { adapters, runnerPages } from "./adapters";
import { Channel } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Picker } from "../requirements/Picker";
import type { RunnerStatus, StageProps, RunnerImage } from "../stage";
import "./integrations.css";

type Runner = NonNullable<StageProps["runner"]>;
function useRunner(runner: Runner, page: string, visible = true, deviceOnly = false) {
  const [status, setStatus] = useState<RunnerStatus>();
  const [error, fail] = useState("");
  const [refresh, recheck] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setStatus(undefined);
    fail("");
    runner(deviceOnly ? "device_status" : "status", adapters[page].profile!)
      .then((result) => {
        if (active && result) setStatus(result);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [runner, page, visible, refresh, deviceOnly]);
  return { status, error, check: () => recheck((n) => n + 1) };
}

function RunnerInfo({ status, error, check }: ReturnType<typeof useRunner>) {
  return (
    <div className="runnerInfo">
      <span
        role="status"
        data-outcome={status?.ready ? "pass" : error ? "fail" : undefined}
      >
        {error || status?.message || "Checking local image…"}
      </span>
      <button type="button" onClick={check} disabled={!status && !error}>
        <RefreshCw /> Recheck
      </button>
    </div>
  );
}

function Profile({
  choices,
  runner,
  page,
  canManage,
  go,
  visible,
  busy,
}: Pick<StageProps, "page" | "go" | "visible" | "busy"> & {
  runner: Runner;
  choices: RunnerImage[];
  canManage: boolean;
}) {
  const info = useRunner(runner, page, visible, canManage);
  const [image, edit] = useState("");
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  const profile = adapters[page].profile!;
  const byId = new Map(choices.map((item) => [item.id, item.name]));
  const ids = [...byId.keys()].sort(
    (a, b) =>
      Number(byId.get(b)!.toLowerCase().includes(profile)) -
      Number(byId.get(a)!.toLowerCase().includes(profile)),
  );
  const { status } = info;
  async function configure(op: "pin" | "unpin") {
    wait(true);
    fail("");
    try {
      if (await runner(op, profile, image.trim())) {
        edit("");
        info.check();
      }
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section
      aria-label={`${page} configuration`}
      className="integrationRunnerDetail"
    >
      <div className="integrationRunnerStatus">
        <RunnerInfo {...info} />
        <button type="button" onClick={() => go(page)}>
          Open {page}
          <ArrowUpRight />
        </button>
      </div>
      {status?.pin && (
        <dl className="runnerPin">
          <dt>Pinned image</dt>
          <dd>
            {byId.get(status.pin) && <strong>{byId.get(status.pin)}</strong>}
            <code>{status.pin}</code>
          </dd>
          {status.source === "administrator" && (
            <dd className="runnerPinSource">Managed by administrator</dd>
          )}
        </dl>
      )}
      {canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void configure("pin");
          }}
        >
          <div className="integrationImageFields">
            {choices.length > 0 && (
              <div className="imageChoice">
                Installed image
                <Picker
                  label="Installed image"
                  options={ids}
                  value={byId.has(image) ? image : ""}
                  disabled={pending || busy}
                  onChange={edit}
                  display={(id) => `${byId.get(id)} (${id.slice(0, 12)})`}
                  placeholder="Select a local image"
                  searchable
                />
              </div>
            )}
            <label>
              Local image ID
              <input
                value={image}
                disabled={pending || busy}
                placeholder="64 hexadecimal characters"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          </div>
          <footer>
            <small>
              {choices.length
                ? "Pin only images you trust."
                : (
                  <>Use the full ID from <code>podman images --no-trunc</code>, without <code>sha256:</code>.</>
                )}
            </small>
            {status?.source === "device" && (
              <button
                type="button"
                disabled={pending || busy}
                onClick={() => void configure("unpin")}
              >
                Remove pin
              </button>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                pending ||
                !status ||
                !/^[a-f0-9]{64}$/i.test(image.trim()) ||
                status.pin === image.trim().toLowerCase()
              }
            >
              {status?.pin ? "Change image" : "Pin image"}
            </button>
          </footer>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}

export function Integrations(props: StageProps) {
  const { runner, role, go, images } = props;
  const canManage = role === "personal" || role === "owner";
  const canCheck = canManage || role === "lead" || role === "tester";
  const [selected, select] = useState(props.preferredRunner ?? runnerPages[0]);
  const [choices, list] = useState<RunnerImage[]>([]);
  const [error, fail] = useState("");
  const [generation, reload] = useState(0);
  useEffect(() => {
    if (!images || !canManage) return;
    let active = true;
    fail("");
    list([]);
    images()
      .then((rows) => {
        if (active) list(rows);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [images, canManage, generation]);
  return (
    <section className="execPage integrationSettings">
      <header className="integrationPageHeader">
        <h1>Tools &amp; Integrations</h1>
        {runner && role === "personal" && (
          <button type="button" onClick={() => go("HTTP Client")}>
            Open HTTP client <ArrowUpRight />
          </button>
        )}
      </header>
      {!runner ? (
        <p className="execContext">
          Open a desktop project with a personal or installation owner session to configure runners for this device.
        </p>
      ) : !canCheck ? (
        <p className="execContext">Switch to a personal or installation owner session to manage device runner images.</p>
      ) : (
        <>
          <section className="integrationRunners">
            <header className="integrationSectionHeader">
              <h2>Local test runners</h2>
              {canManage && (
                <button type="button" onClick={() => reload((n) => n + 1)}>
                  <RefreshCw />
                  Refresh images
                </button>
              )}
            </header>
            {error && <p role="alert">{error}</p>}
            <p className="integrationHint">
              {canManage
                ? "Pin an image once for your projects on this device. Runs use Podman without network access."
                : "Your role can check the administrator-approved runner for the open project."}
            </p>
            <div className="integrationRunnerWork">
              <div className="integrationRunnerNav" role="group" aria-label="Test runner">
                {runnerPages.map((page) => (
                  <button
                    type="button"
                    key={page}
                    aria-pressed={selected === page}
                    disabled={props.busy}
                    onClick={() => select(page)}
                  >
                    {page}
                  </button>
                ))}
              </div>
              <Profile
                choices={choices}
                key={selected}
                {...props}
                runner={runner}
                page={selected}
                canManage={canManage}
              />
            </div>
          </section>
        </>
      )}
    </section>
  );
}

type Controls = Pick<StageProps, "page" | "act" | "go" | "visible"> & {
  runner: Runner;
  running: boolean;
  setRunning: (value: boolean) => void;
  blocked: boolean;
  context?: { environmentId?: string; deviceId?: string; runId?: string };
  mappingKeys?: { key: string; label: string }[];
};
export function RunnerControls({
  page,
  act,
  go,
  visible,
  runner,
  running,
  setRunning,
  blocked,
  context,
  mappingKeys,
}: Controls) {
  const info = useRunner(runner, page, visible);
  const [lines, log] = useState<string[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
  const targeted = info.status?.caseSelection ? selection.filter(key => mappingKeys?.some(row => row.key === key)) : [];
  async function run() {
    if (blocked || running || !info.status?.ready) return;
    setRunning(true);
    log(["Starting " + page]);
    const channel = new Channel<string>();
    channel.onmessage = (message) => log((prev) => [...prev, message]);
    try {
      const ok = await act("run", {
        ...context,
        ...(targeted.length ? { selectedKeys: targeted } : {}),
        profile: adapters[page].profile!,
        progress: channel,
      });
      log((prev) => [
        ...prev,
        ok ? "Results saved to Evidence." : "Run ended without saving results.",
      ]);
    } finally {
      setRunning(false);
    }
  }
  return (
    <section className="localRun">
      <h2>Local run</h2>
      <RunnerInfo {...info} />
      <details>
        <summary>Runner command</summary>
        <code>podman run --pull=never --network=none --read-only --timeout=900 --rm &lt;pinned-image&gt;</code>
        <p>The desktop runner adds process, memory, user and filesystem restrictions.</p>
      </details>
      {!!info.status?.caseSelection && !!mappingKeys?.length && <details>
        <summary>Case selection · {targeted.length ? targeted.length + " selected" : "Full suite"}</summary>
        {mappingKeys.map(row => <label className="check" key={row.key}>
          <input type="checkbox" checked={targeted.includes(row.key)} disabled={blocked || running ||
            targeted.length >= 50 && !targeted.includes(row.key)}
            onChange={event => setSelection(event.target.checked ? [...targeted, row.key] : targeted.filter(key => key !== row.key))} />
          {row.label} · {row.key}
        </label>)}
      </details>}
      {lines.length > 0 && (
        <ol role="log" className="runnerLog">
          {lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      )}
      <footer>
        <small>Runs the pinned suite offline in Podman.</small>
        {running ? (
          <button onClick={() => act("cancel")}>Cancel run</button>
        ) : (
          <>
            <button onClick={() => go("Tools & Integrations")}>
              Tools &amp; Integrations
            </button>
            <button
              className="primary"
              disabled={blocked || !info.status?.ready}
              onClick={run}
            >
              Run {page}
            </button>
          </>
        )}
      </footer>
    </section>
  );
}
