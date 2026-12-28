import { adapters } from "./adapters";
import { useEffect, useState } from "react";
import { ArrowUpRight, Download, RefreshCw } from "lucide-react";
import type { StageProps } from "../stage";
import "./localCI.css";

type CI = {
  paths: string[];
  branch: string | null;
  commit: string | null;
  truncated: boolean;
};
type Props = Pick<StageProps, "w" | "visible" | "go" | "busy" | "file">;
const destinations = Object.keys(adapters);
export function LocalCI({ file, w, visible = true, go, busy }: Props) {
  const [info, setInfo] = useState<CI>();
  const [generation, refresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  useEffect(() => {
    if (!visible || !file) return;
    let active = true;
    setInfo(undefined);
    fail("");
    notify("");
    file<CI>("local_ci")
      .then((result) => {
        if (!active) return;
        if (result) setInfo(result);
        else fail("Local CI metadata unavailable.");
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [visible, file, generation]);
  if (!file) return (
    <section className="execPage localCI">
      <h1>CI Workflows</h1>
      <p className="execContext">Open a project folder in the desktop app to inspect its CI workflows.</p>
    </section>
  );
  async function save() {
    if (!file || !info || saving) return;
    setSaving(true);
    fail("");
    notify("");
    const revision = w.state.revision;
    try {
      const path = await file<string>("download_stage", {
        filename: "ci-manifest-r" + revision + ".json",
        contents: JSON.stringify(
          {
            revision,
            commit: info.commit,
            workflows: info.paths,
            truncated: info.truncated,
          },
          null,
          2,
        ),
      });
      notify(path ? "Saved to " + path : "Export cancelled.");
    } catch (e) {
      fail(String(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="execPage localCI">
      <header className="integrationSectionHeader">
        <h1>CI Workflows</h1>
        <div className="reqButtons">
          <button
            type="button"
            disabled={busy || saving || (!info && !error)}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw /> Refresh
          </button>
          {info && (
            <button type="button" disabled={busy || saving} onClick={save}>
              <Download />
              {saving ? "Saving…" : "Export CI manifest"}
            </button>
          )}
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {!info && !error && <p role="status">Checking project folder…</p>}
      {info && (
        <>
          <dl>
            <dt>Branch</dt>
            <dd>
              {info.branch ?? (info.commit ? "Detached HEAD" : "Unavailable")}
            </dd>
            <dt>Commit</dt>
            <dd>
              <code>{info.commit ?? "Unavailable"}</code>
            </dd>
            {["GitHub Actions", "GitLab CI"].map((name, i) => {
              const paths = info.paths.filter((p) =>
                i === 0 ? p.startsWith(".github/") : p === ".gitlab-ci.yml",
              );
              return (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {paths.length
                      ? paths.map((path) => <code key={path}>{path}</code>)
                      : "No workflows detected"}
                  </dd>
                </div>
              );
            })}
          </dl>
          {info.truncated && (
            <p role="status">
              Partial list. Scanning stops after 100 GitHub workflows or 1,024
              directory entries.
            </p>
          )}
          <p className="ciMessage" role="status">{message}</p>
        </>
      )}
      <h3>Import a downloaded report</h3>
      <p className="integrationHint">Choose the report source. Imports work without a local runner.</p>
      <div className="ciDestinations">
        {destinations.map((page) => (
          <button
            key={page}
            type="button"
            disabled={busy || saving}
            onClick={() => go(page)}
          >
            {page}
            <ArrowUpRight />
          </button>
        ))}
      </div>
    </section>
  );
}
