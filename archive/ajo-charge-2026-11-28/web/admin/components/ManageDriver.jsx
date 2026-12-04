// Managing one driver: move to another crew, remove from crew, place from the waiting list, reset PIN.
import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { naira, phone as fmtPhone, plural } from "../../shared/lib/format.js";
import Dialog from "./Dialog.jsx";

function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run(url, body, success) {
    setBusy(true);
    try {
      const r = await api.post(url, body);
      if (success) toast.success(typeof success === "function" ? success(r) : success);
      return r;
    } catch (e) {
      toast.error(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/**
 * "Are you sure?" box for taking a driver out of their crew.
 * membersAfter: how many members the crew will have left; tabMin: members needed for Crew Tab.
 */
export function RemoveConfirm({ name, crew, membersAfter, tabMin, busy, onConfirm, onCancel }) {
  return (
    <div className="confirm-box">
      <p>
        <b>{name}</b> goes back to the waiting list and loses their place in line. {crew} keeps its pot.
      </p>
      {membersAfter < tabMin ? (
        <p className="muted small">
          {crew} will have {plural(membersAfter, "member")}, so Crew Tab pauses for the crew until it has {tabMin} again.
        </p>
      ) : null}
      <div className="row wrap">
        <button type="button" className="btn btn-danger" disabled={busy} onClick={onConfirm}>
          {busy ? <Spinner /> : <Icon name="x" size={16} />}Yes, remove
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>Keep them</button>
      </div>
    </div>
  );
}

/** Crews page: confirm removing one member. */
export function RemoveMemberDialog({ member, crew, tabMin, onClose, onDone }) {
  const { busy, run } = useRun();
  async function remove() {
    const r = await run(`/api/admin/drivers/${member.id}/remove-from-crew`, {}, (x) => `${x.driver} left ${x.crew} and is back on the waiting list.`);
    if (r) { onDone(); onClose(); }
  }
  return (
    <Dialog title={`Remove from ${crew.name}?`} onClose={onClose}>
      <RemoveConfirm name={member.name} crew={crew.name} membersAfter={crew.members - 1} tabMin={tabMin}
        busy={busy} onConfirm={remove} onCancel={onClose} />
    </Dialog>
  );
}

/** Drivers page: everything you can do with one driver. */
export function ManageDriverDialog({ driver: d, openCrews, settings, onClose, onDone, onPin }) {
  const { busy, run } = useRun();
  const others = openCrews.filter((c) => c.id !== d.crew_id);
  const [target, setTarget] = useState(others[0] ? String(others[0].id) : "");
  const [removing, setRemoving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const owes = d.owes > 0;

  async function move() {
    const r = await run(`/api/admin/drivers/${d.id}/move`, { crew_id: target }, (x) => `${x.driver} is now in ${x.crew}.`);
    if (r) { onDone(); onClose(); }
  }
  async function remove() {
    const r = await run(`/api/admin/drivers/${d.id}/remove-from-crew`, {}, (x) => `${x.driver} left ${x.crew} and is back on the waiting list.`);
    if (r) { onDone(); onClose(); }
  }
  async function resetPin() {
    const r = await run(`/api/admin/drivers/${d.id}/reset-pin`, {}, null);
    if (r) { onPin(r); onClose(); }
  }

  return (
    <Dialog title="Manage driver" onClose={onClose}>
      <div className="dialog-driver">
        <Avatar initials={d.initials} tone="ink" size={48} />
        <div className="stack-sm grow">
          <b>{d.name}</b>
          <span className="muted small">{d.plate} · {fmtPhone(d.phone)}</span>
        </div>
      </div>

      <section className="dialog-section">
        <span className="dialog-label">Crew</span>
        {d.crew_id ? (
          <>
            <p className="small">In <b>{d.crew}</b>{d.status ? ` · ${d.status}` : ""}</p>
            {owes ? (
              <div className="confirm-box warn">
                <p className="small">
                  {d.name} owes <b>{naira(d.owes)}</b> on Crew Tab. Settle it before moving or removing them.
                </p>
                <Link className="btn btn-sm" to="/crew-tab" onClick={onClose}>Open Crew Tab ledger</Link>
              </div>
            ) : (
              <>
                <div className="field">
                  <span className="field-hint">Move to another crew</span>
                  {others.length ? (
                    <div className="inline-pick">
                      <select className="select sm" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="New crew">
                        {others.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.members} of {settings.crew_size})</option>)}
                      </select>
                      <button type="button" className="btn btn-sm btn-primary" disabled={busy || !target} onClick={move}>Move</button>
                    </div>
                  ) : <span className="muted small">No other crew has space right now.</span>}
                </div>
                {removing ? (
                  <RemoveConfirm name={d.name} crew={d.crew} membersAfter={(d.crew_size || 1) - 1}
                    tabMin={settings.tab_min_members} busy={busy} onConfirm={remove} onCancel={() => setRemoving(false)} />
                ) : (
                  <button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setRemoving(true)}>
                    <Icon name="x" size={16} />Remove from crew
                  </button>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <p className="small">On the waiting list{d.waiting_days ? ` for ${plural(d.waiting_days, "day")}` : ""}.</p>
            {openCrews.length ? (
              <div className="inline-pick">
                <select className="select sm" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Crew">
                  {openCrews.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.members} of {settings.crew_size})</option>)}
                </select>
                <button type="button" className="btn btn-sm btn-primary" disabled={busy || !target} onClick={move}>Add to crew</button>
              </div>
            ) : <span className="muted small">Every crew is full. Create a new crew first.</span>}
          </>
        )}
      </section>

      <section className="dialog-section">
        <span className="dialog-label">Sign-in PIN</span>
        {resetting ? (
          <div className="confirm-box">
            <p className="small">A new 4-digit PIN replaces the old one and signs {d.name} out of the driver app.</p>
            <div className="row wrap">
              <button type="button" className="btn btn-sm btn-dark" disabled={busy} onClick={resetPin}>
                {busy ? <Spinner /> : <Icon name="key" size={16} />}Yes, reset PIN
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResetting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setResetting(true)}><Icon name="key" size={16} />Reset PIN</button>
        )}
      </section>
    </Dialog>
  );
}
