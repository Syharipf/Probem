import type { ReactNode } from "react";
export function Table({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: string[];
  rows: ReactNode[][];
}) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="scrollRegion" role="region" aria-label={title + " results"} tabIndex={0}>
        <table aria-label={title}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length}>No entries yet</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
