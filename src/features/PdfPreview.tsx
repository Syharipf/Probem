import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

export async function openPdf(contents: string) {
  const [pdf, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data: atob(contents) });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}

export function PdfPreview({ pdf }: { pdf: PDFDocumentProxy }) {
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    let task: RenderTask | undefined;
    const target = canvas.current!;
    target.parentElement!.scrollTop = 0;
    setError("");
    pdf
      .getPage(page)
      .then(async (sheet) => {
        if (!active) return;
        const viewport = sheet.getViewport({ scale: 2 });
        target.width = viewport.width;
        target.height = viewport.height;
        task = sheet.render({ canvas: target, viewport });
        await task.promise;
        sheet.cleanup();
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [page, pdf]);
  return (
    <>
      <div className="pdfPages">
        <button
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        <span aria-live="polite">
          Page {page} of {pdf.numPages}
        </span>
        <button
          aria-label="Next page"
          disabled={page === pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div
        className="reportViewport"
        tabIndex={0}
        aria-label="PDF preview"
        role="region"
      >
        {error && <p role="alert">{error}</p>}
        <canvas key={page} ref={canvas} aria-label={`Report page ${page}`} />
      </div>
    </>
  );
}
