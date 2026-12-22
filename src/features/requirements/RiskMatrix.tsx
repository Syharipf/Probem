import type { Risk } from "../../workspace";

import {
  likelihoods,
  impacts,
  type Rating,
  score,
  matches,
  level,
} from "./riskModel";
const scale = [1, 2, 3, 4, 5];
export function RiskMatrix({
  rows,
  editing,
  selected,
  choose,
  disabled,
}: {
  rows: Risk[];
  editing: boolean;
  selected?: Rating;
  choose: (rating: Rating) => void;
  disabled: boolean;
}) {
  return (
    <section className="riskMatrix" aria-label="Risk matrix">
      <h2>Risk matrix</h2>
      <p>
        {editing
          ? "Choose a cell to set both ratings."
          : "Select a count to filter the list."}
      </p>
      <div className="heatGrid">
        <span className="riskAxis">Likelihood</span>
        {[...scale].reverse().map((likelihood) => (
          <div key={likelihood} className="heatRow">
            <small title={likelihoods[likelihood - 1]}>{likelihood}</small>
            {scale.map((impact) => {
              const cell = { likelihood, impact };
              const count = rows.filter((row) => matches(row, cell)).length;
              const active = !!selected && matches(cell, selected);
              const title =
                likelihoods[likelihood - 1] +
                " × " +
                impacts[impact - 1] +
                " · " +
                level(cell) +
                " (" +
                score(cell) +
                ")";
              return (
                <button
                  key={impact}
                  type="button"
                  data-level={level(cell)}
                  aria-pressed={active}
                  title={title}
                  aria-label={
                    "Likelihood " +
                    likelihood +
                    ", impact " +
                    impact +
                    ", " +
                    level(cell) +
                    (editing
                      ? " score " + score(cell)
                      : ", " + count + " risks")
                  }
                  disabled={disabled || (!editing && !count)}
                  onClick={() => choose(cell)}
                >
                  {editing ? score(cell) : count || ""}
                </button>
              );
            })}
          </div>
        ))}
        <div className="heatRow">
          <i />
          {scale.map((i) => (
            <small key={i} title={impacts[i - 1]}>
              {i}
            </small>
          ))}
        </div>
        <small className="riskImpact">Impact</small>
      </div>
      <div className="riskLegend">
        {[
          ["Low", "1–4"],
          ["Medium", "5–9"],
          ["High", "10–19"],
          ["Critical", "20–25"],
        ].map(([label, range]) => (
          <div data-level={label} key={label}>
            {label}
            <small>{range}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
