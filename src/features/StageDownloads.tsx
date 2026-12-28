import { useId, useState, useEffect, useRef } from "react";
import { PdfPreview, openPdf } from "./PdfPreview";
import { X, Download, Eye, ArrowLeft } from "lucide-react";
import { stages } from "../navigation";
import type { Workspace } from "../workspace";
import { Picker } from "./requirements/Picker";
import { stageChecks, stageDocument, documentSections } from "./stlcDocuments";
import "./stageDownloads.css";

type StageDownloadProps = {
  initialStage: string;
  close: () => void;
  workspace: Workspace;
  project: string;
  download?: (filename: string, contents: string) => Promise<string | null>;
  dirty: boolean;
};

const stageNames = ["All stages", ...stages.map((stage) => stage.name)];
export function browserDownload(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(
    new Blob(
      [
        type === "application/pdf"
          ? Uint8Array.from(atob(contents), (c) => c.charCodeAt(0))
          : contents,
      ],
      { type },
    ),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

export function StageDownloads({
  workspace,
  initialStage,
  close,
  project,
  download,
  dirty,
}: StageDownloadProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [stage, setStage] = useState(initialStage);
  const [side, setSide] = useState<"inputs" | "outputs">("outputs");
  const [format, setFormat] = useState<"pdf" | "json">("pdf");
  const [redacted, setRedacted] = useState(true);
  const [preview, setPreview] = useState<{
    contents: string;
    filename: string;
    pdf?: Awaited<ReturnType<typeof openPdf>>;
  }>();
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!preview) return;
    action.current?.focus({ preventScroll: true });
    return () => {
      void preview.pdf?.loadingTask.destroy();
    };
  }, [preview]);
  const [busy, setBusy] = useState(false);
  const [status, notify] = useState("");
  const [error, fail] = useState("");
  const all = stage === "All stages";
  const selected = all ? stageNames.slice(1) : [stage];
  const sections = all ? selected : documentSections(stage, side).slice(1);
  function clear() {
    notify("");
    fail("");
  }
  async function prepare() {
    if (busy) return;
    clear();
    setBusy(true);
    try {
      const timestamp = new Date().toISOString();
      const documents = selected.map((name) =>
        stageDocument(workspace, project, name, side, redacted, timestamp),
      );
      const contents =
        format === "pdf"
          ? await (await import("./stlcPdf")).renderPdf(documents)
          : JSON.stringify(all ? { stages: documents } : documents[0], null, 2);
      const filename =
        stage.toLowerCase().replaceAll(" ", "-") +
        "-" +
        side +
        "-r" +
        workspace.state.revision +
        (redacted ? "-redacted" : "") +
        "." +
        format;
      const pdf = format === "pdf" ? await openPdf(contents) : undefined;
      setPreview({ contents, filename, pdf });
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!preview || busy) return;
    const { filename, contents } = preview;
    clear();
    setBusy(true);
    try {
      if (download) {
        const path = await download(filename, contents);
        notify(path === null ? "Download cancelled." : "Saved to " + path);
      } else {
        browserDownload(
          filename,
          contents,
          format === "pdf" ? "application/pdf" : "application/json",
        );
        notify("Download requested · " + filename);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="stageDownloads"
      data-preview={!!preview}
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) close();
      }}
    >
      <div className="stageDownloadBody">
        <header>
          <div>
            <h2 id={id}>
              {preview ? format.toUpperCase() + " preview" : "Download report"}
            </h2>
            <small>{preview ? preview.filename : project}</small>
          </div>
          <button
            className="icon"
            aria-label="Close download"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </header>
        {preview ? (
          <>
            {preview.pdf ? (
              <PdfPreview pdf={preview.pdf} />
            ) : (
              <pre
                className="reportViewport"
                tabIndex={0}
                aria-label="JSON preview"
              >
                {preview.contents}
              </pre>
            )}
            <div className="reportPreviewActions">
              <button
                ref={action}
                disabled={busy}
                onClick={() => {
                  clear();
                  setPreview(undefined);
                }}
              >
                <ArrowLeft /> Back
              </button>
              <small>
                {redacted ? "Text redacted" : "Includes project text"}
              </small>
              <button className="primary" disabled={busy} onClick={save}>
                <Download /> {busy ? "Saving…" : "Download"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="stageDownloadFields">
              <div>
                Stage
                <Picker
                  label="Stage"
                  options={stageNames}
                  value={stage}
                  disabled={busy}
                  onChange={(value) => {
                    setStage(value);
                    clear();
                  }}
                />
              </div>
              <fieldset disabled={busy}>
                <legend>Document</legend>
                {(["inputs", "outputs"] as const).map((value) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name={id + "-side"}
                      checked={side === value}
                      onChange={() => {
                        setSide(value);
                        clear();
                      }}
                    />
                    {value === "inputs" ? "Inputs" : "Outputs"}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy}>
                <legend>Format</legend>
                {(["pdf", "json"] as const).map((value) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name={id + "-format"}
                      checked={format === value}
                      onChange={() => {
                        setFormat(value);
                        clear();
                      }}
                    />
                    {value.toUpperCase()}
                  </label>
                ))}
              </fieldset>
            </div>
            <p>
              {all
                ? "Included stages"
                : side === "outputs"
                  ? "Exit criteria & deliverables"
                  : stage === "Analysis"
                    ? "Entry criteria · Saved requirements"
                    : "Entry criteria · Automatically collected from saved project data"}
            </p>
            {!all &&
              stageChecks(workspace, stage, side).map((row) => (
                <div className="stageCheck" key={String(row.Criterion)}>
                  <span>{row.Criterion}</span>
                  <span>{row.Evidence}</span>
                </div>
              ))}
            <ul aria-label="Included sections" aria-live="polite">
              {sections.map((section) => (
                <li key={section}>{section}</li>
              ))}
            </ul>
            <div className="stageDownloadActions">
              <label>
                <input
                  type="checkbox"
                  checked={redacted}
                  disabled={busy}
                  onChange={(event) => {
                    setRedacted(event.target.checked);
                    clear();
                  }}
                />
                Redact text
              </label>
              <small>
                {dirty
                  ? "Unsaved changes are excluded."
                  : "Saved data only · Revision " + workspace.state.revision}
              </small>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={prepare}
              >
                <Eye />
                {busy ? "Preparing…" : "Preview"}
              </button>
            </div>
            {!redacted && (
              <p>
                Review project text and evidence for sensitive information
                before sharing.
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div role="status">{status}</div>
      </div>
    </dialog>
  );
}
