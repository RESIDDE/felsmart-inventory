import { useEffect, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { date, initials } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, useCan } from "../business.jsx";
import { StaffCard } from "./StaffAccess.jsx";
import { ActionButton, Loaded, PageHeader, Panel, Toggle, useSave } from "../components/common.jsx";
import Wordmark from "../components/Wordmark.jsx";
import { useStaff } from "../session.jsx";

export default function Settings() {
  const biz = useBiz();
  const staff = useStaff();
  const can = useCan();
  usePageTitle(`Settings · ${biz.name}`);
  // without access to this business's settings they still get their own account (password, sign out)
  if (!can("settings")) {
    return (
      <>
        <PageHeader title="Settings" />
        <div className="settings-grid"><div className="stack" style={{ gap: 20 }}><AccountCard /></div></div>
      </>
    );
  }
  return <BusinessSettings admin={staff.is_admin} />;
}

function BusinessSettings({ admin }) {
  const biz = useBiz();
  const state = usePolling(biz.api("/settings"), 60000);
  return (
    <>
      <PageHeader title="Settings" />
      <Loaded state={state} blocks={[480]}>
        {(data) => (
          <div className="settings-grid">
            <div className="stack" style={{ gap: 20 }}>
              <p className="page-intro">Settings for <b>{biz.name}</b>: its letterhead, bank accounts, documents and expense categories. Each business in the group has its own.{admin ? " Staff logins are shared by all of them." : ""}</p>
              <CompanyCard company={data.company} logo={data.logo} signature={data.signature} onDone={state.reload} />
              <BankAccountsCard accounts={data.bank_accounts} kinds={data.doc_kinds} onDone={state.reload} />
              <DocumentsCard documents={data.documents} onDone={state.reload} />
            </div>
            <div className="stack" style={{ gap: 20 }}>
              {admin ? <StaffCard /> : null}
              <CategoriesCard categories={data.categories} onDone={state.reload} />
              <AccountCard />
              {data.demo && admin ? <SampleDataCard onDone={state.reload} /> : null}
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

function CompanyCard({ company, logo, signature, onDone }) {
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
      <SignaturePicker signature={signature} onDone={onDone} />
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

/** The company signature under the stamp on documents. Kept in the database (not with the website's files), and sent
 *  only inside a document. Best as a PNG with a see-through background: a photo's paper is turned see-through here. */
function SignaturePicker({ signature, onDone }) {
  const biz = useBiz();
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  async function send(value, message) {
    setBusy(true);
    try {
      await api.post(biz.api("/settings/signature"), { signature: value });
      toast.success(message);
      await onDone();
    } catch (e) {
      toast.error(e.message || "That image couldn't be used.");
    } finally {
      setBusy(false);
      setSure(false);
      if (input.current) input.current.value = "";
    }
  }

  async function upload(file) {
    if (!file) return;
    try {
      const url = await inkOnly(file);
      await send(url, "Signature saved. Documents show it under the stamp.");
    } catch (e) {
      toast.error(e.message || "That image couldn't be used.");
    }
  }

  return (
    <div className="logo-picker">
      <div className="logo-preview sig-preview">{signature ? <img src={signature} alt="Company signature" /> : <span className="muted xsmall">No signature</span>}</div>
      <div className="stack-sm">
        <span className="small">Company signature</span>
        <span className="muted xsmall">Printed under the stamp on invoices, receipts and job cards; switch it off on any one document.
          A photo of the signature on white paper works: the paper is made see-through.</span>
        <div className="row wrap" style={{ marginTop: 6 }}>
          <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Spinner /> : <Icon name="upload" size={16} />}{signature ? "Replace signature" : "Upload signature"}
          </button>
          {signature ? (
            <button type="button" className={`btn btn-ghost btn-sm${sure ? " btn-confirm" : ""}`} disabled={busy}
              onClick={() => (sure ? send(null, "Signature removed from documents.") : (setSure(true), setTimeout(() => setSure(false), 4000)))}>
              {sure ? "Click again to remove it" : "Remove signature"}
            </button>
          ) : null}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files[0])} />
      </div>
    </div>
  );
}

/** A signature photo or scan as a PNG: light paper made see-through, the ink kept, trimmed to the ink, at most 900 px wide. */
function inkOnly(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1400 / img.width, 1400 / img.height);
      const W = Math.max(1, Math.round(img.width * scale)), H = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(src);
      const im = g.getImageData(0, 0, W, H), p = im.data;
      // how dark each pixel is against the paper (the brightest tenth of the picture)
      const lum = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) lum[i] = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2];
      const sorted = Array.from(lum).sort((a, b) => a - b);
      const paper = sorted[Math.floor(sorted.length * 0.9)], inkL = sorted[Math.floor(sorted.length * 0.01)];
      const already = p.some((_, i) => i % 4 === 3 && p[i] < 250);   // a PNG that's already see-through: keep it
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let i = 0; i < W * H; i++) {
        let a = already ? p[i * 4 + 3] / 255 : Math.min(1, Math.max(0, (paper - 12 - lum[i]) / Math.max(30, (paper - inkL) * 0.6)));
        if (a < 0.08) a = 0;
        p[i * 4 + 3] = Math.round(a * 255);
        if (a > 0.4) { const x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 < 0) return reject(new Error("No signature found in that image. Use a clear photo on plain paper."));
      g.putImageData(im, 0, 0);
      const m = 8; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
      const out = document.createElement("canvas");
      const k = Math.min(1, 900 / (x1 - x0 + 1));
      out.width = Math.round((x1 - x0 + 1) * k); out.height = Math.round((y1 - y0 + 1) * k);
      out.getContext("2d").drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height);
      let url = out.toDataURL("image/png");
      if (url.length > 380000) url = out.toDataURL("image/webp", 0.9);
      if (url.length > 380000) return reject(new Error("That signature image is too large. Try a smaller photo."));
      return resolve(url);
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("That file isn't an image the browser can read.")); };
    img.src = src;
  });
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
            <span className="muted small">{[staff.username, staff.email].filter(Boolean).join(" · ")}{staff.is_admin ? " · Admin" : staff.role ? ` · ${staff.role}` : ""}</span>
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
