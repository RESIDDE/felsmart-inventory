import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, Chip, EmptyState, PotBoxes, ProgressBar } from "../../shared/components/ui.jsx";
import { plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { ActionButton, Loaded, MEMBER_TONE, PageHeader, Panel, STATUS_TONE } from "../components/common.jsx";
import { CreateCrewForm } from "../components/Forms.jsx";
import { RemoveMemberDialog } from "../components/ManageDriver.jsx";
import { useStaff } from "../session.jsx";

export default function Crews() {
  usePageTitle("Crews", "Ajo Charge Admin");
  const state = usePolling("/api/admin/crews");
  const [adding, setAdding] = useState(false);
  const staff = useStaff();
  const changed = () => { state.reload(); staff.refresh(); };

  return (
    <>
      <PageHeader title="Crews">
        <button className="btn btn-dark" type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          <Icon name={adding ? "x" : "plus"} size={18} />{adding ? "Close" : "New crew"}
        </button>
      </PageHeader>

      {adding ? (
        <Panel title="Create a crew" id="new-crew">
          <CreateCrewForm onDone={() => { setAdding(false); state.reload(); }} onCancel={() => setAdding(false)} />
        </Panel>
      ) : null}

      <Loaded state={state} blocks={[300, 300]}>
        {(data) => data.crews.length ? (
          <div className="crew-cards">
            {data.crews.map((c) => (
              <CrewCard key={c.id} crew={c} settings={data.settings} waiting={data.waiting} onChanged={changed} />
            ))}
          </div>
        ) : (
          <div className="card"><EmptyState icon="users" title="No crews yet">Create the first crew to get started.</EmptyState></div>
        )}
      </Loaded>
    </>
  );
}

function CrewCard({ crew: c, settings: s, waiting, onChanged }) {
  const [removing, setRemoving] = useState(null);
  const tabText = !c.tab_open
    ? `Opens at ${s.tab_min_members} members`
    : `${c.open_tabs} open${c.overdue_tabs ? ` · ${c.overdue_tabs} overdue` : ""}`;

  return (
    <article className="card crew-card" aria-labelledby={`crew-${c.id}`}>
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div className="stack-sm">
          <h2 id={`crew-${c.id}`} className="title" style={{ fontSize: 19 }}>{c.name}</h2>
          <span className="muted xsmall">Since {c.since}</span>
        </div>
        <Chip tone={STATUS_TONE[c.level]}>{c.status}</Chip>
      </div>

      <div className="stack" style={{ gap: 6 }}>
        <div className="between small"><span className="ink-2">Members</span><b className="num">{c.members} / {c.size}</b></div>
        <ProgressBar value={c.members} max={c.size} thin label="Crew members" />
      </div>

      {c.members < c.size ? <AddDriver crew={c} waiting={waiting} onChanged={onChanged} /> : null}

      <div className="crew-stats">
        <div><span>Paid this week</span><b className="num">{c.paid_week}</b></div>
        <div><span>Free Days given</span><b className="num">{c.free_days_total}</b></div>
        <div><span>Crew Tab</span><b className="small">{tabText}</b></div>
      </div>

      <div className="crew-pot">
        <PotBoxes filled={Math.max(0, c.pot_free)} total={s.free_day_charges} mini />
        <span className="small ink-2">
          {c.pot_free < 0 ? `Pot owes ${plural(-c.pot_free, "free charge")}` : `${plural(c.pot_free, "free charge")} saved`}
          {" · "}{c.pot_progress}/{c.rate} toward the next
        </span>
      </div>

      <dl className="kv crew-kv">
        <dt>Next in line</dt><dd>{c.next_up || <span className="muted" style={{ fontWeight: 400 }}>Nobody at target yet</span>}</dd>
        <dt>Free Day ready</dt><dd>{c.ready.length ? c.ready.join(", ") : <span className="muted" style={{ fontWeight: 400 }}>None</span>}</dd>
      </dl>

      {c.members_list.length ? (
        <details className="crew-members">
          <summary>
            <span>Members and line order</span>
            <Icon name="chevronDown" size={16} />
          </summary>
          <ol className="member-list">
            {c.members_list.map((m) => (
              <li key={m.id}>
                <span className="member-pos num">{m.position}</span>
                <Avatar initials={m.initials} size={30} tone={m.has_free_day ? "mint" : ""} />
                <div className="grow stack-sm">
                  <span className="small strong">{m.name}</span>
                  <ProgressBar value={m.rolling} max={s.weekly_target} thin tone={m.status === "At risk" ? "warn" : ""}
                    label={`${m.name}: ${m.rolling} of ${s.weekly_target}`} />
                </div>
                <span className="xsmall ink-2 num">{m.rolling}/{s.weekly_target}</span>
                {m.has_free_day ? <Chip tone="strong">Free Day</Chip> : <Chip tone={MEMBER_TONE[m.status]}>{m.status}</Chip>}
                <button type="button" className="btn btn-icon btn-sm btn-ghost member-remove" disabled={m.owes > 0}
                  onClick={() => setRemoving(m)} aria-label={`Remove ${m.name} from ${c.name}`}
                  title={m.owes > 0 ? "Has an unpaid Crew Tab. Settle it first." : `Remove from ${c.name}`}>
                  <Icon name="x" size={16} />
                </button>
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      {removing ? (
        <RemoveMemberDialog member={removing} crew={c} tabMin={s.tab_min_members}
          onClose={() => setRemoving(null)} onDone={onChanged} />
      ) : null}
    </article>
  );
}

/** Pick someone from the waiting list and add them to this crew. */
function AddDriver({ crew, waiting, onChanged }) {
  const [pick, setPick] = useState("");
  const open = crew.size - crew.members;
  if (!waiting.length) {
    return (
      <div className="add-driver">
        <span className="small ink-2">{plural(open, "open spot")}. Nobody is waiting.</span>
        <Link className="btn btn-sm" to="/drivers">Register a driver</Link>
      </div>
    );
  }
  const value = waiting.some((w) => String(w.id) === pick) ? pick : String(waiting[0].id);
  return (
    <div className="add-driver">
      <span className="small ink-2">{plural(open, "open spot")}</span>
      <div className="inline-pick">
        <select className="select sm" value={value} onChange={(e) => setPick(e.target.value)} aria-label={`Driver to add to ${crew.name}`}>
          {waiting.map((w) => (
            <option key={w.id} value={w.id}>{w.name}{w.area ? ` · ${w.area}` : ""}</option>
          ))}
        </select>
        <ActionButton post={`/api/admin/drivers/${value}/place`} body={{ crew_id: crew.id }} className="btn btn-sm btn-primary"
          success={(r) => `${r.driver} joined ${r.crew}.`} onDone={onChanged}>
          <Icon name="plus" size={16} />Add
        </ActionButton>
      </div>
    </div>
  );
}
