import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import "./toasts.css";

type ToastKind = "info" | "error";
type ToastMessage = { message: string; kind: ToastKind };
type ToastEntry = ToastMessage & { id: number };

export function showToast(message: string, kind: ToastKind = "info") {
  if (!message.trim() || typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ToastMessage>("probem-toast", {
      detail: { message: message.trim(), kind },
    }),
  );
}

export function ToastViewport() {
  const [items, setItems] = useState<ToastEntry[]>([]);
  const nextId = useRef(0);
  useLayoutEffect(() => {
    function receive(event: Event) {
      const detail = (event as CustomEvent<ToastMessage>).detail;
      if (!detail?.message) return;
      const item = { ...detail, id: nextId.current++ };
      setItems((current) => [...current, item].slice(-3));
    }
    window.addEventListener("probem-toast", receive);
    return () => window.removeEventListener("probem-toast", receive);
  }, []);
  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  return (
    <div className="toastViewport" aria-label="Notifications">
      {items.map((item) => (
        <ToastCard key={item.id} item={item} remove={remove} />
      ))}
    </div>
  );
}

function ToastCard({
  item,
  remove,
}: {
  item: ToastEntry;
  remove: (id: number) => void;
}) {
  const [exiting, setExiting] = useState(false);
  useLayoutEffect(() => {
    const timer = window.setTimeout(() => setExiting(true), 4800);
    return () => window.clearTimeout(timer);
  }, []);
  useLayoutEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => remove(item.id), 180);
    return () => window.clearTimeout(timer);
  }, [exiting, item.id, remove]);
  return (
    <div
      className="toast"
      data-kind={item.kind}
      data-state={exiting ? "out" : "in"}
      role={item.kind === "error" ? "alert" : "status"}
    >
      <span>{item.message}</span>
      <button
        className="icon toastDismiss"
        type="button"
        aria-label="Dismiss notification"
        onClick={() => setExiting(true)}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
