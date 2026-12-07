// Felsmart: auto repairs. Each car brought into the workshop gets a job card (JOB-0001): the customer, the car, what's
// wrong, the diagnosis and work done, the technician, its status from booked in to collected, and the parts and
// labour. "Create invoice" bills the job as an ordinary Felsmart sale (kind "repair"), so it gets an invoice number,
// receipts and payments, and shows on the Sales page and in the archive. Voiding that sale opens the job again.

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { companySignature, letterhead, log, logo, naira } from "../core.ts";
import * as customers from "../customers.ts";
import { createSale } from "../sales.ts";
import { day, dayField, get, isDict, money, Now, pyRound, T, text, ts, whole } from "../util.ts";

type R = Record<string, any>;

export const STATUSES: Record<string, string> = {
  booked: "Booked in", in_progress: "Being worked on", waiting_parts: "Waiting for parts", ready: "Ready for collection",
  collected: "Collected", cancelled: "Cancelled",
};
export const LINE_KINDS: Record<string, string> = { part: "Part", labour: "Labour", other: "Other" };
const FUEL = ["Empty", "1/4", "1/2", "3/4", "Full"];
const MAKES = ["Toyota", "Lexus", "Honda", "Hyundai", "Kia", "Mercedes-Benz", "BMW", "Audi", "Volkswagen", "Ford", "Nissan",
  "Mitsubishi", "Peugeot", "Land Rover", "Jeep", "Mazda", "Tesla", "BYD", "Geely", "Chery", "GAC", "Changan", "Jetour", "Haval"];
// common jobs, offered while typing a part or labour line
const SUGGESTIONS = ["Engine oil and filter change", "Brake pads (front)", "Brake pads (rear)", "Brake disc skimming", "Wheel alignment",
  "Wheel balancing", "Air filter", "Cabin filter", "Spark plugs", "Battery (12 V)", "AC gas refill", "AC compressor repair",
  "Diagnostic scan", "Suspension repair", "Shock absorbers", "Timing belt", "Gearbox service", "Coolant flush", "Tyre (each)",
  "EV battery health check", "EV software update", "Body work and painting", "General service (labour)"];

function plain(v: any) {
  return v === null || v === undefined ? "" : String(v).trim();
}

/** The car and the job's details from the form. */
function readJob(body: any, now: Now) {
  const vin = plain(get(body, "vin")).replace(/\s/g, "").toUpperCase();
  if (vin && !/^[A-Z0-9-]{6,17}$/.test(vin)) throw new AppError("The chassis/VIN must be 6 to 17 letters and numbers.");
  const fuel = get(body, "fuel_level") || null;
  if (fuel && !FUEL.includes(fuel)) throw new AppError("Choose the fuel or charge level.");
  const priority = get(body, "priority") || "normal";
  if (!["normal", "urgent"].includes(priority)) throw new AppError("Choose normal or urgent.");
  const receivedOn = dayField(body, "received_on", "date received", now)!;
  const promisedOn = dayField(body, "promised_on", "promised date", now, false);
  if (promisedOn && promisedOn < receivedOn) throw new AppError("The promised date is before the car came in.");
  return {
    make: text(body, "make", 40, "Enter the car's make, e.g. Toyota.")!,
    model: text(body, "model", 60, "Enter the car's model, e.g. Camry.")!,
    year: whole(get(body, "year"), "Year", 1950, new Date().getUTCFullYear() + 1),
    color: text(body, "color", 40),
    plate: (text(body, "plate", 20) || "").toUpperCase() || null,
    vin: vin || null,
    mileage: whole(get(body, "mileage"), "Mileage", 0, 3_000_000),
    fuel_level: fuel,
    complaint: text(body, "complaint", 1000, "Say what the customer reports is wrong.")!,
    diagnosis: text(body, "diagnosis", 1500),
    work_done: text(body, "work_done", 1500),
    technician: text(body, "technician", 80),
    priority,
    received_on: receivedOn,
    promised_on: promisedOn,
    notes: text(body, "notes", 600),
  } as R;
}
const JOB_FIELDS = ["make", "model", "year", "color", "plate", "vin", "mileage", "fuel_level", "complaint", "diagnosis", "work_done",
  "technician", "priority", "received_on", "promised_on", "notes"];

/** Parts and labour from the form: [{ kind, description, qty, unit_price }]. */
function readLines(body: any) {
  const raw = get(body, "lines") || [];
  if (!Array.isArray(raw)) throw new AppError("Bad lines.");
  if (raw.length > 60) throw new AppError("Use 60 lines or fewer.");
  const out: R[] = [];
  for (const [idx, l] of raw.entries()) {
    if (!isDict(l)) throw new AppError("Bad line.");
    const i = idx + 1;
    const description = text(l, "description", 160);
    if (!description && !T(l.unit_price)) continue;   // an empty row left on the form
    if (!description) throw new AppError(`Line ${i}: describe the part or the work.`);
    const kind = l.kind || "part";
    if (!LINE_KINDS[kind]) throw new AppError(`Line ${i}: choose part, labour or other.`);
    const qty = Number(String(l.qty ?? 1).replace(/[^\d.]/g, ""));
    if (!(qty > 0 && qty <= 10_000)) throw new AppError(`Line ${i}: enter the quantity (or hours).`);
    const price = money(l.unit_price, `Line ${i}: price`, true, true);
    out.push({ kind, description, qty, unit_price: price, amount: pyRound(qty * price) });
  }
  return out;
}

async function job(con: Db, id: number) {
  const j = await con.one("SELECT * FROM repair_jobs WHERE id = ?", id);
  if (!j) throw new AppError("That job isn't on record.", 404);
  return j;
}

export const carTitle = (j: R) => [j.year, j.make, j.model].filter((x) => x).join(" ");

async function event(con: Db, now: Now, jobId: number, status: string | null, note: string | null) {
  await con.run("INSERT INTO repair_events (job_id, status, note, created_by, created_at) VALUES (?,?,?,?,?)",
    jobId, status, note, con.actor, ts(now));
}

async function putLines(con: Db, jobId: number, lines: R[]) {
  await con.run("DELETE FROM repair_lines WHERE job_id = ?", jobId);
  for (const [n, l] of lines.entries()) {
    await con.run("INSERT INTO repair_lines (job_id, kind, description, qty, unit_price, amount, position) VALUES (?,?,?,?,?,?,?)",
      jobId, l.kind, l.description, l.qty, l.unit_price, l.amount, n + 1);
  }
}

// ---------------------------------------------------------------- the page

export async function list(con: Db, now: Now) {
  const jobs = await con.rows("SELECT * FROM repair_jobs ORDER BY received_on DESC, id DESC");
  const lines = await con.rows("SELECT * FROM repair_lines ORDER BY job_id, position");
  const events = await con.rows("SELECT * FROM repair_events ORDER BY id DESC");
  const sales = new Map<number, R>();
  for (const s of await con.rows("SELECT id, invoice_no, total, status, sold_on FROM sales WHERE kind = 'repair'")) sales.set(s.id, s);
  const paid = new Map<number, number>();
  for (const p of await con.rows("SELECT sale_id, SUM(amount) AS n FROM payments WHERE status = 'active' GROUP BY sale_id")) {
    paid.set(p.sale_id, Number(p.n));
  }
  const docs = new Map<number, number>();
  for (const d of await con.rows("SELECT ref_id, id FROM documents WHERE kind = 'invoice' AND ref_type = 'sale'")) docs.set(d.ref_id, d.id);
  // every invoice a job has had (a voided one stays in its history)
  const billed = new Map<number, R[]>();
  for (const s of await con.rows("SELECT id, invoice_no, total, status, ref_id FROM sales WHERE kind = 'repair' ORDER BY id")) {
    if (!billed.has(s.ref_id)) billed.set(s.ref_id, []);
    billed.get(s.ref_id)!.push({ id: s.id, invoice_no: s.invoice_no, total: s.total, status: s.status });
  }
  const today = day(now);
  const out = jobs.map((j) => {
    const mine = lines.filter((l) => l.job_id === j.id);
    const s = j.sale_id ? sales.get(j.sale_id) : null;
    const p = s ? paid.get(s.id) || 0 : 0;
    return {
      ...j, car: carTitle(j), lines: mine,
      parts: mine.filter((l) => l.kind === "part").reduce((t, l) => t + l.amount, 0),
      labour: mine.filter((l) => l.kind === "labour").reduce((t, l) => t + l.amount, 0),
      estimate: mine.reduce((t, l) => t + l.amount, 0),
      invoice: s ? { id: s.id, invoice_no: s.invoice_no, total: s.total, paid: p, balance: s.total - p, document_id: docs.get(s.id) || null,
        state: p >= s.total ? "paid" : p ? "part_paid" : "unpaid" } : null,
      invoices: billed.get(j.id) || [],
      late: !!j.promised_on && j.promised_on < today && !["ready", "collected", "cancelled"].includes(j.status),
      history: events.filter((e) => e.job_id === j.id).slice(0, 20),
    };
  });
  const open = out.filter((j) => !["collected", "cancelled"].includes(j.status));
  const month = today.slice(0, 7);
  const monthSales = [...sales.values()].filter((s) => s.status === "active" && s.sold_on.startsWith(month));
  const techs = [...new Set(jobs.map((j) => j.technician).filter(Boolean))].sort();
  return {
    jobs: out,
    summary: {
      in_workshop: open.length,
      ready: out.filter((j) => j.status === "ready").length,
      waiting_parts: out.filter((j) => j.status === "waiting_parts").length,
      late: out.filter((j) => j.late).length,
      to_invoice: out.filter((j) => !j.invoice && j.estimate > 0 && ["ready", "collected"].includes(j.status)).length,
      month_count: monthSales.length,
      month_total: monthSales.reduce((t, s) => t + s.total, 0),
      owed: out.reduce((t, j) => t + (j.invoice ? Math.max(j.invoice.balance, 0) : 0), 0),
    },
    options: { statuses: STATUSES, line_kinds: LINE_KINDS, fuel: FUEL, makes: MAKES, suggestions: SUGGESTIONS, technicians: techs },
  };
}

/** One job with the company letterhead, for printing its job card. */
export async function card(con: Db, now: Now, id: number) {
  const all = await list(con, now);
  const j = all.jobs.find((x) => x.id === id);
  if (!j) throw new AppError("That job isn't on record.", 404);
  return { job: j, statuses: STATUSES, ...(await letterhead(con)), logo: await logo(con), signature: await companySignature(con) };
}

export async function create(con: Db, now: Now, body: any) {
  const [c, customerId] = await customers.forDocument(con, now, body);
  const f = readJob(body, now);
  const lines = readLines(body);
  const jobNo = await nextNumber(con, "repair", "JOB");
  const cols = ["job_no", "customer_id", "customer_name", "customer_phone", "customer_email", ...JOB_FIELDS, "status", "created_by",
    "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO repair_jobs (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    jobNo, customerId, c.name, c.phone || null, c.email || null, ...JOB_FIELDS.map((k) => f[k]), "booked", con.actor, ts(now), ts(now));
  await putLines(con, id, lines);
  await event(con, now, id, "booked", "Car booked in");
  await log(con, now, "repair.booked", `Booked in ${carTitle(f)}${f.plate ? ` (${f.plate})` : ""} for ${c.name} as ${jobNo}`, "repair", id);
  return { ok: true, id, job_no: jobNo };
}

/** Change the job's details, and its parts and labour while it isn't on a live invoice. */
export async function update(con: Db, now: Now, id: number, body: any) {
  const j = await job(con, id);
  const f = readJob(body, now);
  const lines = readLines(body);
  let c: R = { name: j.customer_name, phone: j.customer_phone, email: j.customer_email };
  let customerId = j.customer_id;
  if (get(body, "customer")) [c, customerId] = await customers.forDocument(con, now, body);
  await con.run(`UPDATE repair_jobs SET customer_id = ?, customer_name = ?, customer_phone = ?, customer_email = ?, ` +
    `${JOB_FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    customerId, c.name, c.phone || null, c.email || null, ...JOB_FIELDS.map((k) => f[k]), ts(now), id);
  const old = await con.rows("SELECT kind, description, qty, unit_price FROM repair_lines WHERE job_id = ? ORDER BY position", id);
  const same = JSON.stringify(old.map((l) => [l.kind, l.description, Number(l.qty), l.unit_price])) ===
    JSON.stringify(lines.map((l) => [l.kind, l.description, l.qty, l.unit_price]));
  if (!same) {
    if (j.sale_id) {
      const inv = await con.scalar("SELECT invoice_no FROM sales WHERE id = ?", j.sale_id);
      throw new AppError(`This job is on invoice ${inv}, so its parts and labour can't change. Void that sale first (Sales page), ` +
        "then change the job and create a new invoice.");
    }
    await putLines(con, id, lines);
  }
  await log(con, now, "repair.edited", `Edited job ${j.job_no} (${carTitle(f)})`, "repair", id);
  return { ok: true, id };
}

export async function setStatus(con: Db, now: Now, id: number, body: any) {
  const j = await job(con, id);
  const status = get(body, "status");
  if (!STATUSES[status]) throw new AppError("Choose the job's status.");
  if (status === j.status) return { ok: true };
  if (status === "cancelled" && j.sale_id) throw new AppError("This job has been invoiced. Void its sale first, then cancel the job.");
  const note = text(body, "note", 300);
  const today = day(now);
  const completed = ["ready", "collected"].includes(status) ? j.completed_on || today : null;
  const collected = status === "collected" ? dayField(body, "on", "date collected", now) : null;
  await con.run("UPDATE repair_jobs SET status = ?, completed_on = ?, collected_on = ?, updated_at = ? WHERE id = ?",
    status, completed, collected, ts(now), id);
  await event(con, now, id, status, note);
  await log(con, now, "repair.status", `${j.job_no} (${carTitle(j)}): ${STATUSES[j.status]} → ${STATUSES[status]}` + (note ? ` · ${note}` : ""),
    "repair", id);
  return { ok: true };
}

/** A note on the job's history, without changing its status. */
export async function addNote(con: Db, now: Now, id: number, body: any) {
  const j = await job(con, id);
  const note = text(body, "note", 300, "Write the note.")!;
  await event(con, now, id, null, note);
  await log(con, now, "repair.note", `${j.job_no}: ${note}`, "repair", id);
  return { ok: true };
}

/** Bill the job: its parts and labour become an invoice (a sale of kind "repair"), with a receipt for anything paid now. */
export async function invoice(con: Db, now: Now, biz: Business, id: number, body: any) {
  const j = await job(con, id);
  if (j.status === "cancelled") throw new AppError("This job was cancelled.");
  if (j.sale_id) {
    const inv = await con.scalar("SELECT invoice_no FROM sales WHERE id = ?", j.sale_id);
    throw new AppError(`This job is already on invoice ${inv}.`);
  }
  const lines = await con.rows("SELECT * FROM repair_lines WHERE job_id = ? ORDER BY position", id);
  if (!lines.length) throw new AppError("Add the parts and labour to the job first.");
  if (!lines.some((l) => l.amount > 0)) throw new AppError("The job's parts and labour come to nothing.");
  const items: Line[] = lines.map((l) => ({
    item_id: null, description: l.description, details: LINE_KINDS[l.kind], qty: Number(l.qty),
    unit: l.kind === "labour" && Number(l.qty) !== 1 ? "hour" : null, unit_price: l.unit_price, amount: l.amount,
  }));
  const car = [carTitle(j), j.plate ? `plate ${j.plate}` : null, j.vin ? `VIN ${j.vin}` : null, j.mileage ? `${j.mileage.toLocaleString("en-GB")} km` : null]
    .filter(Boolean).join(" · ");
  const extra = text(body, "notes", 400);
  const saleBody = {
    customer: j.customer_id ? { id: j.customer_id } : { name: j.customer_name, phone: j.customer_phone, email: j.customer_email },
    discount: get(body, "discount"), vat: get(body, "vat"), due_on: get(body, "due_on"), sold_on: get(body, "sold_on"),
    payment: get(body, "payment"), bank_accounts: get(body, "bank_accounts"),
    notes: [`Repair job ${j.job_no}: ${car}.`, j.work_done ? `Work done: ${j.work_done}` : null, extra].filter(Boolean).join("\n"),
  };
  const r = await createSale(con, now, biz, saleBody, null, items, "repair", ["repair", id]);
  await con.run("UPDATE repair_jobs SET sale_id = ?, updated_at = ? WHERE id = ?", r.sale.id, ts(now), id);
  await event(con, now, id, null, `Invoiced on ${r.sale.invoice_no} for ${naira(r.sale.total)}`);
  return r;
}

/** The job's sale was voided: the job is open again (its parts and labour can be changed and invoiced again). */
export async function reopenForSale(con: Db, now: Now, sale: R) {
  const j = await con.one("SELECT id FROM repair_jobs WHERE sale_id = ?", sale.id);
  if (!j) return;
  await con.run("UPDATE repair_jobs SET sale_id = NULL, updated_at = ? WHERE id = ?", ts(now), j.id);
  await event(con, now, j.id, null, `Invoice ${sale.invoice_no} voided; the job can be invoiced again`);
}

/** Delete a job made by mistake: only one that was never invoiced. */
export async function remove(con: Db, now: Now, id: number) {
  const j = await job(con, id);
  if (await con.one("SELECT 1 FROM sales WHERE kind = 'repair' AND ref_id = ?", id)) {
    throw new AppError(`${j.job_no} has been invoiced, so it stays on record. Cancel it instead.`);
  }
  await con.run("DELETE FROM repair_jobs WHERE id = ?", id);
  await log(con, now, "repair.deleted", `Deleted job ${j.job_no} (${carTitle(j)} for ${j.customer_name})`, "repair", id);
  return { ok: true };
}
