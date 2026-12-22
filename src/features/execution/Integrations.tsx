import { LocalCI } from "./LocalCI";
import { adapters, runnerPages } from "./adapters";
import { Channel } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Picker } from "../requirements/Picker";
import type { RunnerStatus, StageProps, RunnerImage } from "../stage";
import "./integrations.css";

type Runner = NonNullable<StageProps["runner"]>;
function useRunner(runner: Runner, page: string, visible = true) {
  const [status, setStatus] = useState<RunnerStatus>();
  const [error, fail] = useState("");
  const [refresh, recheck] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setStatus(undefined);
    fail("");
    runner("status", adapters[page].profile!)
      .then((result) => {
        if (active && result) setStatus(result);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [runner, page, visible, refresh]);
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
  role,
  go,
  visible,
  busy,
}: Pick<StageProps, "page" | "role" | "go" | "visible" | "busy"> & {
  runner: Runner;
  choices: RunnerImage[];
}) {
  const info = useRunner(runner, page, visible);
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
    <section className="integrationProfile">
      <div className="reqHeader">
        <h2>{page}</h2>
        <button onClick={() => go(page)}>
          Open {page}
          <ArrowUpRight />
        </button>
      </div>
      <RunnerInfo {...info} />
      {status?.pin && (
        <div className="runnerPin">
          {status.source === "administrator" ? "Administrator" : "Personal"}{" "}
          image · {byId.get(status.pin) ?? "ID"} <code>{status.pin}</code>
        </div>
      )}
      {role === "personal" && status?.source !== "administrator" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void configure("pin");
          }}
        >
          {choices.length > 0 && (
            <div className="imageChoice">
              Installed image
              <Picker
                label={page + " image"}
                options={ids}
                value={byId.has(image) ? image : ""}
                disabled={pending || busy}
                onChange={edit}
                display={(id) => byId.get(id) + " · " + id.slice(0, 12)}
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
          <footer>
            <small>
              {choices.length
                ? "Verify the ID before approving."
                : "Use a full image ID from podman images --no-trunc without sha256:."}
            </small>
            {status?.source === "personal" && (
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
  const [selected, select] = useState(props.preferredRunner ?? runnerPages[0]);
  const [choices, list] = useState<RunnerImage[]>([]);
  const [error, fail] = useState("");
  const [generation, reload] = useState(0);
  useEffect(() => {
    if (!images || role !== "personal") return;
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
  }, [images, role, generation]);
  return (
    <section className="execPage integrationSettings">
      <h1>Integrations</h1>
      <p>
        Local settings apply to this project on this computer. Report imports
        work without a runner.
      </p>
      {!runner ? (
        <p className="execContext">
          Open a project folder in the desktop app to configure local tools.
        </p>
      ) : (
        <>
          {role === "personal" && (
            <section className="integrationProfile">
              <div className="reqHeader">
                <h2>HTTP client</h2>
                <button onClick={() => go("HTTP Client")}>
                  Open HTTP Client <ArrowUpRight />
                </button>
              </div>
              <p>
                Built in · Send requests to a local HTTP service and record the
                status and duration.
              </p>
            </section>
          )}
          <div className="reqHeader">
            <h2>Isolated test runners</h2>
            {role === "personal" && (
              <button onClick={() => reload((n) => n + 1)}>
                <RefreshCw />
                Refresh images
              </button>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          <p>
            Each Linux Podman image contains its own test suite and local
            target. Runs have no external network access. Only pin images you
            trust.
          </p>
          <div className="imageChoice">
            Test runner
            <Picker
              label="Test runner"
              options={runnerPages}
              value={selected}
              onChange={select}
              disabled={props.busy}
            />
          </div>
          <Profile
            choices={choices}
            key={selected}
            {...props}
            runner={runner}
            page={selected}
          />
          <LocalCI {...props} />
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
}: Controls) {
  const info = useRunner(runner, page, visible);
  const [lines, log] = useState<string[]>([]);
  async function run() {
    if (blocked || running || !info.status?.ready) return;
    setRunning(true);
    log(["Starting " + page]);
    const channel = new Channel<string>();
    channel.onmessage = (message) => log((prev) => [...prev, message]);
    try {
      const ok = await act("run", {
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
            <button onClick={() => go("Integrations")}>
              Project integrations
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
