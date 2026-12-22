import type { Workspace } from "../../workspace";

function Ratio({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  return (
    <div className="closeRatio">
      <span>{label}</span>
      <progress max={total || 1} value={value} aria-label={label} />
      <small>
        {value} / {total}
      </small>
      <strong>{total ? Math.round((100 * value) / total) + "%" : "—"}</strong>
    </div>
  );
}
export function Metrics({ state: s }: { state: Workspace["state"] }) {
  const latest = new Map(s.attempts.map((a) => [a.case, a]));
  const counts = new Map<string, number>();
  for (const c of s.cases) {
    const key = latest.get(c.id)?.status ?? "Not run";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const m = s.metrics;
  const open = s.defects.filter((d) => d.status !== "closed");
  return (
    <>
      <section className="stageCard">
        <h2>Coverage & results</h2>
        <Ratio label="Requirements mapped" value={m.mapped} total={m.total} />
        <Ratio
          label="Conclusive cases"
          value={m.conclusive}
          total={m.planned}
        />
        <Ratio label="Pass rate" value={m.passes} total={m.conclusive} />
        <Ratio
          label="Closed defects"
          value={s.defects.length - open.length}
          total={s.defects.length}
        />
        <p>
          Pass rate uses the latest pass or fail result per case, excluding
          inconclusive outcomes. A dash means there is no denominator.
        </p>
      </section>
      <section className="stageCard">
        <h2>Latest outcomes</h2>
        <p>
          {s.attempts.length} attempts · {m.retries} retries · {open.length}{" "}
          unresolved defects
        </p>
        {Array.from(counts, ([label, value]) => (
          <Ratio key={label} label={label} value={value} total={m.planned} />
        ))}
        {!counts.size && (
          <p>Add test cases in Development to track outcomes.</p>
        )}
      </section>
    </>
  );
}
