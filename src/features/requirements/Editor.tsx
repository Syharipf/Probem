import { listen } from "@tauri-apps/api/event";
import { Description } from "./Description";
import { Properties } from "./Properties";
import { useEffect, useState, useRef, useEffectEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { type Requirement, type RequirementFields } from "../../workspace";
import { code, fileName, type Store, validate } from "./model";

type Props = {
  items: Requirement[];
  discard: boolean;
  cancelDiscard: () => void;
  record?: Requirement;
  draft: RequirementFields;
  edit: (value: RequirementFields) => void;
  save: () => void;
  close: () => void;
  dirty: boolean;
  locked: boolean;
  busy: boolean;
  file?: Store["file"];
  error: string;
  report: (message: string) => void;
};

export function Editor({
  items,
  discard,
  cancelDiscard,
  record,
  draft,
  edit,
  save,
  close,
  dirty,
  locked,
  busy,
  file,
  error,
  report,
}: Props) {
  const [wide, expand] = useState(false);
  const [minimized, minimize] = useState(false);
  const [dialog, choosing] = useState(false);
  const readonly = locked || record?.archived;
  const invalid = validate(draft);
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!record && !busy) titleInput.current?.focus();
  }, [record, busy]);
  useEffect(() => {
    if (
      discard ||
      !record ||
      !dirty ||
      busy ||
      dialog ||
      invalid ||
      readonly ||
      error
    )
      return;
    const timer = window.setTimeout(save, 950);
    return () => window.clearTimeout(timer);
  }, [
    discard,
    record,
    dirty,
    draft,
    busy,
    dialog,
    invalid,
    readonly,
    error,
    save,
  ]);
  const dropZone = useRef<HTMLButtonElement>(null);
  type Drop = { key: string; count: number; x: number; y: number };
  const receive = useEffectEvent(({ key, count, x, y }: Drop) => {
    const zone = dropZone.current;
    if (
      !zone ||
      zone.disabled ||
      document.elementFromPoint(x / devicePixelRatio, y / devicePixelRatio) !==
        zone
    )
      return;
    if (count !== 1) {
      report("Drop one file at a time.");
      return;
    }
    void attachment(undefined, key);
  });
  useEffect(() => {
    if (!file || readonly) return;
    const stop = listen<Drop>("requirement-drop", (event) =>
      receive(event.payload),
    );
    return () => {
      void stop.then((unlisten) => unlisten());
    };
  }, [file, readonly]);
  async function attachment(key?: string, drop?: string) {
    if (!file) return;
    choosing(true);
    try {
      if (key) await file("download_attachment", { attachment: key });
      else {
        const id = await file<string>(
          "attach_requirement",
          drop ? { drop } : undefined,
        );
        if (id) edit({ ...draft, attachments: [...draft.attachments, id] });
      }
    } catch (e) {
      report(String(e));
    } finally {
      choosing(false);
    }
  }
  const disabled = !!readonly || dialog || (!record && busy);
  const history = record?.history ?? [];
  return (
    <section
      className={
        "reqEditor" + (wide ? " wide" : "") + (minimized ? " mini" : "")
      }
      aria-label="Requirement editor"
      onKeyDown={(e) => {
        if (busy || dialog) return;
        if (e.key === "Escape") {
          minimize(false);
          close();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (!readonly) save();
        }
      }}
    >
      <div className="reqTools">
        <b>{record ? code(record.id) : "New requirement"}</b>
        <small role="status">
          {busy
            ? "Saving…"
            : readonly
              ? "Read only"
              : dirty
                ? "Unsaved"
                : record
                  ? "Saved"
                  : ""}
        </small>
        <button
          className="icon"
          aria-label={minimized ? "Restore editor" : "Minimize editor"}
          onClick={() => minimize(!minimized)}
        >
          {minimized ? <ChevronUp /> : <ChevronDown />}
        </button>
        {!minimized && (
          <button
            className="icon"
            aria-label={wide ? "Narrow editor" : "Expand editor"}
            onClick={() => expand(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
        <button
          className="icon"
          aria-label="Close editor"
          disabled={busy || dialog}
          onClick={() => {
            minimize(false);
            close();
          }}
        >
          <X />
        </button>
      </div>
      <form
        hidden={minimized}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="editorBody">
          <fieldset disabled={disabled}>
            <label>
              Title
              <input
                required
                ref={titleInput}
                value={draft.title}
                onChange={(e) => edit({ ...draft, title: e.target.value })}
                placeholder="What should the product do?"
              />
            </label>
          </fieldset>
          <Description
            readOnly={disabled}
            value={draft.description}
            onChange={(description) => edit({ ...draft, description })}
          />
          <fieldset disabled={disabled}>
            <Properties
              items={items}
              id={record?.id}
              draft={draft}
              edit={edit}
            />
          </fieldset>
          <div className="editorSection">
            <b>Attachments</b>
          </div>
          {file && !readonly && (
            <button
              type="button"
              className="dropFile"
              disabled={busy || dialog || draft.attachments.length >= 50}
              onClick={() => void attachment()}
              ref={dropZone}
            >
              Drop a file here or browse · 10 MiB max
            </button>
          )}
          {!file && !draft.attachments.length && (
            <small>Available in desktop projects.</small>
          )}
          {draft.attachments.map((key) => (
            <div className="attachment" key={key}>
              <button
                type="button"
                disabled={dialog || !file}
                title={fileName(key)}
                onClick={() => void attachment(key)}
              >
                <Download />
                <span>{fileName(key)}</span>
              </button>
              {!readonly && (
                <button
                  type="button"
                  className="icon"
                  aria-label={"Remove " + fileName(key)}
                  disabled={dialog}
                  onClick={() =>
                    edit({
                      ...draft,
                      attachments: draft.attachments.filter(
                        (item) => item !== key,
                      ),
                    })
                  }
                >
                  <X />
                </button>
              )}
            </div>
          ))}
          {record && (
            <div className="reqDates">
              {record.createdAt && (
                <small>
                  Created · {new Date(record.createdAt).toLocaleString()}
                </small>
              )}
              {record.updatedAt && (
                <small>
                  Updated · {new Date(record.updatedAt).toLocaleString()}
                </small>
              )}
            </div>
          )}
          {record && (
            <details className="versions">
              <summary>
                <History />
                Version history · {history.length}
              </summary>
              {!history.length && <p>No changes recorded yet.</p>}
              {[...history].reverse().map((v) => (
                <div key={v.version}>
                  <b>
                    v{v.version} · {v.actor}
                  </b>
                  <small>{new Date(v.at).toLocaleString()}</small>
                  {Object.entries(v.changes).map(([key, value]) => (
                    <p key={key}>
                      <strong>{key}</strong>{" "}
                      {key === "attachments"
                        ? "File list updated"
                        : value || "Cleared"}
                    </p>
                  ))}
                </div>
              ))}
            </details>
          )}
        </div>
        <footer>
          {discard && <p>Discard unsaved changes?</p>}
          {discard && (
            <button type="button" onClick={cancelDiscard}>
              Keep editing
            </button>
          )}
          {(error || (dirty && invalid)) && (
            <p role="alert">{error || invalid}</p>
          )}
          {!readonly && (
            <button
              className="primary"
              type="submit"
              disabled={!dirty || !!invalid || dialog || busy}
            >
              {record ? "Save changes" : "Create requirement"}
            </button>
          )}
          <button type="button" disabled={busy || dialog} onClick={close}>
            {dirty ? "Discard changes" : "Close"}
          </button>
        </footer>
      </form>
    </section>
  );
}
