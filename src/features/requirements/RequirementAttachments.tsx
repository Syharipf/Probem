import { useEffect, useId, useRef, useState } from "react";
import { Download, Eye, Paperclip, X } from "lucide-react";
import { AttachmentPreview } from "./AttachmentPreview";
import { fileName, type Store } from "./model";

type Props = {
  attachments: string[];
  file?: Store["file"];
  label: string;
};

export function RequirementAttachments({ attachments, file, label }: Props) {
  const [open, toggle] = useState(false);
  const [preview, showPreview] = useState<string>();
  const [error, fail] = useState("");
  const [busy, wait] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const dialogId = useId();
  const wasOpen = useRef(false);
  const count = attachments.length;

  useEffect(() => {
    const node = dialog.current;
    if (open) {
      wasOpen.current = true;
      if (node && !node.open) node.showModal();
      return () => {
        if (node?.open) node.close();
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open]);

  function close() {
    toggle(false);
    showPreview(undefined);
    fail("");
  }

  async function download(key: string) {
    if (!file || busy) return;
    wait(key);
    fail("");
    try {
      await file("download_attachment", { attachment: key });
    } catch (e) {
      fail(String(e));
    } finally {
      wait("");
    }
  }

  if (!count)
    return (
      <span className="attachmentEmpty" title="No attachments">
        —
      </span>
    );

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="attachmentCount"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={`View ${count} ${count === 1 ? "attachment" : "attachments"} for ${label}`}
        title={`${count} ${count === 1 ? "attachment" : "attachments"}`}
        onClick={() => {
          fail("");
          toggle(true);
        }}
      >
        {count}
        <Paperclip aria-hidden="true" />
      </button>
      {open && (
        <dialog
          ref={dialog}
          id={dialogId}
          className="attachmentList"
          aria-labelledby={titleId}
          onCancel={close}
        >
          <div className="attachmentListHeader">
            <h2 id={titleId}>Attachments · {count}</h2>
            <button
              type="button"
              className="icon"
              aria-label="Close attachments"
              onClick={close}
            >
              <X />
            </button>
          </div>
          <p className="attachmentListContext">{label}</p>
          {!file && (
            <p className="attachmentListNotice">
              Open the original desktop project to preview or download these
              files.
            </p>
          )}
          <ul className="attachmentListItems">
            {attachments.map((key) => {
              const name = fileName(key);
              return (
                <li key={key}>
                  <span title={name}>{name}</span>
                  <button
                    type="button"
                    className="icon"
                    disabled={!file || !!busy}
                    aria-label={`Preview ${name}`}
                    title="Preview"
                    onClick={() => {
                      fail("");
                      showPreview(key);
                    }}
                  >
                    <Eye aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    disabled={!file || !!busy}
                    aria-label={`Download ${name}`}
                    title="Download"
                    onClick={() => void download(key)}
                  >
                    <Download aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          {error && <p role="alert">{error}</p>}
        </dialog>
      )}
      {preview && file && (
        <AttachmentPreview
          id={preview}
          file={file}
          close={() => showPreview(undefined)}
        />
      )}
    </>
  );
}
