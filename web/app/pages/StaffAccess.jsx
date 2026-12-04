// Settings → Staff logins (admins only). The admin creates each login (name, username, password), chooses what the
// person may do in each business (pages × actions, or a ready-made role), resets passwords, and blocks or removes logins.
// The server enforces the same access on every request: hiding a button is never the only thing stopping someone.
import { useEffect, useMemo, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime, initials, plural } from "../../shared/lib/format.js";
import { usePolling } from "../../shared/lib/hooks.js";
import { BUSINESS_LIST } from "../../businesses/index.js";
import { ActionButton, Loaded, Panel, Segmented, useSave } from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";
import { useStaff } from "../session.jsx";

export const ACTION_LABEL = { view: "View", add: "Add", edit: "Edit", delete: "Delete / void", print: "Print / download", send: "Signing links" };
const ACTIONS = Object.keys(ACTION_LABEL);

/** A password that's easy to read out: two words and four digits are overkill here, so letters and digits, no look-alikes. */
function suggestPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const pick = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(pick, (b) => abc[b % abc.length]).join("").replace(/(.{5})/, "$1-");
}

const pageLabel = (biz, page) => BUSINESS_LIST.find((b) => b.key === biz)?.nav.find((n) => n.to === page)?.label || page;

/** "Felsmart: 6 pages · FEL Sunny: 2 pages" */
function accessSummary(s) {
  if (s.is_admin) return "Admin: everything, every business";
  const parts = BUSINESS_LIST.filter((b) => s.permissions[b.key]).map((b) => `${b.name}: ${plural(Object.keys(s.permissions[b.key]).length, "page")}`);
  return parts.join(" · ") || "No access";
}

export function StaffCard() {
  const me = useStaff();
  const state = usePolling("/api/staff", 60000);
  const [editing, setEditing] = useState(null);      // a staff row, or "new"
  const [resetting, setResetting] = useState(null);
  return (
    <Panel collapsible title="Staff logins" icon="users" id="staff"
      aside={<button type="button" className="btn btn-sm" onClick={() => setEditing("new")}><Icon name="plus" size={16} />Add staff</button>}>
      <Loaded state={state} blocks={[160]}>
        {(data) => (
          <>
            <ul className="staff-list">
              {data.staff.map((s) => (
                <li key={s.id} className={s.blocked ? "staff-blocked" : s.status === "pending" ? "staff-pending" : ""}>
                  <Avatar initials={initials(s.name)} size={40} tone={s.is_admin ? "ink" : ""} />
                  <span className="stack-sm grow" style={{ minWidth: 0 }}>
                    <b className="normal">
                      {s.name}{s.id === me.id ? <span className="muted"> (you)</span> : null}{" "}
                      {s.is_admin ? <span className="tag tag-good">Admin</span> : <span className="tag tag-info">{s.role || "Custom"}</span>}{" "}
                      {s.blocked ? <span className="tag tag-bad">Blocked</span> : null}
                      {s.status === "pending" ? <span className="tag tag-warn">Waiting for approval</span> : null}
                    </b>
                    <span className="muted small staff-meta">
                      {s.username ? <span><Icon name="user" size={13} /> {s.username}</span> : <span className="agr-gap">No username yet</span>}
                      {s.email ? <span>{s.email}</span> : null}
                      <span>{s.last_signin ? `Last signed in ${dateTime(s.last_signin)}` : "Never signed in"}</span>
                    </span>
                    <span className="small ink-2">{accessSummary(s)}</span>
                  </span>
                  <span className="row wrap staff-actions">
                    {s.status === "pending" ? (
                      <ActionButton post={`/api/staff/${s.id}/approve`} className="btn btn-primary btn-sm" success={`${s.name} can now sign in.`}
                        onDone={state.reload}>Approve</ActionButton>
                    ) : null}
                    <button type="button" className="btn btn-sm" onClick={() => setEditing(s)}><Icon name="edit" size={15} />Access</button>
                    <button type="button" className="btn btn-sm" onClick={() => setResetting(s)}><Icon name="key" size={15} />Password</button>
                    {s.id !== me.id && !s.is_admin ? (
                      <ActionButton post={`/api/staff/${s.id}/block`} body={{ blocked: !s.blocked }} onDone={state.reload}
                        className="btn btn-sm" confirm={s.blocked ? null : "Block now?"}
                        success={s.blocked ? `${s.name} can sign in again.` : `${s.name} is blocked and signed out.`}>
                        <Icon name={s.blocked ? "check" : "ban"} size={15} />{s.blocked ? "Unblock" : "Block"}
                      </ActionButton>
                    ) : null}
                    {s.id !== me.id ? (
                      <ActionButton post={`/api/staff/${s.id}/delete`} className="btn btn-ghost btn-sm" confirm="Remove for good?"
                        success={`${s.name}'s login was removed.`} onDone={state.reload}><Icon name="trash" size={15} />Remove</ActionButton>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted xsmall" style={{ marginTop: 14 }}>
              You make every login here: staff sign in with the username and password you give them. Admins can do everything,
              including this. Blocking someone or resetting their password signs them out at once. Everything anyone does is in the Audit log.
            </p>
            {editing ? <StaffForm row={editing === "new" ? null : editing} options={data} me={me}
              onClose={() => setEditing(null)} onDone={async () => { await state.reload(); setEditing(null); }} /> : null}
            {resetting ? <ResetPassword row={resetting} onClose={() => setResetting(null)}
              onDone={async () => { await state.reload(); setResetting(null); }} /> : null}
          </>
        )}
      </Loaded>
    </Panel>
  );
}

function ResetPassword({ row, onClose, onDone }) {
  const [password, setPassword] = useState(suggestPassword);
  const { busy, error, save } = useSave(onDone);
  return (
    <Dialog title={`New password for ${row.name}`} onClose={onClose} width={460}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(`/api/staff/${row.id}/password`, { password }, `${row.name}'s password was changed. They're signed out everywhere.`); }}>
        <p className="muted small">Their old password stops working and they're signed out on every device. Give them the new one privately.</p>
        <label className="field"><span className="field-label">New password <span className="field-hint">(8 characters or more)</span></span>
          <PasswordField value={password} onChange={setPassword} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Set new password</button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

function PasswordField({ value, onChange }) {
  const toast = useToast();
  return (
    <div className="row wrap" style={{ gap: 8 }}>
      <div style={{ flex: "1 1 200px", minWidth: 0 }}><SecretInput value={value} onChange={onChange} autoComplete="new-password" required /></div>
      <button type="button" className="btn btn-sm" onClick={() => onChange(suggestPassword())} title="Make up a new one"><Icon name="refresh" size={15} />New</button>
      <button type="button" className="btn btn-sm" title="Copy" onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success("Password copied."))}>
        <Icon name="clipboard" size={15} />Copy
      </button>
    </div>
  );
}

/** Add someone, or change their name, username and access. */
function StaffForm({ row, options, me, onClose, onDone }) {
  const [f, setF] = useState(() => ({
    name: row?.name || "", username: row?.username || "", email: row?.email || "", password: row ? "" : suggestPassword(),
    is_admin: row ? row.is_admin : false, role: row?.role && row.role !== "Admin" ? row.role : "Sales staff",
    permissions: row && !row.is_admin ? row.permissions : options.presets.find((p) => p.key === "sales").access,
  }));
  // businesses shown ticked: the ones with any page, plus any the admin just ticked (empty for now)
  const [open, setOpen] = useState(() => new Set(Object.keys(f.permissions)));
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: typeof e === "string" ? e : e.target.value }));
  const self = row?.id === me.id;

  // the username from the name, until they type one
  const [typedUser, setTypedUser] = useState(!!row?.username);
  useEffect(() => {
    if (!typedUser) setF((x) => ({ ...x, username: x.name.trim().toLowerCase().split(/\s+/)[0]?.replace(/[^a-z0-9._-]/g, "") || "" }));
  }, [f.name, typedUser]);

  const applyPreset = (p) => {
    // a preset fills the businesses that are ticked (all of them if none is)
    const bizs = open.size ? [...open] : BUSINESS_LIST.map((b) => b.key);
    setF((x) => ({ ...x, role: p.label, permissions: Object.fromEntries(bizs.map((b) => [b, p.access[b]])) }));
    setOpen(new Set(bizs));
  };
  const toggleBiz = (b) => {
    const next = new Set(open);
    if (next.has(b)) {
      next.delete(b);
      setF((x) => { const p = { ...x.permissions }; delete p[b]; return { ...x, permissions: p }; });
    } else {
      next.add(b);
      const preset = options.presets.find((p) => p.label === f.role);
      setF((x) => ({ ...x, permissions: { ...x.permissions, [b]: preset ? preset.access[b] : { dashboard: ["view"] } } }));
    }
    setOpen(next);
  };
  const toggle = (b, page, action) => setF((x) => {
    const pages = { ...(x.permissions[b] || {}) };
    let acts = pages[page] || [];
    if (acts.includes(action)) acts = action === "view" ? [] : acts.filter((a) => a !== action);   // no view: nothing on that page
    else acts = [...new Set([...acts, action, "view"])];
    if (acts.length) pages[page] = acts; else delete pages[page];
    return { ...x, role: "Custom", permissions: { ...x.permissions, [b]: pages } };
  });
  const rowAll = (b, page, on) => setF((x) => {
    const pages = { ...(x.permissions[b] || {}) };
    if (on) pages[page] = [...options.pages[b][page]]; else delete pages[page];
    return { ...x, role: "Custom", permissions: { ...x.permissions, [b]: pages } };
  });

  function submit(e) {
    e.preventDefault();
    const body = { name: f.name, username: f.username, email: f.email, is_admin: f.is_admin, role: f.role, permissions: f.permissions };
    if (!row) body.password = f.password;
    save(row ? `/api/staff/${row.id}` : "/api/staff", body,
      row ? `${f.name}'s login was updated.` : `${f.name} can now sign in as "${f.username}". Give them the password privately.`);
  }

  return (
    <Dialog title={row ? `${row.name}: login and access` : "New staff login"} onClose={onClose} width={860} closeOnOutside={false}>
      <form className="stack" style={{ gap: 18 }} onSubmit={submit}>
        <div className="form-grid">
          <label className="field"><span className="field-label">Name</span>
            <input className="input sm" value={f.name} onChange={set("name")} maxLength={80} required autoFocus={!row} /></label>
          <label className="field"><span className="field-label">Username <span className="field-hint">(what they type to sign in)</span></span>
            <input className="input sm" value={f.username} autoCapitalize="none" spellCheck={false} maxLength={30} required
              onChange={(e) => { setTypedUser(true); setF((x) => ({ ...x, username: e.target.value.toLowerCase().replace(/\s/g, "") })); }} /></label>
          <label className="field"><span className="field-label">Email <span className="field-hint">(optional; they can sign in with it too)</span></span>
            <input className="input sm" type="email" value={f.email} onChange={set("email")} maxLength={120} /></label>
          {!row ? (
            <label className="field" style={{ gridColumn: "1 / -1" }}><span className="field-label">Password <span className="field-hint">(give it to them privately)</span></span>
              <PasswordField value={f.password} onChange={set("password")} /></label>
          ) : null}
        </div>

        <div className="stack" style={{ gap: 10 }}>
          <span className="field-label">What they can do</span>
          <Segmented label="Kind of login" value={f.is_admin ? "admin" : "staff"} onChange={(v) => setF((x) => ({ ...x, is_admin: v === "admin" }))}
            options={[{ value: "staff", label: "Staff: only what you tick" }, { value: "admin", label: "Admin: everything" }]} />
          {self && row?.is_admin ? <p className="muted small">You can't take admin away from your own login.</p> : null}
        </div>

        {f.is_admin ? (
          <div className="notice">Admins can open every business and page, do every action, manage staff logins and read the Audit log.</div>
        ) : (
          <>
            <div className="stack" style={{ gap: 8 }}>
              <span className="small strong">Start from a role <span className="muted normal">(then change any box)</span></span>
              <div className="acc-presets">
                {options.presets.map((p) => (
                  <button key={p.key} type="button" className={`acc-preset${f.role === p.label ? " on" : ""}`} onClick={() => applyPreset(p)}>
                    <b>{p.label}</b><span className="muted xsmall">{p.hint}</span>
                  </button>
                ))}
              </div>
              {f.role === "Custom" ? <span className="muted xsmall">Custom access</span> : null}
            </div>
            {BUSINESS_LIST.map((b) => (
              <BizAccess key={b.key} biz={b} on={open.has(b.key)} pages={options.pages[b.key]} given={f.permissions[b.key] || {}}
                onToggle={() => toggleBiz(b.key)} onCell={(page, a) => toggle(b.key, page, a)} onRow={(page, on) => rowAll(b.key, page, on)} />
            ))}
          </>
        )}

        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{row ? "Save" : "Create login"}</button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

/** One business: tick it to let them in, then a page × action grid. */
function BizAccess({ biz, on, pages, given, onToggle, onCell, onRow }) {
  const count = Object.keys(given).length;
  return (
    <section className={`acc-biz${on ? " on" : ""}`} style={{ "--biz": biz.color }}>
      <label className="acc-biz-head">
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="acc-dot" aria-hidden="true" />
        <b className="grow">{biz.name}</b>
        <span className="muted small">{on ? plural(count, "page") : "No access"}</span>
      </label>
      {on ? (
        <div className="acc-scroll">
          <table className="acc-table">
            <thead>
              <tr><th>Page</th>{ACTIONS.map((a) => <th key={a}>{ACTION_LABEL[a]}</th>)}<th aria-label="All" /></tr>
            </thead>
            <tbody>
              {Object.entries(pages).map(([page, acts]) => {
                const has = given[page] || [];
                const all = acts.every((a) => has.includes(a));
                return (
                  <tr key={page} className={has.length ? "" : "off"}>
                    <th scope="row">{pageLabel(biz.key, page)}</th>
                    {ACTIONS.map((a) => (
                      <td key={a}>
                        {acts.includes(a) ? (
                          <input type="checkbox" checked={has.includes(a)} onChange={() => onCell(page, a)}
                            aria-label={`${biz.name}, ${pageLabel(biz.key, page)}: ${ACTION_LABEL[a]}`} />
                        ) : <span className="acc-na" aria-hidden="true">·</span>}
                      </td>
                    ))}
                    <td><button type="button" className="link-btn xsmall" onClick={() => onRow(page, !all)}>{all ? "None" : "All"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
