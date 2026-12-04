import { useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../../shared/components/ui.jsx";
import { ActionButton } from "./common.jsx";

const ORDER = { bad: 0, info: 1, warn: 2, good: 3 };

export function AlertList({ alerts, onDone, initial = 5 }) {
  const [all, setAll] = useState(false);
  if (!alerts.length) {
    return <EmptyState icon="checkCircle" title="All clear">Nothing needs your attention right now.</EmptyState>;
  }
  const sorted = [...alerts].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const shown = all ? sorted : sorted.slice(0, initial);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <ul className="alerts">
        {shown.map((a) => (
          <li key={a.id} className={`alert alert-${a.level}`}>
            <div className="row wrap" style={{ alignItems: "baseline", gap: "6px 8px" }}>
              <span className={`tag tag-${a.level}`}>{a.kind}</span>
              <span className="strong small">{a.title}</span>
            </div>
            <p className="small ink-2">{a.detail}</p>
            {a.actions.length || a.link ? (
              <div className="row wrap">
                {a.actions.map((x) => (
                  <ActionButton key={x.label} post={x.post} body={x.body} onDone={onDone}
                    className={`btn btn-sm${x.primary ? " btn-dark" : ""}`}>
                    {x.label}
                  </ActionButton>
                ))}
                {a.link ? <Link className="btn btn-sm" to={a.link}>Place drivers</Link> : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {sorted.length > initial ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${sorted.length}`}
        </button>
      ) : null}
    </div>
  );
}
