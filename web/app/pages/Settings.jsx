import { useEffect, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { date, initials } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz } from "../business.jsx";
import { ActionButton, Loaded, PageHeader, Panel, Toggle, useSave } from "../components/common.jsx";
import Wordmark from "../components/Wordmark.jsx";
import { useStaff } from "../session.jsx";

export default function Settings() {
  const biz = useBiz();
  usePageTitle(`Settings · ${biz.name}`);
  const state = usePolling(biz.api("/settings"), 60000);
  return (
    <>
      <PageHeader title="Settings" />
      <Loaded state={state} blocks={[480]}>
        {(data) => (
          <div className="settings-grid">
            <div className="stack" style={{ gap: 20 }}>
              <p className="page-intro">Settings for <b>{biz.name}</b>: its letterhead, bank accounts, documents and expense categories. Each business in the group has its own. Staff accounts are shared by all of them.</p>
              <CompanyCard company={data.company} logo={data.logo} onDone={state.reload} />
              <BankAccountsCard accounts={data.bank_accounts} kinds={data.doc_kinds} onDone={state.reload} />
              <DocumentsCard documents={data.documents} onDone={state.reload} />
            </div>
            <div className="stack" style={{ gap: 20 }}>
              <CategoriesCard categories={data.categories} onDone={state.reload} />
              <StaffCard staff={data.staff} onDone={state.reload} />
              <AccountCard />
              {data.demo ? <SampleDataCard onDone={state.reload} /> : null}
            </div>
          </div>
        )}
      </Loaded>
    </>
  );
}

/** Keeps a form's values in step with the server after a save or reload, and says whether anything changed. */
function useDraft(saved) {
  const key = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(JSON.parse(key)), [key]);
  const dirty = JSON.stringify(draft) !== key;
  return [draft, setDraft, dirty, () => setDraft(JSON.parse(key))];
}

function SaveRow({ busy, dirty, label, onUndo }) {
  return (
    <div className="row wrap">
      <button className="btn btn-dark btn-sm" type="submit" disabled={busy || !dirty}>{busy ? <Spinner /> : null}{label}</button>
      {dirty ? <button className="btn btn-ghost btn-sm" type="button" onClick={onUndo} disabled={busy}>Undo</button> : null}
    </div>
  );
}

// ---------------------------------------------------------------- company, logo, bank, documents

function CompanyCard({ company, logo, onDone }) {
  const biz = useBiz();
  const [f, setF, dirty, undo] = useDraft(company);
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const missing = !company.address || (!company.phone && !company.email);
  return (
    <Panel collapsible title="Company details" icon="building" tone="night" id="company">
      <p className="muted small card-note">
        Printed at the top of every invoice, receipt and proforma.{missing ? " Add the address and a phone number so documents look complete." : ""}
      </p>
      <LogoPicker logo={logo} onDone={onDone} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api("/settings/company"), f, "Company details saved."); }}>
        <FormError>{error}</FormError>
        <label className="field"><span className="field-label">Company name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required /></label>
        <label className="field"><span className="field-label">Address</span>
          <textarea className="input textarea" rows={2} value={f.address} onChange={set("address")} maxLength={240}
            placeholder="Street, area, city" /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Phone</span>
            <input className="input sm" value={f.phone} onChange={set("phone")} maxLength={120} inputMode="tel" /></label>
          <label className="field"><span className="field-label">Email</span>
            <input className="input sm" type="email" value={f.email} onChange={set("email")} maxLength={120} /></label>
          <label className="field"><span className="field-label">Website</span>
            <input className="input sm" value={f.website} onChange={set("website")} maxLength={120} placeholder="www.example.com" /></label>
          <label className="field"><span className="field-label">RC number</span>
            <input className="input sm" value={f.rc_number} onChange={set("rc_number")} maxLength={40} placeholder="CAC registration" /></label>
        </div>
        <SaveRow busy={busy} dirty={dirty} label="Save company details" onUndo={undo} />
      </form>
    </Panel>
  );
}

/** Shrinks the chosen image in the browser so it stays small, then uploads it as a data: URL. */
function LogoPicker({ logo, onDone }) {
  const biz = useBiz();
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    try {
      const url = await shrink(file);
      await api.post(biz.api("/settings/logo"), { logo: url });
      toast.success("Logo updated. New documents will use it.");
      await onDone();
    } catch (e) {
      toast.error(e.message || "That image couldn't be used.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function reset() {
    setBusy(true);
    try {
      await api.post(biz.api("/settings/logo"), { logo: null });
      toast.success("Back to the built-in letterhead.");
      await onDone();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="logo-picker">
      <div className="logo-preview">{logo || biz.logo ? <img src={logo || biz.logo} alt="Logo on documents" /> : <Wordmark name={biz.name} color={biz.color} />}</div>
      <div className="stack-sm">
        <span className="small">Logo on documents</span>
        <span className="muted xsmall">PNG, JPG or WebP. A wide logo on a transparent or white background prints best.</span>
        <div className="row wrap" style={{ marginTop: 6 }}>
          <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Spinner /> : <Icon name="upload" size={16} />}Upload logo
          </button>
          {logo ? <button type="button" className="btn btn-ghost btn-sm" onClick={reset} disabled={busy}>Remove uploaded logo</button> : null}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files[0])} />
      </div>
    </div>
  );
}

function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 900 / img.width, 300 / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(src);
      let url = canvas.toDataURL("image/png");
      if (url.length > 380000) url = canvas.toDataURL("image/webp", 0.9);
      if (url.length > 380000) return reject(new Error("That logo is too detailed. Try a smaller or simpler image."));
      return resolve(url);
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("That file isn't an image the browser can read.")); };
    img.src = src;
  });
}

function BankAccountsCard({ accounts, kinds, onDone }) {
  const biz = useBiz();
  const [list, setList, dirty, undo] = useDraft(accounts);
  const { busy, error, save } = useSave(onDone);
  const setAt = (i, patch) => setList(list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const add = () => setList([...list, { id: "", bank_name: "", account_name: list[0]?.account_name || "", account_number: "",
    use: list.length ? [] : Object.keys(kinds) }]);
  return (
    <Panel collapsible title="Bank accounts" icon="banknote" tone="amber" id="bank">
      <p className="muted small card-note">
        Printed on invoices and proformas so customers know where to pay. Choose which documents each account goes on;
        you can still switch it off, or pick another account, on each invoice or proforma.
      </p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api("/settings/bank-accounts"), { accounts: list }, "Bank accounts saved."); }}>
        {list.length ? (
          <ul className="bank-list">
            {list.map((a, i) => (
              <li key={i} className="bank-item">
                <div className="between">
                  <b className="small">{a.bank_name && a.account_number ? `${a.bank_name} · ${a.account_number}` : `Account ${i + 1}`}</b>
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove account ${i + 1}`}
                    onClick={() => setList(list.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button>
                </div>
                <div className="form-grid">
                  <label className="field"><span className="field-label">Bank</span>
                    <input className="input sm" value={a.bank_name} onChange={(e) => setAt(i, { bank_name: e.target.value })} maxLength={120}
                      placeholder="e.g. Zenith Bank" required /></label>
                  <label className="field"><span className="field-label">Account number</span>
                    <input className="input sm num" inputMode="numeric" value={a.account_number} maxLength={20} required
                      onChange={(e) => setAt(i, { account_number: e.target.value.replace(/\D/g, "") })} placeholder="10 digits" /></label>
                </div>
                <label className="field"><span className="field-label">Account name</span>
                  <input className="input sm" value={a.account_name} onChange={(e) => setAt(i, { account_name: e.target.value })} maxLength={120} required /></label>
                <div className="bank-use">
                  <span className="field-label">Print on</span>
                  {Object.entries(kinds).map(([k, label]) => (
                    <Toggle key={k} small label={label} checked={a.use.includes(k)}
                      onChange={(on) => setAt(i, { use: on ? Object.keys(kinds).filter((x) => x === k || a.use.includes(x)) : a.use.filter((x) => x !== k) })} />
                  ))}
                </div>
                {!a.use.length ? <span className="field-hint">Not printed unless it's picked on an invoice or proforma.</span> : null}
              </li>
            ))}
          </ul>
        ) : <p className="muted small">No bank accounts yet. Invoices and proformas don't say where to pay until you add one.</p>}
        <div className="row wrap">
          <button type="button" className="btn btn-sm" onClick={add} disabled={list.length >= 10}><Icon name="plus" size={16} />Add account</button>
        </div>
        <FormError>{error}</FormError>
        <SaveRow busy={busy} dirty={dirty} label="Save bank accounts" onUndo={undo} />
      </form>
    </Panel>
  );
}

function DocumentsCard({ documents, onDone }) {
  const biz = useBiz();
  const [f, setF, dirty, undo] = useDraft({ ...documents, vat_rate: String(documents.vat_rate), proforma_valid_days: String(documents.proforma_valid_days) });
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Panel collapsible title="Invoices, receipts and proformas" icon="file" tone="accent" id="documents">
      <p className="muted small card-note">Changes apply to documents issued from now on. Issued documents never change.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api("/settings/documents"), f, "Document settings saved."); }}>
        <FormError>{error}</FormError>
        <div className="form-grid">
          <label className="field"><span className="field-label">VAT rate (%)</span>
            <input className="input sm num" inputMode="decimal" value={f.vat_rate} onChange={set("vat_rate")} maxLength={5} />
            <span className="field-hint">Added when "Add VAT" is ticked on a sale or proforma.</span></label>
          <label className="field"><span className="field-label">Proformas are valid for (days)</span>
            <input className="input sm num" inputMode="numeric" value={f.proforma_valid_days} maxLength={3}
              onChange={(e) => setF({ ...f, proforma_valid_days: e.target.value.replace(/\D/g, "") })} /></label>
        </div>
        <label className="field"><span className="field-label">Terms on invoices</span>
          <textarea className="input textarea" rows={2} value={f.invoice_terms} onChange={set("invoice_terms")} maxLength={600} /></label>
        <label className="field"><span className="field-label">Terms on proformas</span>
          <textarea className="input textarea" rows={2} value={f.proforma_terms} onChange={set("proforma_terms")} maxLength={600} /></label>
        <label className="field"><span className="field-label">Note at the bottom of receipts</span>
          <input className="input sm" value={f.receipt_note} onChange={set("receipt_note")} maxLength={600} /></label>
        <div className="field">
          <Toggle checked={!!f.receipt_download} onChange={(on) => setF({ ...f, receipt_download: on })}
            label="Customers can download receipts sent to them to sign" />
          <span className="field-hint">The starting choice for each new signing link. You can still change it on any receipt.</span>
        </div>
        <SaveRow busy={busy} dirty={dirty} label="Save document settings" onUndo={undo} />
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------- categories, staff, account, sample data

function CategoriesCard({ categories, onDone }) {
  const biz = useBiz();
  const [list, setList, dirty, undo] = useDraft(categories);
  const [adding, setAdding] = useState("");
  const { busy, error, save, setError } = useSave(onDone);

  function add(e) {
    e.preventDefault();
    const name = adding.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (list.some((c) => c.toLowerCase() === name.toLowerCase())) return setError(`"${name}" is already on the list.`);
    setList([...list, name]);
    setAdding("");
    setError("");
  }

  return (
    <Panel collapsible title="Expense categories" icon="wallet" id="categories">
      <p className="muted small card-note">The choices when recording a company expense. Removing one doesn't change expenses already recorded.</p>
      <ul className="tag-list">
        {list.map((c) => (
          <li key={c} className="tag-item">
            {c}
            <button type="button" aria-label={`Remove ${c}`} onClick={() => setList(list.filter((x) => x !== c))}><Icon name="x" size={14} /></button>
          </li>
        ))}
      </ul>
      <form className="inline-pick" onSubmit={add} style={{ marginTop: 14 }}>
        <input className="input sm" value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={40} placeholder="New category, e.g. Insurance"
          aria-label="New category" />
        <button className="btn btn-sm" type="submit" disabled={!adding.trim()}><Icon name="plus" size={16} />Add</button>
      </form>
      <FormError>{error}</FormError>
      {dirty ? (
        <div className="row wrap" style={{ marginTop: 14 }}>
          <button className="btn btn-dark btn-sm" type="button" disabled={busy}
            onClick={() => save(biz.api("/settings/categories"), { categories: list }, "Categories saved.")}>
            {busy ? <Spinner /> : null}Save categories
          </button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={undo} disabled={busy}>Undo</button>
        </div>
      ) : null}
    </Panel>
  );
}

function StaffCard({ staff, onDone }) {
  const me = useStaff();
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const { busy, error, save } = useSave(async () => { await onDone(); setAdding(false); setF({ name: "", email: "", password: "" }); });
  const active = staff.filter((s) => s.status !== "pending").length;
  const waiting = staff.length - active;
  return (
    <Panel collapsible title={waiting ? `Staff accounts · ${waiting} waiting` : "Staff accounts"} icon="users" id="staff"
      aside={!adding ? <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add staff</button> : null}>
      <ul className="staff-list">
        {staff.map((s) => s.status === "pending" ? (
          // made on the sign-in page: can't sign in until someone here approves it
          <li key={s.id} className="staff-pending">
            <Avatar initials={initials(s.name)} size={40} />
            <span className="stack-sm grow">
              <b className="normal">{s.name} <span className="tag tag-warn">Waiting for approval</span></b>
              <span className="muted small">{s.email} · asked {date(s.created_at)}</span>
            </span>
            <span className="row wrap">
              <ActionButton post={`/api/staff/${s.id}/approve`} className="btn btn-primary btn-sm"
                success={`${s.name} can now sign in.`} onDone={onDone}>Approve</ActionButton>
              <ActionButton post={`/api/staff/${s.id}/delete`} className="btn btn-ghost btn-sm" confirm="Turn down?"
                success={`${s.name}'s request was turned down.`} onDone={onDone}>Turn down</ActionButton>
            </span>
          </li>
        ) : (
          <li key={s.id}>
            <Avatar initials={initials(s.name)} size={40} />
            <span className="stack-sm grow">
              <b className="normal">{s.name}{s.id === me.id ? <span className="muted"> (you)</span> : null}</b>
              <span className="muted small">{s.email} · since {date(s.created_at)}</span>
            </span>
            {s.id !== me.id && active > 1 ? (
              <ActionButton post={`/api/staff/${s.id}/delete`} className="btn btn-ghost btn-sm" confirm="Remove?"
                success={`${s.name} can no longer sign in.`} onDone={onDone}>Remove</ActionButton>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save("/api/staff", f, `${f.name} can now sign in.`); }}>
          <b>New staff account</b>
          <div className="form-grid">
            <label className="field"><span className="field-label">Name</span>
              <input className="input sm" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} required autoFocus /></label>
            <label className="field"><span className="field-label">Email</span>
              <input className="input sm" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={120} required /></label>
          </div>
          <label className="field"><span className="field-label">Password <span className="field-hint">(8 characters or more; give it to them privately)</span></span>
            <SecretInput value={f.password} onChange={(password) => setF({ ...f, password })} autoComplete="new-password" required /></label>
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Create account</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAdding(false)} disabled={busy}>Cancel</button>
          </div>
        </form>
      ) : null}
      <p className="muted xsmall" style={{ marginTop: 14 }}>One account signs in to all four businesses. Each sale, receipt and expense records who entered it.
        People can also create an account on the sign-in page; it appears here to approve before they can sign in.</p>
    </Panel>
  );
}

function AccountCard() {
  const staff = useStaff();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ current: "", new: "" });
  const { busy, error, save } = useSave(() => { setOpen(false); setF({ current: "", new: "" }); });
  return (
    <Panel collapsible title="Your account" id="account">
      <div className="stack" style={{ gap: 16 }}>
        <div className="row" style={{ gap: 12 }}>
          <Avatar initials={initials(staff.name)} tone="ink" size={48} />
          <div className="stack-sm grow">
            <b className="normal">{staff.name}</b>
            <span className="muted small">{staff.email}</span>
          </div>
        </div>
        {open ? (
          <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save("/api/account/password", f, "Password changed. You're signed out everywhere else."); }}>
            <label className="field"><span className="field-label">Current password</span>
              <SecretInput value={f.current} onChange={(current) => setF({ ...f, current })} autoComplete="current-password" required /></label>
            <label className="field"><span className="field-label">New password <span className="field-hint">(8 characters or more)</span></span>
              <SecretInput value={f.new} onChange={(v) => setF({ ...f, new: v })} autoComplete="new-password" required /></label>
            <FormError>{error}</FormError>
            <div className="row wrap">
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Change password</button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            </div>
          </form>
        ) : null}
        <div className="row wrap">
          {!open ? <button className="btn btn-sm" type="button" onClick={() => setOpen(true)}><Icon name="key" size={16} />Change password</button> : null}
          <button className="btn btn-sm" type="button" onClick={staff.signOut}><Icon name="logout" size={16} />Sign out</button>
        </div>
      </div>
    </Panel>
  );
}

function SampleDataCard({ onDone }) {
  const biz = useBiz();
  const staff = useStaff();
  const done = async () => { await onDone(); staff.refresh(); };
  return (
    <Panel collapsible title="Sample data" id="demo">
      <div className="stack">
        <p className="small ink-2">
          {biz.name} is running on sample {biz.item.many}, sales, proformas and expenses so you can try everything. When you're
          ready to use it for real, clear them. This only affects {biz.name}: the other businesses, staff accounts and the
          settings on this page are kept.
        </p>
        <div className="row wrap">
          <ActionButton post={biz.api("/clear-demo")} confirm={`Yes, delete ${biz.name}'s sample records`} className="btn btn-danger-outline btn-sm"
            success="Sample data cleared. Ready for real records." onDone={done}>
            <Icon name="trash" size={16} />Clear sample data
          </ActionButton>
        </div>
      </div>
    </Panel>
  );
}
