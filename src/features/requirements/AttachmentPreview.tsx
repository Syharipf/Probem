import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { openPdf, PdfPreview } from "../PdfPreview";
import { fileName, type Store } from "./model";

type Content = string | { pdf: string } | { text: string; truncated: boolean };
type Pdf = Awaited<ReturnType<typeof openPdf>>;

export function AttachmentPreview({ id, file, close }: {
  id: string;
  file: NonNullable<Store["file"]>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, display] = useState<Content>();
  const [pdf, setPdf] = useState<Pdf>();
  const [error, fail] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let active = true;
    let document: Pdf | undefined;
    async function load() {
      const data = await file<Content>("preview_attachment", { attachment: id, document: true });
      if (!active) return;
      if (!data) throw new Error("No preview available.");
      if (typeof data !== "string" && "pdf" in data) {
        document = await openPdf(data.pdf);
        if (active) setPdf(document);
        else await document.loadingTask.destroy();
      } else display(data);
    }
    void load().catch((e) => { if (active) fail(String(e)); });
    return () => {
      active = false;
      element.close();
      void document?.loadingTask.destroy();
    };
  }, [id, file]);
  return (
    <dialog ref={dialog} className="reqPreview" aria-label={"Preview " + fileName(id)}
      onCancel={close} onKeyDown={(event) => event.stopPropagation()}>
      <div className="reqPreviewTitle">
        <strong>{fileName(id)}</strong>
        <button type="button" className="icon" aria-label="Close preview" onClick={close}><X /></button>
      </div>
      {error ? <p role="alert">{error}</p>
        : pdf ? <PdfPreview pdf={pdf} />
        : typeof content === "string" ?
          <img src={content} alt={fileName(id)} onError={() => fail("Cannot display this image.")} />
        : content && "text" in content ? <>
          {content.truncated && <small>First 128 KiB shown. Download for the full text.</small>}
          <pre tabIndex={0}>{content.text}</pre>
        </> : <p role="status">Loading preview…</p>}
    </dialog>
  );
}
