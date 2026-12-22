import { useState } from "react";
import type { Requirement } from "../../workspace";
import "./insights.css";

const statuses = [
  ["Draft", "#959cad"],
  ["In Review", "#dfbb7e"],
  ["Approved", "#70c3ae"],
  ["Rejected", "#e18b82"],
  ["Deferred", "#bb9bdc"],
];
const priorities = [
  ["Critical", "#e18b82"],
  ["High", "#dfbb7e"],
  ["Medium", "#82adce"],
  ["Low", "#86bcb1"],
];

function distribution(
  items: Requirement[],
  key: "priority" | "status",
  palette: string[][],
) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const label = item[key] ?? "";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const groups = palette.map(([label, color]) => ({
    label,
    color,
    count: counts.get(label) ?? 0,
  }));
  const missing =
    items.length - groups.reduce((total, item) => total + item.count, 0);
  if (missing)
    groups.push({ label: "Unset", color: "#bab3ab", count: missing });
  return groups;
}

function Status({ items }: { items: Requirement[] }) {
  const groups = distribution(items, "status", statuses);
  let offset = 0;
  return (
    <section>
      <h3>Status</h3>
      <div className="ri-status">
        <div className="ri-ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r="44"
              stroke="var(--border)"
              strokeWidth="9"
              fill="none"
            />
            {groups.map(({ label, color, count }) => {
              const start = offset;
              const share = (count / Math.max(1, items.length)) * 100;
              offset += share;
              return (
                count > 0 && (
                  <circle
                    key={label}
                    cx="50"
                    cy="50"
                    r="44"
                    stroke={color}
                    strokeWidth="9"
                    fill="none"
                    pathLength="100"
                    strokeDasharray={`${share} 100`}
                    strokeDashoffset={-start}
                    transform="rotate(-90 50 50)"
                  />
                )
              );
            })}
          </svg>
          <div>
            <strong>{items.length}</strong>Total
          </div>
        </div>
        <ul>
          {groups.map(({ label, color, count }) => (
            <li key={label}>
              <i style={{ backgroundColor: color }} />
              {label}
              <b>{count}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Priority({ items }: { items: Requirement[] }) {
  return (
    <section>
      <h3>Priority</h3>
      <ul>
        {distribution(items, "priority", priorities).map(
          ({ label, color, count }) => (
            <li key={label}>
              <div>{label}</div>
              <div className="ri-track">
                <i
                  style={{
                    backgroundColor: color,
                    width: (count / Math.max(1, items.length)) * 100 + "%",
                  }}
                />
              </div>
              <b>{count}</b>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

const day = 86400000;
const days = 14;
const dateLabel = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function Trend({ items }: { items: Requirement[] }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const firstDay = Math.floor(Date.now() / day) - days + 1;
  const counts = Array<number>(days).fill(0);
  let dated = 0;
  for (const item of items) {
    const created = Date.parse(item.createdAt ?? "");
    if (!Number.isFinite(created)) continue;
    dated++;
    const index = Math.floor(created / day) - firstDay;
    if (index >= 0 && index < days) counts[index]++;
  }
  const date = (i: number) => dateLabel.format((firstDay + i) * day);
  const max = Math.max(...counts, 1);
  const x = (i: number) => ((i + 0.5) * 280) / days;
  const y = (v: number) => 64 - (58 * v) / max;
  const selected = cursor ?? days - 1;
  const detail = date(selected) + " · " + counts[selected] + " added";
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <section className="ri-trend">
      <h3>
        Created <small>14 days · UTC</small>
      </h3>
      {items.length > 0 && !dated ? (
        <p>Creation dates unavailable.</p>
      ) : (
        <>
          <div className="ri-value">
            {cursor === null ? total + " added" : detail}
            {dated < items.length && (
              <small>{items.length - dated} undated</small>
            )}
          </div>
          <div className="ri-plot">
            <svg
              viewBox="0 0 280 70"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0 6H280 M0 35H280 M0 64H280"
                stroke="var(--border)"
                fill="none"
              />
              {counts.map((count, i) => (
                <rect
                  key={i}
                  x={x(i) - 6}
                  y={y(count)}
                  width="12"
                  height={64 - y(count)}
                  rx="2"
                  fill={cursor === i ? "#a6e8da" : "#70b8aa"}
                />
              ))}
              {cursor !== null && (
                <line
                  x1={x(cursor)}
                  x2={x(cursor)}
                  y1="0"
                  y2="66"
                  stroke="var(--bright)"
                  strokeDasharray="2 3"
                />
              )}
            </svg>
            <input
              type="range"
              min={0}
              max={days - 1}
              value={selected}
              aria-label="Requirements created each day, UTC"
              aria-valuetext={detail}
              onPointerMove={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setCursor(
                  Math.max(
                    0,
                    Math.min(
                      days - 1,
                      Math.floor(
                        ((event.clientX - box.left) / box.width) * days,
                      ),
                    ),
                  ),
                );
              }}
              onPointerLeave={() => setCursor(null)}
              onFocus={() => setCursor(selected)}
              onBlur={() => setCursor(null)}
              onChange={(e) => setCursor(e.target.valueAsNumber)}
            />
          </div>
          <div className="ri-axis">
            <small>{date(0)}</small>
            <small>{date(7)}</small>
            <small>Today</small>
          </div>
        </>
      )}
    </section>
  );
}

export function Insights({ items }: { items: Requirement[] }) {
  return (
    <div
      className="req-insights"
      role="region"
      aria-label="Requirement statistics"
    >
      <div className="ri-strip">
        <Trend items={items} />
        <Status items={items} />
        <Priority items={items} />
      </div>
    </div>
  );
}
