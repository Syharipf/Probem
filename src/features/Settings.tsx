import { type Props, actions } from "./actions";
import { useState } from "react";
import { Table } from "./Table";
import { time } from "../workspace";
export function Settings(props: Props) {
  const { w, lead, busy, act } = props;
  const [confirm, setConfirm] = useState<number>();
  const { button } = actions(props);
  return (
    <>
      <section>
        <h2>Recovery points</h2>
        <p>
          Local to this database. Restore replaces the current revision and
          draft, saves the prior state and requires readiness again. Only a lead
          can restore.
        </p>
        <footer>{button("Save recovery point", "backup")}</footer>
      </section>
      <Table
        title="Local backups"
        columns={["ID", "Date", "Recovery"]}
        rows={w.snapshots
          .filter((x) => x.op === "backup")
          .map((x) => [
            x.id,
            time(x.at),
            confirm === x.id ? (
              <div role="group" aria-label="Confirm restore">
                <p>
                  Replace the current revision and draft with backup {x.id}?
                </p>
                <button disabled={!!busy} onClick={() => setConfirm(undefined)}>
                  Cancel
                </button>
                <button
                  disabled={!lead || !!busy}
                  onClick={() => {
                    setConfirm(undefined);
                    void act("restore", { id: x.id });
                  }}
                >
                  Confirm restore
                </button>
              </div>
            ) : (
              <button
                disabled={!lead || !!busy}
                onClick={() => setConfirm(x.id)}
              >
                Restore
              </button>
            ),
          ])}
      />
      <Table
        title="Audit · latest 200 events"
        columns={["Time", "Role", "Action", "Details"]}
        rows={w.history.map((h) => [time(h.at), h.role, h.op, h.detail])}
      />
    </>
  );
}
