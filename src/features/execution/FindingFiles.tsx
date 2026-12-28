import { useState } from "react";
import { Download, Paperclip, X, Image as ImageIcon } from "lucide-react";
import type { StageProps } from "../stage";

type Props = {
  file: StageProps["file"];
  ids?: string[];
  showEmpty?: boolean;
  disabled?: boolean;
  edit?: (files: string[]) => void;
  append?: (id: string) => Promise<boolean>;
};
export function FindingFiles({
  file,
  ids = [],
  showEmpty,
  disabled,
  edit,
  append,
}: Props) {
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  const [preview, show] = useState<{ id: string; url: string }>();
  const writable = !!file && !!(edit || append);
  if (!ids.length && !writable) return showEmpty ? <p>No supporting files attached.</p> : null;
  async function run(action: () => Promise<void>) {
    if (pending) return;
    wait(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="findingFiles" aria-label="Supporting files">
      <div className="fileActions">
        <strong>Supporting files · {ids.length}</strong>
        {writable && (
          <button
            type="button"
            disabled={disabled || pending || ids.length >= 50}
            onClick={() =>
              run(async () => {
                const id = await file!<string>("attach_finding");
                if (id) {
                  if (edit) edit([...ids, id]);
                  else await append?.(id);
                }
              })
            }
          >
            <Paperclip />
            Attach file
          </button>
        )}
      </div>
      {writable && (
        <small>
          Screenshots, logs or documents · 10 MiB each · Local files only.
          Remove sensitive information first.
        </small>
      )}
      {ids.map((id) => {
        const name = id.slice(33);
        const image = /\.(png|jpe?g|webp|gif)$/i.test(name);
        return (
          <div className="fileActions fileItem" key={id}>
            <span title={name}>{name}</span>
            {file && image && (
              <button
                type="button"
                disabled={pending}
                aria-expanded={preview?.id === id}
                aria-label={"Preview " + name}
                onClick={() =>
                  run(async () => {
                    if (preview?.id === id) return show(undefined);
                    const url = await file<string>("preview_attachment", {
                      attachment: id,
                    });
                    if (url) show({ id, url });
                  })
                }
              >
                <ImageIcon />
                {preview?.id === id ? "Hide" : "Preview"}
              </button>
            )}
            {file && (
              <button
                type="button"
                disabled={pending}
                aria-label={"Download " + name}
                title="Download"
                onClick={() =>
                  run(async () => {
                    await file("download_attachment", { attachment: id });
                  })
                }
              >
                <Download />
              </button>
            )}
            {edit && (
              <button
                type="button"
                disabled={disabled || pending}
                aria-label={"Remove " + name}
                title="Remove from draft"
                onClick={() => {
                  edit(ids.filter((key) => key !== id));
                  if (preview?.id === id) show(undefined);
                }}
              >
                <X />
              </button>
            )}
          </div>
        );
      })}
      {!file && (
        <small>Open the original desktop project to access these files.</small>
      )}
      {pending && <small role="status">Waiting for file…</small>}
      {error && <small role="alert">{error}</small>}
      {preview && ids.includes(preview.id) && (
        <figure>
          <img
            src={preview.url}
            alt={preview.id.slice(33)}
            onError={() => {
              show(undefined);
              fail("Cannot display this image. Try downloading it.");
            }}
          />
          <figcaption>{preview.id.slice(33)}</figcaption>
        </figure>
      )}
    </section>
  );
}
