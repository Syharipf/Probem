import { createContext, useContext, useLayoutEffect } from "react";
import type { Store } from "./requirements/model";

type Assignment = { id: number; defectId: number; title: string; createdAt: string };
export type Inbox = {
  items: Assignment[];
  error?: string;
  dismiss: (id: number) => Promise<void>;
};

export const PublishInbox = createContext<(inbox?: Inbox) => void>(() => {});

export function useAssignmentInbox(request: Store["accounts"], version: number) {
  const publish = useContext(PublishInbox);
  useLayoutEffect(() => {
    if (!request) return;
    const call = request;
    let active = true;
    let sequence = 0;
    let items: Assignment[] = [];
    async function load() {
      const current = ++sequence;
      try {
        const rows = await call<Assignment[]>("notifications");
        if (!active || current !== sequence) return;
        items = rows ?? [];
        publish({ items, dismiss });
      } catch {
        if (active && current === sequence)
          publish({ items, dismiss, error: "Could not load assignments." });
      }
    }
    async function dismiss(id: number) {
      try {
        await call<boolean>("notification_dismiss", { id });
        if (!active) return;
        sequence++;
        items = items.filter(item => item.id !== id);
        publish({ items, dismiss });
      } catch {
        if (active) publish({ items, dismiss, error: "Could not dismiss notification. Try again." });
      }
    }
    void load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      publish(undefined);
      window.removeEventListener("focus", load);
    };
  }, [request, version, publish]);
}
