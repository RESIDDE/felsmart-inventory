// The activity log, each business's settings (company details, bank accounts, documents, categories, logo) and the
// archive of issued documents.

import { AppError, Db } from "./db.ts";
import { get, isDict, naira, Now, pyRound, g, ts } from "./util.ts";

// ---------------------------------------------------------------- shared settings

export const PAYMENT_METHODS = ["Bank transfer", "Cash", "POS", "Cheque"];

export const BUSINESSES: Record<string, { name: string; company: string; tagline: string }> = {
  felsmart: { name: "Felsmart", company: "Felsmart New Energy Mobility Ltd.", tagline: "Vehicle dealership" },
  sunny: { name: "Felsunny Technology Ltd", company: "Felsunny Technology Ltd", tagline: "Electronics & appliances" },
  agro: { name: "FEL Agro", company: "FEL Agro", tagline: "Farming & produce" },
  properties: { name: "FEL Properties", company: "FEL Properties", tagline: "Land, houses & rentals" },
};

const DEFAULT_COMPANY: Record<string, string> = { name: "", address: "", phone: "", email: "", website: "", rc_number: "" };
const DEFAULT_BANK: Record<string, string> = { bank_name: "", account_name: "", account_number: "" };
const DEFAULT_DOCUMENTS: Record<string, string> = {
  vat_rate: "7.5",
  proforma_valid_days: "14",
  invoice_terms: "Goods remain the property of the company until payment is made in full.",
  proforma_terms: "Prices are subject to availability and may change after the validity date.",
  receipt_note: "Thank you for your business.",
  receipt_download: "1",   // customers may download a receipt from its signing link (each receipt can change it)
};

// ---------------------------------------------------------------- activity log

export async function log(con: Db, at: Now, action: string, summary: string, refType: string | null = null,
  refId: number | null = null, actor: string | null = null) {
  await con.run("INSERT INTO activity (at, actor, action, summary, ref_type, ref_id) VALUES (?,?,?,?,?,?)",
    ts(at), actor || con.actor, action, summary, refType, refId);
  con.shared.events.push({ schema: con.schema, actor: actor || con.actor, action, summary, refType, refId });
}

export { naira };

// ---------------------------------------------------------------- settings

async function settingsOf(con: Db) {
  if (!con.settingsCache) {
    con.settingsCache = {};
    for (const r of await con.rows("SELECT key, value FROM app_settings")) con.settingsCache[r.key] = r.value;
  }
  return con.settingsCache;
}

export async function getSetting(con: Db, key: string): Promise<string | null> {
  const s = await settingsOf(con);
  return key in s ? s[key] : null;
}

export async function putSetting(con: Db, key: string, value: string) {
  await con.run("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    key, value);
  if (con.settingsCache) con.settingsCache[key] = value;
}

async function group(con: Db, prefix: string, defaults: Record<string, string>) {
  const out: Record<string, any> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const value = await getSetting(con, prefix + key);
    if (value !== null) out[key] = value;
  }
  return out;
}

export const company = (con: Db) => group(con, "company_", DEFAULT_COMPANY);
const bank = (con: Db) => group(con, "bank_", DEFAULT_BANK);

export const DOC_KINDS: Record<string, string> = { proforma: "Proformas", invoice: "Invoices" };
const MAX_ACCOUNTS = 10;

export async function bankAccounts(con: Db): Promise<any[]> {
  const raw = await getSetting(con, "bank_accounts");
  if (raw !== null) {
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }
  const old = await bank(con);
  return old.account_number ? [{ id: "main", ...old, use: Object.keys(DOC_KINDS) }] : [];
}

/** The accounts to print on a new document: those picked on the form, or those marked for this kind in Settings. */
export async function banksFor(con: Db, kind: string, chosen: any = null) {
  const accounts = await bankAccounts(con);
  let picked: any[];
  if (chosen === null || chosen === undefined) {
    picked = accounts.filter((a) => (a.use || []).includes(kind));
  } else if (Array.isArray(chosen)) {
    const wanted = chosen.map((x) => String(x));
    picked = accounts.filter((a) => wanted.includes(a.id));
    if (picked.length !== new Set(wanted).size) {
      throw new AppError("A bank account chosen for this document is no longer in Settings. Choose again.");
    }
  } else {
    throw new AppError("Choose the bank accounts to print.");
  }
  return picked.map((a) => ({ bank_name: a.bank_name, account_name: a.account_name, account_number: a.account_number }));
}

function clean(body: any, defaults: Record<string, string>, limits: Record<string, number>) {
  const out: Record<string, string> = {};
  for (const key of Object.keys(defaults)) {
    if (isDict(body) && key in body) {
      const v = body[key];
      out[key] = String(v === null || v === undefined || v === false || v === 0 || v === "" ? "" : v)
        .replace(/[ \t]+/g, " ").trim().slice(0, limits[key] ?? 120);
    }
  }
  return out;
}

function randomHex(bytes: number) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function updateBankAccounts(con: Db, now: Now, body: any) {
  const items = get(body, "accounts");
  if (!Array.isArray(items)) throw new AppError("Send the list of bank accounts.");
  if (items.length > MAX_ACCOUNTS) throw new AppError(`Use ${MAX_ACCOUNTS} bank accounts or fewer.`);
  const known = new Set((await bankAccounts(con)).map((a) => a.id));
  const out: any[] = [];
  const numbers = new Set<string>();
  for (const [i, item] of items.entries()) {
    const n = i + 1;
    if (!isDict(item)) throw new AppError("Bad bank account.");
    const f: Record<string, any> = clean(item, DEFAULT_BANK, {});
    f.account_number = String(f.account_number ?? "").replace(/\s/g, "");
    const which = items.length > 1 ? `Account ${n}` : "The account";
    if (!f.bank_name) throw new AppError(`${which}: enter the bank's name.`);
    if (!/^\d{6,20}$/.test(f.account_number)) {
      throw new AppError(`${which}: the account number is digits only (10 for a Nigerian account).`);
    }
    if (!f.account_name) throw new AppError(`${which}: enter the account name.`);
    if (numbers.has(f.account_number)) throw new AppError(`Account number ${f.account_number} is in the list twice.`);
    numbers.add(f.account_number);
    const use = Object.keys(DOC_KINDS).filter((k) => (item.use || []).includes(k));
    const accountId = String(item.id || "");
    out.push({ id: known.has(accountId) ? accountId : randomHex(4), ...f, use });
  }
  await putSetting(con, "bank_accounts", JSON.stringify(out));
  await log(con, now, "settings.bank", `Updated the bank accounts printed on documents (${out.length})`);
  return { ok: true, bank_accounts: out };
}

export async function documentSettings(con: Db) {
  const d = await group(con, "doc_", DEFAULT_DOCUMENTS);
  d.vat_rate = parseFloat(d.vat_rate);
  d.proforma_valid_days = parseInt(d.proforma_valid_days, 10);
  d.receipt_download = d.receipt_download !== "0";
  return d;
}

export async function categories(con: Db): Promise<string[]> {
  const raw = await getSetting(con, "expense_categories");
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch { /* fall through */ }
  }
  return ["Other"];
}

/** The company signature printed under the stamp (a transparent PNG/WebP data: URL), kept in the database rather than
 *  with the code, so it's only ever sent inside a document to someone allowed to see it. */
export async function companySignature(con: Db) {
  return (await getSetting(con, "company_signature")) || null;
}

export async function logo(con: Db) {
  return (await getSetting(con, "company_logo")) || null;
}

export async function letterhead(con: Db) {
  return { company: await company(con) };
}

export async function updateCompany(con: Db, now: Now, body: any) {
  const values = clean(body, DEFAULT_COMPANY, { address: 240 });
  if ("name" in values && !values.name) throw new AppError("Company name is required.");
  for (const [key, value] of Object.entries(values)) await putSetting(con, "company_" + key, value);
  await log(con, now, "settings.company", "Updated the company details printed on documents");
  return { ok: true, company: await company(con) };
}

export async function updateDocuments(con: Db, now: Now, body: any) {
  const current = await documentSettings(con);
  if (isDict(body) && "vat_rate" in body) {
    const raw = String(body.vat_rate).trim().replace(/%+$/, "");
    const parsed = Number(raw);
    if (raw === "" || !isFinite(parsed)) throw new AppError("VAT rate: enter a number, e.g. 7.5.");
    const rate = pyRound(parsed, 2);
    if (!(rate >= 0 && rate <= 50)) throw new AppError("VAT rate must be between 0 and 50%.");
    await putSetting(con, "doc_vat_rate", g(rate));
  }
  if (isDict(body) && "proforma_valid_days" in body) {
    const raw = String(body.proforma_valid_days).trim();
    if (!/^[+-]?\d+$/.test(raw)) throw new AppError("Proforma validity: enter a whole number of days.");
    const days = parseInt(raw, 10);
    if (!(days >= 1 && days <= 365)) throw new AppError("Proforma validity must be between 1 and 365 days.");
    await putSetting(con, "doc_proforma_valid_days", String(days));
  }
  if (isDict(body) && "receipt_download" in body) await putSetting(con, "doc_receipt_download", body.receipt_download === true ? "1" : "0");
  for (const key of ["invoice_terms", "proforma_terms", "receipt_note"]) {
    if (isDict(body) && key in body) {
      const v = body[key];
      await putSetting(con, "doc_" + key, String(v === null || v === undefined || v === false || v === 0 ? "" : v).trim().slice(0, 600));
    }
  }
  const updated = await documentSettings(con);
  if (updated.vat_rate !== current.vat_rate) {
    await log(con, now, "settings.vat", `VAT rate: ${g(current.vat_rate)}% → ${g(updated.vat_rate)}%`);
  }
  await log(con, now, "settings.documents", "Updated the document settings");
  return { ok: true, documents: updated };
}

export async function updateCategories(con: Db, now: Now, body: any) {
  const items = get(body, "categories");
  if (!Array.isArray(items)) throw new AppError("Send a list of categories.");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const name = String(item === null || item === undefined || item === false || item === 0 ? "" : item)
      .replace(/\s+/g, " ").trim().slice(0, 40);
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      out.push(name);
    }
  }
  if (!out.length) throw new AppError("Keep at least one expense category.");
  if (out.length > 40) throw new AppError("Use 40 categories or fewer.");
  await putSetting(con, "expense_categories", JSON.stringify(out));
  await log(con, now, "settings.categories", `Updated the expense categories (${out.length})`);
  return { ok: true, categories: out };
}

const MAX_LOGO_CHARS = 400_000;

export async function updateLogo(con: Db, now: Now, body: any) {
  const value = get(body, "logo");
  if (!value) {
    await con.run("DELETE FROM app_settings WHERE key = 'company_logo'");
    if (con.settingsCache) delete con.settingsCache["company_logo"];
    await log(con, now, "settings.logo", "Went back to the built-in logo");
    return { ok: true, logo: null };
  }
  if (typeof value !== "string" || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    throw new AppError("Upload a PNG, JPG or WebP image.");
  }
  if (value.length > MAX_LOGO_CHARS) throw new AppError("That logo is too large. Use an image under 300 KB.");
  await putSetting(con, "company_logo", value);
  await log(con, now, "settings.logo", "Uploaded a new company logo");
  return { ok: true, logo: value };
}

export async function updateSignature(con: Db, now: Now, body: any) {
  const value = get(body, "signature");
  if (!value) {
    await con.run("DELETE FROM app_settings WHERE key = 'company_signature'");
    if (con.settingsCache) delete con.settingsCache["company_signature"];
    await log(con, now, "settings.signature", "Removed the company signature");
    return { ok: true, signature: null };
  }
  // PNG or WebP only: they keep the see-through background, so the signature sits on the line like ink
  if (typeof value !== "string" || !/^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    throw new AppError("Upload the signature as a PNG or WebP with a see-through background.");
  }
  if (value.length > MAX_LOGO_CHARS) throw new AppError("That signature image is too large. Use one under 300 KB.");
  await putSetting(con, "company_signature", value);
  await log(con, now, "settings.signature", "Uploaded the company signature");
  return { ok: true, signature: value };
}

// ---------------------------------------------------------------- the archive of issued documents

const KIND_LABEL: Record<string, string> = { invoice: "Invoice", receipt: "Receipt", proforma: "Proforma invoice" };

export async function issueDocument(con: Db, now: Now, kind: string, number: string, issuedOn: string, party: string,
  summary: string, amount: number, refType: string, refId: number, data: Record<string, any>) {
  const out: Record<string, any> = { ...data, ...(await letterhead(con)) };
  out.terms = await documentSettings(con);
  out.kind = kind;
  out.number = number;
  out.issued_on = issuedOn;
  out.issued_by = con.actor;
  const docId = await con.insert(
    "INSERT INTO documents (kind, number, issued_on, party, summary, amount, ref_type, ref_id, data, created_by, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    kind, number, issuedOn, party, summary, amount, refType, refId, JSON.stringify(out), con.actor, ts(now),
  );
  await log(con, now, `${kind}.issued`, `Issued ${KIND_LABEL[kind].toLowerCase()} ${number} to ${party} for ${naira(amount)}`,
    "document", docId);
  return docId;
}

/**
 * An edited sale or proforma: its document keeps its number and the letterhead it was issued with, and shows the
 * changed lines, totals and dates. `data` replaces the parts it names.
 */
export async function updateDocument(con: Db, now: Now, kind: string, refType: string, refId: number, issuedOn: string,
  party: string, summary: string, amount: number, data: Record<string, any>) {
  const row = await con.one("SELECT id, data FROM documents WHERE kind = ? AND ref_type = ? AND ref_id = ? ORDER BY id DESC LIMIT 1",
    kind, refType, refId);
  if (!row) return null;
  const out = { ...JSON.parse(row.data), ...data, issued_on: issuedOn, edited_by: con.actor, edited_at: ts(now) };
  await con.run("UPDATE documents SET issued_on = ?, party = ?, summary = ?, amount = ?, data = ? WHERE id = ?",
    issuedOn, party, summary, amount, JSON.stringify(out), row.id);
  return row.id as number;
}

export async function voidDocument(con: Db, kind: string, refType: string, refId: number, reason: string) {
  await con.run("UPDATE documents SET status = 'void', void_reason = ? WHERE kind = ? AND ref_type = ? AND ref_id = ?",
    reason, kind, refType, refId);
}

export async function docIdFor(con: Db, kind: string, refType: string, refId: number): Promise<number | null> {
  const r = await con.one("SELECT id FROM documents WHERE kind = ? AND ref_type = ? AND ref_id = ? ORDER BY id DESC LIMIT 1",
    kind, refType, refId);
  return r ? r.id : null;
}

export async function archiveList(con: Db) {
  return {
    // line: which kind of sale it belongs to (a vehicle or other stock sale, an EV charger sale, a rent bill), so the
    // archive can be split the same way as the Sales page. Proformas quote the business's own stock.
    documents: await con.rows(
      "SELECT d.id, d.kind, d.number, d.issued_on, d.party, d.summary, d.amount, d.status, d.void_reason, d.created_by, d.created_at, " +
        "COALESCE(s1.kind, s2.kind, 'sale') AS line FROM documents d " +
        "LEFT JOIN sales s1 ON d.ref_type = 'sale' AND s1.id = d.ref_id " +
        "LEFT JOIN payments p ON d.ref_type = 'payment' AND p.id = d.ref_id " +
        "LEFT JOIN sales s2 ON s2.id = p.sale_id " +
        "ORDER BY d.issued_on DESC, d.id DESC",
    ),
  };
}

/** What prints on a document besides what was issued: the company stamp, the company signature, and which bank
 *  accounts. Stamp and signature are on unless switched off. The accounts start as issued (none on receipts, which
 *  never printed them); any account in Settings can then be ticked on or off for that one document. */
const SHOW_WORD: Record<string, string> = { stamp: "stamp", signature: "company signature" };

type Account = { bank_name: string; account_name: string; account_number: string };
const plain = (a: any): Account => ({ bank_name: a.bank_name, account_name: a.account_name, account_number: String(a.account_number) });

/** The accounts frozen into a document when it was issued (older ones kept one, as data.bank). */
const frozenBanks = (data: any): Account[] =>
  (Array.isArray(data?.banks) ? data.banks : data?.bank?.account_number ? [data.bank] : []).map(plain);

/** Every account that could go on this document: the ones it was issued with, then the others in Settings now. */
async function accountsFor(con: Db, data: any) {
  const frozen = frozenBanks(data);
  const out = [...frozen];
  for (const a of await bankAccounts(con)) {
    if (a.account_number && !out.some((x) => x.account_number === String(a.account_number))) out.push(plain(a));
  }
  return { frozen, all: out };
}

/** The saved choices, filled in with the defaults. `banks`: the account numbers to print, in the order listed. */
function showOf(raw: string | null, frozen: Account[], all: Account[]) {
  let saved: Record<string, any> = {};
  try { saved = raw ? JSON.parse(raw) : {}; } catch { saved = {}; }
  const known = new Set(all.map((a) => a.account_number));
  let banks: string[];
  if (Array.isArray(saved.banks)) banks = saved.banks.map(String).filter((n: string) => known.has(n));
  else if (saved.bank === false) banks = [];                       // switched off before accounts could be picked
  else if (saved.bank === true && !frozen.length) banks = all.map((a) => a.account_number);
  else banks = frozen.map((a) => a.account_number);
  return {
    stamp: typeof saved.stamp === "boolean" ? saved.stamp : true,
    signature: typeof saved.signature === "boolean" ? saved.signature : true,
    bank: banks.length > 0,
    banks,
  };
}

export async function getDocument(con: Db, docId: number) {
  const row = await con.one("SELECT * FROM documents WHERE id = ?", docId);
  if (!row) throw new AppError("That document isn't in the archive.", 404);
  const { show_opts, ...rest } = row;
  const data = JSON.parse(row.data);
  const { frozen, all } = await accountsFor(con, data);
  const show = showOf(show_opts, frozen, all);
  const sig = await companySignature(con);
  return { ...rest, data, logo: await logo(con), show, banks_all: all,
    // the signature itself only when it's switched on and the document isn't void; otherwise just whether there is one
    has_signature: !!sig, signature: sig && show.signature && row.status !== "void" ? sig : null,
    // what prints, in the order they're listed
    banks_shown: all.filter((a) => show.banks.includes(a.account_number)) };
}

/** On one document: switch the stamp or the company signature on or off, or choose which bank accounts print
 *  (`banks`: account numbers; `bank`: false for none, true for the ones it was issued with, else all of them). */
export async function setShow(con: Db, now: Now, docId: number, body: any) {
  const row = await con.one("SELECT number, data, show_opts FROM documents WHERE id = ?", docId);
  if (!row) throw new AppError("That document isn't in the archive.", 404);
  const { frozen, all } = await accountsFor(con, JSON.parse(row.data));
  const show = showOf(row.show_opts, frozen, all);
  const changed: string[] = [];
  for (const k of ["stamp", "signature"] as const) {
    const v = get(body, k);
    if (v === null) continue;   // not sent: leave it as it is
    if (typeof v !== "boolean") throw new AppError(`Say on or off for the ${SHOW_WORD[k]}.`);
    if (show[k] !== v) { show[k] = v; changed.push(`${SHOW_WORD[k]} ${v ? "on" : "off"}`); }
  }
  let banks: string[] | null = null;
  const picked = get(body, "banks");
  const onOff = get(body, "bank");
  if (picked !== null) {
    if (!Array.isArray(picked)) throw new AppError("Choose the bank accounts to print.");
    const wanted = picked.map(String);
    if (wanted.some((n) => !all.some((a) => a.account_number === n))) {
      throw new AppError("That bank account isn't in Settings any more. Reload the page and choose again.");
    }
    banks = all.map((a) => a.account_number).filter((n) => wanted.includes(n));
  } else if (onOff !== null) {
    if (typeof onOff !== "boolean") throw new AppError("Say on or off for the bank account details.");
    banks = !onOff ? [] : (frozen.length ? frozen : all).map((a) => a.account_number);
  }
  if (banks && banks.join() !== show.banks.join()) {
    show.banks = banks;
    show.bank = banks.length > 0;
    changed.push(banks.length ? `bank accounts: ${all.filter((a) => banks!.includes(a.account_number))
      .map((a) => `${a.bank_name} ${a.account_number.slice(-4)}`).join(", ")}` : "no bank accounts");
  }
  if (changed.length) {
    await con.run("UPDATE documents SET show_opts = ? WHERE id = ?",
      JSON.stringify({ stamp: show.stamp, signature: show.signature, banks: show.banks }), docId);
    await log(con, now, "document.show", `${row.number}: ${changed.join(", ")}`, "document", docId);
  }
  return { ok: true, show };
}
