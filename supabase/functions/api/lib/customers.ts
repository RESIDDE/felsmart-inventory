// Customers: the people and companies a business sells to or quotes, with what they've bought and what they owe.

import { AppError, Db, nextNumber } from "./db.ts";
import { BUSINESSES, log } from "./core.ts";
import { saleList } from "./sales.ts";
import { addDays, day, EMAIL_RE, get, isDict, Now, PHONE_RE, sum, text, ts, typedCustomer } from "./util.ts";

export const KINDS: Record<string, string> = { individual: "Individual", company: "Company" };
export const ID_TYPES = ["NIN", "Driver's licence", "International passport", "Voter's card", "Other"];
const FIELDS = ["kind", "name", "phone", "alt_phone", "email", "address", "city", "id_type", "id_number", "rc_number",
  "contact_person", "notes"];

const COMPANY_WORDS = new RegExp(
  "\\b(ltd|limited|plc|inc|llc|company|co|enterprises?|ventures|group|hotels?|schools?|church|ministry|agency|services|" +
    "fze|bvba|gmbh|corp|corporation|associates|international|industries|foods|energy|logistics|estates?|hospitality|" +
    "bank|supermarket|restaurant|processors|feeds|grains|consulting|travels|pharmacy|phones|apartments|kitchen)\\b", "i");

export const guessKind = (name: string) => (COMPANY_WORDS.test(name || "") ? "company" : "individual");

function read(body: any) {
  const kind = get(body, "kind") || "individual";
  if (!(kind in KINDS)) throw new AppError("Choose individual or company.");
  const email = text(body, "email", 120);
  if (email && !EMAIL_RE.test(email)) throw new AppError("Enter a valid email, or leave it blank.");
  for (const [key, label] of [["phone", "phone number"], ["alt_phone", "second phone number"]]) {
    const value = text(body, key, 40);
    if (value && !PHONE_RE.test(value)) throw new AppError(`Enter a valid ${label}, or leave it blank.`);
  }
  const idType = text(body, "id_type", 40);
  if (idType && !ID_TYPES.includes(idType)) throw new AppError("Choose the type of ID.");
  return {
    kind,
    name: text(body, "name", 120, "Enter the customer's name.")!,
    phone: text(body, "phone", 40),
    alt_phone: text(body, "alt_phone", 40),
    email: email ? email.toLowerCase() : null,
    address: text(body, "address", 240),
    city: text(body, "city", 80),
    id_type: kind === "individual" ? idType : null,
    id_number: kind === "individual" ? text(body, "id_number", 40) : null,
    rc_number: kind === "company" ? text(body, "rc_number", 40) : null,
    contact_person: kind === "company" ? text(body, "contact_person", 120) : null,
    notes: text(body, "notes", 600),
  } as Record<string, any>;
}

async function customer(con: Db, id: number) {
  const c = await con.one("SELECT * FROM customers WHERE id = ?", id);
  if (!c) throw new AppError("That customer isn't on record.", 404);
  return c;
}

async function insert(con: Db, now: Now, f: Record<string, any>) {
  const number = await nextNumber(con, "customer", "CUS");
  const cols = ["customer_no", ...FIELDS, "created_by", "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO customers (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    number, ...FIELDS.map((k) => f[k] ?? null), con.actor, ts(now), ts(now));
  await log(con, now, "customer.added", `Added customer ${f.name} (${number})`, "customer", id);
  return id;
}

export async function create(con: Db, now: Now, body: any) {
  const f = read(body);
  const same = await con.one("SELECT customer_no FROM customers WHERE lower(name) = lower(?)", f.name);
  if (same && !get(body, "allow_same_name")) throw new AppError(`${f.name} is already a customer (${same.customer_no}).`);
  const id = await insert(con, now, f);
  return { ok: true, customer: await customer(con, id) };
}

async function apply(con: Db, now: Now, old: Record<string, any>, f: Record<string, any>) {
  if (FIELDS.every((k) => (old[k] || null) === (f[k] || null))) return;
  await con.run(`UPDATE customers SET ${FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    ...FIELDS.map((k) => f[k]), ts(now), old.id);
  const note = old.name !== f.name ? ` (was ${old.name})` : "";
  await log(con, now, "customer.edited", `Edited customer ${f.name}${note}`, "customer", old.id);
}

export async function update(con: Db, now: Now, id: number, body: any) {
  await apply(con, now, await customer(con, id), read(body));
  return { ok: true, customer: await customer(con, id) };
}

export async function remove(con: Db, now: Now, id: number) {
  const c = await customer(con, id);
  if (await con.one("SELECT 1 FROM sales WHERE customer_id = ?", id) || await con.one("SELECT 1 FROM proformas WHERE customer_id = ?", id)) {
    throw new AppError("This customer has sales or proformas on record, so they stay.");
  }
  await con.run("DELETE FROM customers WHERE id = ?", id);
  await log(con, now, "customer.removed", `Removed customer ${c.name} (${c.customer_no})`, "customer", id);
  return { ok: true };
}

export function printed(row: Record<string, any>) {
  return {
    name: row.name, phone: row.phone, email: row.email,
    address: [row.address, row.city].filter((x) => x).join(", ") || null,
  };
}

const asInt = (v: any): number | null => {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  if (v === true) return 1;
  return null;
};

async function onRecord(con: Db, id: any) {
  const n = asInt(id);
  const row = n === null ? null : await con.one("SELECT * FROM customers WHERE id = ?", n);
  if (!row) throw new AppError("That customer isn't on record any more. Search for them again or add them as a new customer.");
  return row;
}

/** Who a sale or proforma is for: [the details printed on it, the customer's id]. See the Python original's notes. */
export async function forDocument(con: Db, now: Now, body: any): Promise<[Record<string, any>, number]> {
  const raw = get(body, "customer");
  if (isDict(raw) && isDict(raw.record)) {
    const f = read(raw.record);
    let id: number;
    if (raw.id) {
      const old = await onRecord(con, raw.id);
      await apply(con, now, old, f);
      id = old.id;
    } else {
      id = await insert(con, now, f);
    }
    return [printed(await customer(con, id)), id];
  }
  if (isDict(raw) && raw.id && !raw.name) {
    const row = await onRecord(con, raw.id);
    return [printed(row), row.id];
  }
  const c = typedCustomer(body);
  return [c, await resolve(con, now, c, isDict(raw) ? raw.id : null)];
}

/** The customer a sale or proforma belongs to: the one chosen, one with the same name, or a new one. */
export async function resolve(con: Db, now: Now, details: Record<string, any>, customerId: any = null): Promise<number> {
  let row: Record<string, any> | null = null;
  if (customerId) {
    const n = asInt(customerId);
    row = n === null ? null : await con.one("SELECT * FROM customers WHERE id = ?", n);
  }
  if (!row) row = await con.one("SELECT * FROM customers WHERE lower(name) = lower(?) ORDER BY id LIMIT 1", details.name);
  if (!row) {
    return insert(con, now, { kind: guessKind(details.name), name: details.name, phone: details.phone ?? null,
      email: details.email ?? null, address: details.address ?? null });
  }
  const blanks = ["phone", "email", "address"].filter((k) => details[k] && !row![k]);
  if (blanks.length) {
    await con.run(`UPDATE customers SET ${blanks.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
      ...blanks.map((k) => details[k]), ts(now), row.id);
  }
  return row.id;
}

// ---------------------------------------------------------------- the Customers page

async function salesByCustomer(con: Db, now: Now) {
  const out = new Map<number, any[]>();
  for (const s of (await saleList(con, now)).sales) {
    if (s.customer_id) {
      if (!out.has(s.customer_id)) out.set(s.customer_id, []);
      out.get(s.customer_id)!.push(s);
    }
  }
  return out;
}

function figures(mine: any[]) {
  const active = mine.filter((s) => s.status === "active");
  const days = active.map((s) => s.sold_on as string);
  return {
    invoices: active.length,
    items: sum(active.map((s) => s.items.filter((x: any) => x.item_id).length)),
    spent: sum(active.map((s) => s.total)),
    paid: sum(active.map((s) => s.paid)),
    owing: sum(active.map((s) => s.balance)),
    overdue: sum(active.map((s) => s.arrears)),
    last: days.length ? days.reduce((a, b) => (b > a ? b : a)) : null,
  };
}

export async function customerList(con: Db, now: Now) {
  const byCustomer = await salesByCustomer(con, now);
  const quotes = new Map<number, number>();
  for (const r of await con.rows(
    "SELECT customer_id, COUNT(*) AS n FROM proformas WHERE status = 'open' AND customer_id IS NOT NULL GROUP BY customer_id",
  )) quotes.set(r.customer_id, r.n);
  const customers: any[] = [];
  for (const c of await con.rows("SELECT * FROM customers ORDER BY lower(name)")) {
    Object.assign(c, figures(byCustomer.get(c.id) || []));
    c.open_proformas = quotes.get(c.id) || 0;
    customers.push(c);
  }
  const yearAgo = addDays(day(now), -365);
  return {
    customers,
    kinds: KINDS, id_types: ID_TYPES,
    summary: {
      count: customers.length,
      companies: customers.filter((c) => c.kind === "company").length,
      bought_year: customers.filter((c) => c.last && c.last >= yearAgo).length,
      owing_count: customers.filter((c) => c.owing).length,
      owing: sum(customers.map((c) => c.owing)),
      overdue: sum(customers.map((c) => c.overdue)),
    },
  };
}

export async function customerDetail(con: Db, now: Now, id: number) {
  const c: Record<string, any> = { ...(await customer(con, id)) };
  const mine = (await salesByCustomer(con, now)).get(id) || [];
  Object.assign(c, figures(mine));
  c.sales = mine.map((s) => {
    const o: Record<string, any> = {};
    for (const k of ["id", "invoice_no", "kind", "sold_on", "summary", "total", "paid", "balance", "state", "arrears", "document_id"]) o[k] = s[k];
    return o;
  });
  c.proformas = await con.rows("SELECT id, proforma_no, issued_on, valid_until, total, status FROM proformas " +
    "WHERE customer_id = ? ORDER BY issued_on DESC, id DESC", id);
  for (const p of c.proformas) p.state = p.status === "open" && p.valid_until < day(now) ? "expired" : p.status;
  c.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'customer' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 15", id);
  c.kind_label = KINDS[c.kind] ?? c.kind;
  c.shared = await sharing(con, c);
  return c;
}

// ---------------------------------------------------------------- sharing a customer with another business

/** Last ten digits of a phone number, so 0803…, +234 803… and 234803… match. */
const phoneKey = (p: any) => String(p || "").replace(/\D/g, "").slice(-10);

/** The same person or company already on another business's list: shared before, or the same phone or email. */
async function sameIn(target: Db, link: string, c: Record<string, any>) {
  const linked = await target.one("SELECT id, customer_no, shared_from FROM customers WHERE shared_from = ?", link);
  if (linked) return linked;
  const phones = [c.phone, c.alt_phone].map(phoneKey).filter((p) => p.length >= 7);
  const email = (c.email || "").toLowerCase();
  if (!phones.length && !email) return null;
  for (const r of await target.rows("SELECT id, customer_no, shared_from, phone, alt_phone, email FROM customers")) {
    if (email && (r.email || "").toLowerCase() === email) return r;
    if ([r.phone, r.alt_phone].map(phoneKey).some((p) => p.length >= 7 && phones.includes(p))) return r;
  }
  return null;
}

/**
 * Share a customer with other businesses in the group: each gets its own copy on its customer list (with its own CUS
 * number there), so it can sell to them and put them on its invoices and receipts. Someone already on that list (shared
 * before, or the same phone or email) isn't added twice. `canAdd`: whether this staff member may add customers there.
 */
export async function share(con: Db, now: Now, id: number, body: any, canAdd: (biz: string) => boolean) {
  const c = await customer(con, id);
  const raw = get(body, "to");
  const to = [...new Set((Array.isArray(raw) ? raw : [raw]).map((x) => String(x || "")))].filter(Boolean);
  if (!to.length) throw new AppError("Choose the business to share this customer with.");
  for (const key of to) {
    if (!(key in BUSINESSES) || key === con.schema) throw new AppError("Choose another business in the group.");
    if (!canAdd(key)) throw new AppError(`You can't add customers in ${BUSINESSES[key].name}. Ask your admin.`, 403);
  }
  const from = BUSINESSES[con.schema]?.name || con.schema;
  const link = `${con.schema}:${c.id}`;
  const results: any[] = [];
  for (const key of to) {
    const target = new Db(con.shared, key);
    target.actor = con.actor;
    // one change at a time in that business too (the request already holds this one's lock)
    await con.shared.tx.unsafe("SELECT pg_advisory_xact_lock(hashtext($1))", ["erp:" + key]);
    const there = await sameIn(target, link, c);
    if (there) {
      if (!there.shared_from) await target.run("UPDATE customers SET shared_from = ? WHERE id = ?", link, there.id);
      results.push({ business: key, name: BUSINESSES[key].name, customer_no: there.customer_no, already: true });
      continue;
    }
    const number = await nextNumber(target, "customer", "CUS");
    const cols = ["customer_no", ...FIELDS, "shared_from", "created_by", "created_at", "updated_at"];
    const newId = await target.insert(`INSERT INTO customers (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      number, ...FIELDS.map((k) => c[k] ?? null), link, con.actor, ts(now), ts(now));
    await log(target, now, "customer.added", `Added customer ${c.name} (${number}), shared from ${from} (${c.customer_no})`, "customer", newId);
    results.push({ business: key, name: BUSINESSES[key].name, customer_no: number, already: false });
  }
  const added = results.filter((r) => !r.already);
  if (added.length) {
    await log(con, now, "customer.shared", `Shared customer ${c.name} (${c.customer_no}) with ` +
      added.map((r) => `${r.name} (${r.customer_no})`).join(", "), "customer", c.id);
  }
  return { ok: true, results };
}

/** Where this customer is shared: the business it came from, and the ones it was shared with. */
async function sharing(con: Db, c: Record<string, any>) {
  const out: any[] = [];
  if (c.shared_from) {
    const [key, srcId] = String(c.shared_from).split(":");
    if (key in BUSINESSES) {
      const src = await new Db(con.shared, key).one("SELECT customer_no FROM customers WHERE id = ?", Number(srcId));
      out.push({ business: key, name: BUSINESSES[key].name, customer_no: src?.customer_no || null, from: true });
    }
  }
  const link = `${con.schema}:${c.id}`;
  for (const key of Object.keys(BUSINESSES)) {
    if (key === con.schema || out.some((o) => o.business === key)) continue;
    const r = await new Db(con.shared, key).one("SELECT customer_no FROM customers WHERE shared_from = ?", link);
    if (r) out.push({ business: key, name: BUSINESSES[key].name, customer_no: r.customer_no, from: false });
  }
  await con.use();
  return out;
}

export async function forForms(con: Db) {
  return con.rows(`SELECT id, customer_no, ${FIELDS.join(", ")} FROM customers ORDER BY updated_at DESC, id DESC LIMIT 2000`);
}
