import { Plus, X } from "lucide-react";

export function Examples({ rows, change }: {
  rows: string[][];
  change?: (rows: string[][]) => void;
}) {
  return (
    <div className="acExamples">
      <div className="acLine">
        <b>Scenario Outline · {rows.length - 1} examples</b>
        {change && <button type="button" onClick={() => change([])}>Remove examples</button>}
      </div>
      <div className="exampleScroll">
        <table aria-label="Examples">
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => {
                  const Cell = i ? "td" : "th";
                  return <Cell key={j}>
                    {change ? <input value={value}
                      aria-label={i ? "Example " + i + " · " + (rows[0][j] || j + 1) : "Column " + (j + 1)}
                      onChange={(e) => change(rows.map((values, r) => r !== i ? values :
                        values.map((v, c) => c === j ? e.target.value : v)))} /> : value}
                    {change && !i && row.length > 1 && <button type="button"
                      aria-label={"Remove column " + (j + 1)}
                      onClick={() => change(rows.map((values) => values.filter((_, c) => c !== j)))}><X /></button>}
                  </Cell>;
                })}
                {change && <td>{i > 0 && rows.length > 2 && <button type="button"
                  aria-label={"Remove example " + i}
                  onClick={() => change(rows.filter((_, index) => index !== i))}><X /></button>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {change && <div className="acLine">
        <button type="button" disabled={rows.length >= 51}
          onClick={() => change([...rows, rows[0].map(() => "")])}><Plus /> Row</button>
        <button type="button" disabled={rows[0].length >= 10}
          onClick={() => change(rows.map((row) => [...row, ""]))}><Plus /> Column</button>
      </div>}
    </div>
  );
}
