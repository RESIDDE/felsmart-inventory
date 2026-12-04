// Felsmart's vehicle agreements, of two kinds:
//   sale      Vehicle sale and payment agreement (AGR-): Felsmart sells its own vehicle, made from the sale. It
//             sets out the price, what's been paid and when the balance is due. Signed by the seller (Felsmart, in
//             the app), the buyer and two witnesses.
//   transfer  Transfer of ownership agreement (TOA-): Felsmart arranges the sale of a private owner's vehicle to a
//             buyer, as agent. It sets out the price, Felsmart's fee and who pays it, what the owner receives, and the
//             day ownership passes. Signed by the owner, the buyer, Felsmart (in the app) and two witnesses.
// Either way the agreement freezes what was agreed (like the documents archive) and gets a private link, where the
// parties other than Felsmart sign (or they sign in person on the staff page). Each signs once. They may download it
// from the link when staff allow it.

import { AppError, Db, nextNumber } from "../db.ts";
import { getSetting, letterhead, log, logo, putSetting } from "../core.ts";
import { ID_TYPES } from "../customers.ts";
import { dayField, get, money, Now, T, text, ts } from "../util.ts";
import { agreementVehicle, vehicleTitle } from "./felsmart.ts";

type R = Record<string, any>;

export const TOKEN = "([A-Za-z0-9_-]{40,64})";
export const ROLES: Record<string, string> = { seller: "Seller", buyer: "Buyer", witness1: "Witness 1", witness2: "Witness 2" };
const TRANSFER_ROLES: Record<string, string> = { owner: "Owner", buyer: "Buyer", agent: "Felsmart", witness1: "Witness 1", witness2: "Witness 2" };
const KIND_NAME: Record<string, string> = { sale: "sale agreement", transfer: "transfer of ownership agreement" };
/** Who signs an agreement of this kind, and which of them is Felsmart (signing in the app). */
const rolesOf = (a: R) => (a.kind === "transfer" ? TRANSFER_ROLES : ROLES);
const staffRole = (a: R) => (a.kind === "transfer" ? "agent" : "seller");
const kindName = (a: R) => KIND_NAME[a.kind] || KIND_NAME.sale;
const MAX_SIGNATURE = 300_000;

export const DEFAULT_TERMS = [
  "The Seller sells and the Buyer buys the vehicle described above, for the price stated in this agreement.",
  "The Seller confirms that it is the lawful owner of the vehicle and has the right to sell it, and that to the best of its knowledge the vehicle is free of any loan, lien or claim by anyone else.",
  "The Buyer confirms that they have inspected and test-driven the vehicle and accept it in its present condition, except for any warranty stated in this agreement.",
  "Ownership passes to the Buyer when the price has been paid in full. Until then, the vehicle's papers remain with the Seller.",
  "From delivery, the Buyer is responsible for the vehicle: its registration, insurance, fines, and any use of it.",
  "Any dispute about this agreement shall first be settled by discussion between the parties, and is governed by the laws of the Federal Republic of Nigeria.",
].join("\n");

export const DEFAULT_TRANSFER_TERMS = [
  "The Owner transfers to the Buyer, and the Buyer accepts, full ownership of the vehicle described above, for the price stated in this agreement.",
  "The Owner confirms that they are the lawful owner of the vehicle and have the right to sell it, and that to the best of their knowledge it is free of any loan, lien or claim by anyone else, and is not stolen.",
  "The Buyer confirms that they have inspected and test-driven the vehicle and accept it in its present condition. Neither the Owner nor Felsmart gives any warranty except as written in this agreement.",
  "The Buyer pays the price through Felsmart. When the Buyer has paid in full, Felsmart pays the Owner the amount stated in this agreement.",
  "The Owner is responsible for the vehicle up to the transfer date: fines, tickets, debts, accidents and any use of it. From the transfer date, the Buyer is.",
  "The Owner hands over the papers and keys listed in this agreement, and signs any form needed to register the vehicle in the Buyer's name. The Buyer registers the change of ownership.",
  "Felsmart arranged this sale as agent of the parties. It is not the owner of the vehicle and is not the seller.",
  "Any dispute about this agreement shall first be settled by discussion between the parties, and is governed by the laws of the Federal Republic of Nigeria.",
].join("\n");

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------------------------------------------------------------- settings: the standard terms and the download default

export async function settings(con: Db) {
  return {
    terms: (await getSetting(con, "agreement_terms")) ?? DEFAULT_TERMS,
    transfer_terms: (await getSetting(con, "transfer_terms")) ?? DEFAULT_TRANSFER_TERMS,
    allow_download: (await getSetting(con, "agreement_download")) !== "0",
  };
}

export async function updateSettings(con: Db, now: Now, body: any) {
  for (const [key, setting] of [["terms", "agreement_terms"], ["transfer_terms", "transfer_terms"]]) {
    if (!body || !(key in body)) continue;
    const terms = String(body[key] ?? "").split("\n").map((t) => t.trim()).filter(Boolean);
    if (!terms.length) throw new AppError("Keep at least one term.");
    if (terms.length > 30) throw new AppError("Use 30 terms or fewer.");
    if (terms.some((t) => t.length > 1000)) throw new AppError("Each term must be under 1,000 characters.");
    await putSetting(con, setting, terms.join("\n"));
  }
  if (body && "allow_download" in body) await putSetting(con, "agreement_download", body.allow_download === true ? "1" : "0");
  await log(con, now, "settings.agreements", "Updated the standard terms of sale agreements");
  return { ok: true, settings: await settings(con) };
}

// ---------------------------------------------------------------- the list, and what's ready for an agreement

export async function list(con: Db) {
  const rows = await con.rows(
    "SELECT a.id, a.kind, a.agreement_no, a.sale_id, a.vehicle_id, a.agreed_on, a.buyer_name, a.owner_name, a.vehicle, a.price, " +
      "a.status, a.void_reason, a.created_by, a.created_at, s.invoice_no, " +
      "(SELECT string_agg(role, ',') FROM agreement_signatures g WHERE g.agreement_id = a.id) AS signed " +
      "FROM agreements a LEFT JOIN sales s ON s.id = a.sale_id ORDER BY a.agreed_on DESC, a.id DESC",
  );
  const agreements = rows.map((r) => ({ ...r, signed: r.signed ? r.signed.split(",") : [] }));
  // vehicles sold on a live sale that have no live agreement yet
  const ready = await con.rows(
    "SELECT s.id AS sale_id, s.invoice_no, s.sold_on, s.customer_name, i.item_id AS vehicle_id, i.description AS vehicle, i.amount " +
      "FROM sale_items i JOIN sales s ON s.id = i.sale_id " +
      "WHERE s.status = 'active' AND i.item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agreements a " +
      "WHERE a.kind = 'sale' AND a.sale_id = s.id AND a.vehicle_id = i.item_id AND a.status = 'active') ORDER BY s.sold_on DESC, s.id DESC",
  );
  return { agreements, ready, settings: await settings(con) };
}

// ---------------------------------------------------------------- payment: what's been paid, and when the balance is due

const MAX_SCHEDULE = 36;

/** The sale's receipts (live ones), oldest first. */
const paymentsOf = (con: Db, saleId: number) =>
  con.rows("SELECT paid_on, receipt_no, method, amount FROM payments WHERE sale_id = ? AND status = 'active' ORDER BY paid_on, id", saleId);

/**
 * The balance's due dates the form starts with: the parts of the sale's payment plan not yet paid (payments are
 * matched against the plan oldest first), or the whole balance on the invoice's due date when there's no plan.
 */
async function suggestedSchedule(con: Db, sale: R, paid: number) {
  const balance = Math.max(0, sale.total - paid);
  if (!balance) return [];
  const plan = await con.rows("SELECT label, due_on, amount FROM payment_plan WHERE sale_id = ? ORDER BY position", sale.id);
  let left = paid;
  const out: R[] = [];
  for (const r of plan) {
    const took = Math.min(left, r.amount);
    left -= took;
    if (took < r.amount) out.push({ due_on: r.due_on, amount: r.amount - took, label: took ? `${r.label} (rest)` : r.label });
  }
  const covered = out.reduce((t, r) => t + r.amount, 0);
  if (covered !== balance) return [{ due_on: sale.due_on || "", amount: balance, label: "Balance" }];
  return out;
}

/** The balance's due dates as agreed with the buyer: dated, each a whole amount, together exactly the balance. */
function readSchedule(body: any, balance: number, agreedOn: string) {
  if (!balance) return [];
  const raw = get(body, "schedule");
  if (!Array.isArray(raw) || !raw.length) throw new AppError("Add the date (or dates) the balance will be paid.");
  if (raw.length > MAX_SCHEDULE) throw new AppError(`Use ${MAX_SCHEDULE} payment dates or fewer.`);
  const out = raw.map((r: any, i: number) => {
    const n = i + 1;
    const due = dayField(r, "due_on", `date for payment ${n}`, null, false);
    if (!due) throw new AppError(`Payment ${n}: choose the date it's due.`);
    if (due < agreedOn) throw new AppError(`Payment ${n}: the date can't be before the agreement.`);
    return { due_on: due, amount: money(get(r, "amount"), `Payment ${n}`), label: text(r, "label", 60) || "" };
  });
  out.sort((a, b) => a.due_on.localeCompare(b.due_on));
  const total = out.reduce((t, r) => t + r.amount, 0);
  if (total !== balance) {
    throw new AppError(`The payment dates add up to ₦${total.toLocaleString("en-NG")}, but the balance is ₦${balance.toLocaleString("en-NG")}. Make them equal.`);
  }
  return out;
}

/** What the form starts with for a vehicle on a sale: the buyer as on record, the vehicle's papers, the payments so far. */
export async function draft(con: Db, saleId: number, vehicleId: number) {
  const { sale, line, vehicle } = await saleVehicle(con, saleId, vehicleId);
  const c = sale.customer_id ? await con.one("SELECT * FROM customers WHERE id = ?", sale.customer_id) : null;
  return {
    sale_id: sale.id, vehicle_id: vehicle.id, invoice_no: sale.invoice_no, vehicle: line.description, price: line.amount,
    buyer: {
      name: sale.customer_name, phone: sale.customer_phone || c?.phone || "", email: sale.customer_email || c?.email || "",
      address: sale.customer_address || [c?.address, c?.city].filter(Boolean).join(", "),
      id_type: c?.id_type || "", id_number: c?.id_number || "",
    },
    papers: vehicle.documents ? JSON.parse(vehicle.documents) : [],
    id_types: ID_TYPES,
    invoice_total: sale.total, sold_on: sale.sold_on, ...(await paymentState(con, sale)),
  };
}

async function paymentState(con: Db, sale: R) {
  const payments = await paymentsOf(con, sale.id);
  const paid = payments.reduce((t, p) => t + p.amount, 0);
  return { payments, paid_to_date: paid, balance: Math.max(0, sale.total - paid), schedule: await suggestedSchedule(con, sale, paid) };
}

async function saleVehicle(con: Db, saleId: number, vehicleId: number) {
  const sale = await con.one("SELECT * FROM sales WHERE id = ?", saleId);
  if (!sale) throw new AppError("That sale isn't on record.", 404);
  if (sale.status === "void") throw new AppError("That sale was voided, so it can't have an agreement.");
  const line = await con.one("SELECT * FROM sale_items WHERE sale_id = ? AND item_id = ? ORDER BY position LIMIT 1", saleId, vehicleId);
  if (!line) throw new AppError("That vehicle isn't on this sale.");
  const vehicle = await con.one("SELECT * FROM vehicles WHERE id = ?", vehicleId);
  if (!vehicle) throw new AppError("That vehicle is no longer in the inventory.", 404);
  return { sale, line, vehicle };
}

// ---------------------------------------------------------------- making one

export async function create(con: Db, now: Now, body: any, existing: R | null = null) {
  const saleId = Number(get(body, "sale_id"));
  const vehicleId = Number(get(body, "vehicle_id"));
  if (!Number.isInteger(saleId) || !Number.isInteger(vehicleId)) throw new AppError("Choose the vehicle sold.");
  const { sale, line, vehicle } = await saleVehicle(con, saleId, vehicleId);
  if (await con.one("SELECT 1 FROM agreements WHERE kind = 'sale' AND sale_id = ? AND vehicle_id = ? AND status = 'active' AND id IS DISTINCT FROM ?",
    saleId, vehicleId, existing?.id ?? null)) {
    throw new AppError("This vehicle already has an agreement. Void it first to make a new one.");
  }
  const b = get(body, "buyer") || {};
  const idType = text(b, "id_type", 40);
  if (idType && !ID_TYPES.includes(idType)) throw new AppError("Choose the buyer's type of ID.");
  const buyer = {
    name: text(b, "name", 120, "Enter the buyer's name.")!,
    address: text(b, "address", 240, "Enter the buyer's address: it's printed on the agreement.")!,
    phone: text(b, "phone", 40), email: text(b, "email", 120),
    id_type: idType, id_number: text(b, "id_number", 40),
  };
  if (buyer.id_type && !buyer.id_number) throw new AppError("Enter the buyer's ID number, or leave the type of ID blank.");
  const rawPapers = get(body, "papers") || [];
  if (!Array.isArray(rawPapers) || rawPapers.length > 20) throw new AppError("Bad list of papers.");
  const papers = rawPapers.map((p: any) => String(p ?? "").trim().slice(0, 80)).filter(Boolean);
  const agreedOn = dayField(body, "agreed_on", "Date of the agreement", now)!;
  const delivery = text(body, "delivery", 160);
  const extra = String(get(body, "extra_terms") || "").split("\n").map((t) => t.trim()).filter(Boolean);
  if (extra.length > 15 || extra.some((t) => t.length > 1000)) throw new AppError("Keep the extra terms shorter.");

  const pay = await paymentState(con, sale);
  const schedule = readSchedule(body, pay.balance, agreedOn);
  const paymentNote = text(body, "payment_note", 300);
  const others = (await con.rows("SELECT description, amount FROM sale_items WHERE sale_id = ? AND id != ? ORDER BY position", sale.id, line.id));
  const standard = (await settings(con)).terms.split("\n").filter(Boolean);
  const v = agreementVehicle(vehicle);
  const terms = [...standard, ...(vehicle.warranty ? [`Warranty: ${vehicle.warranty}.`] : []), ...extra];

  const number = existing ? existing.agreement_no : await nextNumber(con, "agreement", "AGR");
  const data = {
    ...(await letterhead(con)), logo: await logo(con),
    buyer, vehicle: v, papers, delivery, terms, extra_terms: extra,
    money: { price: line.amount, invoice_no: sale.invoice_no, sold_on: sale.sold_on, invoice_total: sale.total, others,
      paid_to_date: pay.paid_to_date, balance: pay.balance, payments: pay.payments, schedule, payment_note: paymentNote,
      // paid in full: the day the last payment came in
      paid_in_full_on: pay.balance ? null : (pay.payments.at(-1)?.paid_on ?? null) },
    issued_by: con.actor,
  };
  if (existing) {
    await con.run("UPDATE agreements SET agreed_on = ?, buyer_name = ?, vehicle = ?, price = ?, data = ? WHERE id = ?",
      agreedOn, buyer.name, vehicleTitle(vehicle), line.amount, JSON.stringify(data), existing.id);
    await log(con, now, "agreement.edited", `Edited sale agreement ${number} (before anyone signed): ${vehicleTitle(vehicle)} to ${buyer.name}`,
      "agreement", existing.id);
    return { ok: true, id: existing.id, agreement_no: number };
  }
  const id = await con.insert(
    "INSERT INTO agreements (agreement_no, sale_id, vehicle_id, agreed_on, buyer_name, vehicle, price, data, token, allow_download, " +
      "created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    number, sale.id, vehicle.id, agreedOn, buyer.name, vehicleTitle(vehicle), line.amount, JSON.stringify(data), newToken(),
    (await settings(con)).allow_download ? 1 : 0, con.actor, ts(now),
  );
  await log(con, now, "agreement.made", `Made sale agreement ${number}: ${vehicleTitle(vehicle)} to ${buyer.name}`, "agreement", id);
  await log(con, now, "agreement.made", `Sale agreement ${number} made with ${buyer.name}`, "vehicle", vehicle.id);
  return { ok: true, id, agreement_no: number };
}

// ---------------------------------------------------------------- one agreement

async function getRow(con: Db, id: number) {
  const a = await con.one("SELECT * FROM agreements WHERE id = ?", id);
  if (!a) throw new AppError("That agreement isn't on record.", 404);
  return a;
}

async function signaturesOf(con: Db, id: number, forStaff: boolean) {
  const rows = await con.rows("SELECT * FROM agreement_signatures WHERE agreement_id = ? ORDER BY id", id);
  const out: R = {};
  for (const r of rows) {
    out[r.role] = { role: r.role, name: r.name, occupation: r.occupation, address: r.address, phone: r.phone,
      signature: r.signature, signed_at: r.signed_at, ...(forStaff ? { signed_from: r.signed_from } : {}) };
  }
  return out;
}

function view(a: R, signatures: R) {
  return {
    id: a.id, kind: a.kind, owner_name: a.owner_name, agreement_no: a.agreement_no, sale_id: a.sale_id, vehicle_id: a.vehicle_id, agreed_on: a.agreed_on,
    buyer_name: a.buyer_name, vehicle: a.vehicle, price: a.price, status: a.status, void_reason: a.void_reason,
    created_at: a.created_at, data: JSON.parse(a.data), signatures, allow_download: !!a.allow_download,
    complete: Object.keys(rolesOf(a)).every((r) => signatures[r]),
  };
}

export async function detail(con: Db, id: number) {
  const a = await getRow(con, id);
  return { ...view(a, await signaturesOf(con, id, true)), token: a.token, created_by: a.created_by,
    history: await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'agreement' AND ref_id = ? ORDER BY id DESC LIMIT 30", id) };
}

export async function setDownload(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  const allow = get(body, "allow") === true;
  await con.run("UPDATE agreements SET allow_download = ? WHERE id = ?", allow ? 1 : 0, id);
  await log(con, now, "agreement.download", `${a.agreement_no}: buyer download ${allow ? "allowed" : "turned off"}`, "agreement", id);
  return { ok: true };
}

export async function newLink(con: Db, now: Now, id: number) {
  const a = await getRow(con, id);
  await con.run("UPDATE agreements SET token = ? WHERE id = ?", newToken(), id);
  await log(con, now, "agreement.relink", `${a.agreement_no}: made a new signing link (the old one no longer works)`, "agreement", id);
  return { ok: true };
}

export async function voidOne(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  if (a.status === "void") throw new AppError("This agreement is already void.");
  const reason = text(body, "reason", 240, "Say why the agreement is being voided.")!;
  await con.run("UPDATE agreements SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", reason, ts(now), id);
  await log(con, now, "agreement.void", `Voided ${kindName(a)} ${a.agreement_no}: ${reason}`, "agreement", id);
  return { ok: true };
}

/** Change an agreement before anyone has signed it: same number and link. Once someone signs, void it and make a new one. */
export async function edit(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  if (a.status !== "active") throw new AppError("This agreement has been voided, so it can't be changed.");
  const signed = await con.rows("SELECT name FROM agreement_signatures WHERE agreement_id = ?", id);
  if (signed.length) {
    throw new AppError(`${signed.map((x) => x.name).join(", ")} already signed it, so it can't be changed. Void it and make a new one ` +
      "(or remove the signatures first, if they were made by mistake).");
  }
  if (a.kind === "transfer") return createTransfer(con, now, body, a);
  return create(con, now, { ...body, sale_id: a.sale_id, vehicle_id: a.vehicle_id }, a);
}

/** Delete an agreement nobody has signed (made by mistake). A signed one can only be voided, so it stays on record. */
export async function remove(con: Db, now: Now, id: number) {
  const a = await getRow(con, id);
  if (await con.one("SELECT 1 FROM agreement_signatures WHERE agreement_id = ?", id)) {
    throw new AppError("Someone has signed this agreement, so it can't be deleted. Void it instead: it stays on record, crossed out.");
  }
  await con.run("DELETE FROM agreements WHERE id = ?", id);
  await log(con, now, "agreement.deleted", `Deleted ${kindName(a)} ${a.agreement_no} (nobody had signed it)`, "agreement", id);
  return { ok: true };
}

/** When a sale is voided, its agreements go with it. */
export async function voidForSale(con: Db, now: Now, sale: R) {
  const live = await con.rows("SELECT id, agreement_no FROM agreements WHERE kind = 'sale' AND sale_id = ? AND status = 'active'", sale.id);
  for (const a of live) {
    await con.run("UPDATE agreements SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?",
      `Sale ${sale.invoice_no} was voided`, ts(now), a.id);
    await log(con, now, "agreement.void", `Voided sale agreement ${a.agreement_no}: sale ${sale.invoice_no} was voided`, "agreement", a.id);
  }
}

/** Staff remove a signature made by mistake (the wrong person, a bad scribble). The agreement can then be signed again. */
export async function unsign(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  const role = get(body, "role");
  const roles = rolesOf(a);
  if (!roles[role]) throw new AppError("Choose whose signature to remove.");
  const gone = await con.one("DELETE FROM agreement_signatures WHERE agreement_id = ? AND role = ? RETURNING name", id, role);
  if (!gone) throw new AppError("That signature isn't there.");
  await log(con, now, "agreement.unsigned", `${a.agreement_no}: removed the signature of ${roles[role]} (${gone.name})`,
    "agreement", id);
  return { ok: true };
}

// ---------------------------------------------------------------- signing

async function addSignature(con: Db, now: Now, a: R, role: string, body: any, from: string, actor: string) {
  if (a.status === "void") throw new AppError("This agreement was cancelled, so it can't be signed.");
  const roles = rolesOf(a);
  if (!roles[role]) throw new AppError("Choose who is signing.");
  const name = String(get(body, "name") || "").trim().replace(/\s+/g, " ");
  if (name.length < 2) throw new AppError("Type the full name of the person signing.");
  if (name.length > 120) throw new AppError("That name is too long.");
  const signature = String(get(body, "signature") || "");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature)) throw new AppError("Draw the signature in the box.");
  if (signature.length > MAX_SIGNATURE) throw new AppError("That signature is too large. Clear it and sign again.");
  if (get(body, "agree") !== true) throw new AppError("Tick the box to confirm.");
  const witness = role.startsWith("witness");
  const address = text(body, "address", 240, witness ? "Enter the witness's address." : null);
  const occupation = text(body, "occupation", 80, role === staffRole(a) ? "Enter the position of the person signing for Felsmart." : null);
  const phone = text(body, "phone", 40);
  // a witness must be someone other than the parties
  if (witness) {
    const others = await con.rows("SELECT role, name FROM agreement_signatures WHERE agreement_id = ?", a.id);
    const clash = others.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new AppError(`${name} has already signed as ${roles[clash.role]}. A witness must be someone else.`);
    if (name.toLowerCase() === a.buyer_name.toLowerCase()) throw new AppError("The buyer can't also be a witness.");
    if (a.owner_name && name.toLowerCase() === a.owner_name.toLowerCase()) throw new AppError("The owner can't also be a witness.");
  }
  const done = await con.one(
    "INSERT INTO agreement_signatures (agreement_id, role, name, occupation, address, phone, signature, signed_at, signed_from) " +
      "VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (agreement_id, role) DO NOTHING RETURNING id",
    a.id, role, name, occupation, address, phone, signature, ts(now), from.slice(0, 120),
  );
  if (!done) throw new AppError(`${roles[role]} has already signed this agreement.`, 409);
  await log(con, now, "agreement.signed", `${name} signed ${kindName(a)} ${a.agreement_no} as ${roles[role]}`,
    "agreement", a.id, actor);
}

/** Staff page: the seller signs, or a buyer or witness signs in person on the staff device. */
export async function signInPerson(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  await addSignature(con, now, a, get(body, "role"), body, `in person: ${con.actor}`, con.actor);
  return { ok: true };
}

async function byToken(con: Db, token: string) {
  const a = await con.one("SELECT * FROM agreements WHERE token = ?", token);
  if (!a) throw new AppError("This link doesn't work any more. Ask Felsmart to send you a new one.", 404);
  return a;
}

/** The link's view: the agreement as made, and who has signed. Staff-only details (who made it, from where) left out. */
export async function publicView(con: Db, token: string) {
  const a = await byToken(con, token);
  const out: R = view(a, await signaturesOf(con, a.id, false));
  delete out.sale_id;
  delete out.vehicle_id;
  return out;
}

export async function publicSign(con: Db, now: Now, token: string, body: any, client: string) {
  const a = await byToken(con, token);
  const role = get(body, "role");
  const roles = rolesOf(a);
  // everyone but Felsmart may sign on the link
  if (!roles[role] || role === staffRole(a)) {
    throw new AppError(`Choose who is signing: ${Object.entries(roles).filter(([r]) => r !== staffRole(a)).map(([, l]) => l.toLowerCase()).join(", ")}.`);
  }
  const name = String(get(body, "name") || "").trim();
  await addSignature(con, now, a, role, body, `link: ${client}`, `${name} (${roles[role]}, on the link)`);
  return { ok: true, agreement: await publicView(con, token) };
}


// ---------------------------------------------------------------- transfer of ownership (Felsmart as agent)

const PAYERS = ["owner", "buyer"];
const MAX_FEE_RATE = 50;

/** One party as printed on the agreement (the owner or the buyer). */
function party(body: any, key: string, who: string) {
  const b = get(body, key) || {};
  const idType = text(b, "id_type", 40);
  if (idType && !ID_TYPES.includes(idType)) throw new AppError(`Choose the ${who}'s type of ID.`);
  const out = {
    name: text(b, "name", 120, `Enter the ${who}'s name.`)!,
    address: text(b, "address", 240, `Enter the ${who}'s address: it's printed on the agreement.`)!,
    phone: text(b, "phone", 40), email: text(b, "email", 120),
    id_type: idType, id_number: text(b, "id_number", 40),
  };
  if (out.id_type && !out.id_number) throw new AppError(`Enter the ${who}'s ID number, or leave the type of ID blank.`);
  return out;
}

/** The vehicle typed in (it isn't in Felsmart's stock). */
function typedVehicle(body: any) {
  const v = get(body, "vehicle") || {};
  const make = text(v, "make", 60, "Enter the vehicle's make.")!;
  const model = text(v, "model", 60, "Enter the vehicle's model.")!;
  const yearRaw = text(v, "year", 4);
  if (yearRaw && !/^(19|20)\d\d$/.test(yearRaw)) throw new AppError("Enter the year as four digits, e.g. 2019.");
  const out = {
    make, model, year: yearRaw ? Number(yearRaw) : null, trim: text(v, "trim", 60), color: text(v, "color", 40),
    vin: text(v, "vin", 40), engine_no: text(v, "engine_no", 40), plate: text(v, "plate", 20), mileage: text(v, "mileage", 30),
    condition: text(v, "condition", 40), body_type: text(v, "body_type", 40), transmission: text(v, "transmission", 40),
    fuel: text(v, "fuel", 40), engine_size: text(v, "engine_size", 20), customs: text(v, "customs", 60), keys: text(v, "keys", 20),
    stock_no: null as string | null,
  };
  if (!out.vin && !out.plate) throw new AppError("Enter the vehicle's chassis/VIN or its plate number, so it can be identified.");
  return { ...out, title: [out.year, make, model, out.trim].filter(Boolean).join(" ") };
}

/** Felsmart's fee: none, a fixed amount, or a percentage of the price; and whether the owner or the buyer pays it. */
function readFee(body: any, price: number) {
  const f = get(body, "fee") || {};
  const type = String(get(f, "type") || "none");
  if (type === "none") return { type, rate: null, amount: 0, paid_by: null };
  if (!["fixed", "percent"].includes(type)) throw new AppError("Choose how Felsmart's fee is worked out.");
  const paidBy = String(get(f, "paid_by") || "");
  if (!PAYERS.includes(paidBy)) throw new AppError("Choose who pays Felsmart's fee: the owner or the buyer.");
  if (type === "fixed") return { type, rate: null, amount: money(get(f, "amount"), "Felsmart's fee"), paid_by: paidBy };
  const rate = Number(String(get(f, "rate") ?? "").replace(/[%\s]/g, ""));
  if (!(rate > 0 && rate <= MAX_FEE_RATE)) throw new AppError(`Felsmart's fee: enter a percentage above 0 and up to ${MAX_FEE_RATE}.`);
  return { type, rate: Math.round(rate * 100) / 100, amount: Math.round((price * rate) / 100), paid_by: paidBy };
}

/** What the transfer form starts with: vehicles in stock to pick from (not sold), and the types of ID. */
export async function transferDraft(con: Db) {
  const rows = await con.rows("SELECT * FROM vehicles WHERE status <> 'sold' ORDER BY make, model, id");
  const taken = new Set((await con.rows("SELECT vehicle_id FROM agreements WHERE kind = 'transfer' AND status = 'active' AND vehicle_id IS NOT NULL"))
    .map((r) => r.vehicle_id));
  return {
    vehicles: rows.filter((v) => !taken.has(v.id)).map((v) => ({ id: v.id, title: vehicleTitle(v), stock_no: v.stock_no, price: v.price,
      papers: v.documents ? JSON.parse(v.documents) : [] })),
    id_types: ID_TYPES,
  };
}

export async function createTransfer(con: Db, now: Now, body: any, existing: R | null = null) {
  const owner = party(body, "owner", "owner");
  const buyer = party(body, "buyer", "buyer");
  if (owner.name.toLowerCase() === buyer.name.toLowerCase()) throw new AppError("The owner and the buyer must be different people.");
  // the vehicle: from Felsmart's stock (kept there for the owner), or typed in
  const vehicleId = T(get(body, "vehicle_id")) ? Number(get(body, "vehicle_id")) : null;
  let v: R;
  if (vehicleId) {
    const row = await con.one("SELECT * FROM vehicles WHERE id = ?", vehicleId);
    if (!row) throw new AppError("That vehicle is no longer in the inventory.", 404);
    if (row.status === "sold") throw new AppError("That vehicle has already been sold.");
    if (await con.one("SELECT 1 FROM agreements WHERE kind = 'transfer' AND vehicle_id = ? AND status = 'active' AND id IS DISTINCT FROM ?",
      vehicleId, existing?.id ?? null)) {
      throw new AppError("This vehicle already has a transfer agreement. Void it first to make a new one.");
    }
    v = agreementVehicle(row);
  } else {
    v = typedVehicle(body);
  }
  const agreedOn = dayField(body, "agreed_on", "Date of the agreement", now)!;
  const transferOn = dayField(body, "transfer_on", "transfer date", null, false) || agreedOn;
  if (transferOn < agreedOn) throw new AppError("The transfer date can't be before the agreement.");

  const price = money(get(body, "price"), "Price agreed for the vehicle");
  const fee = readFee(body, price);
  if (fee.paid_by === "owner" && fee.amount >= price) throw new AppError("Felsmart's fee can't be as much as the price.");
  const buyerTotal = price + (fee.paid_by === "buyer" ? fee.amount : 0);
  const paid = money(get(body, "paid"), "Paid by the buyer so far", false, true);
  if (paid > buyerTotal) throw new AppError(`The buyer can't have paid more than they owe, ₦${buyerTotal.toLocaleString("en-NG")}.`);
  const balance = buyerTotal - paid;
  const schedule = readSchedule(body, balance, agreedOn);
  const payoutOn = dayField(body, "payout_on", "date Felsmart pays the owner", null, false);
  if (payoutOn && payoutOn < agreedOn) throw new AppError("The date Felsmart pays the owner can't be before the agreement.");

  const rawPapers = get(body, "papers") || [];
  if (!Array.isArray(rawPapers) || rawPapers.length > 20) throw new AppError("Bad list of papers.");
  const papers = rawPapers.map((p: any) => String(p ?? "").trim().slice(0, 80)).filter(Boolean);
  const extra = String(get(body, "extra_terms") || "").split("\n").map((t) => t.trim()).filter(Boolean);
  if (extra.length > 15 || extra.some((t) => t.length > 1000)) throw new AppError("Keep the extra terms shorter.");
  const terms = [...(await settings(con)).transfer_terms.split("\n").filter(Boolean), ...extra];

  const number = existing ? existing.agreement_no : await nextNumber(con, "transfer", "TOA");
  const data = {
    ...(await letterhead(con)), logo: await logo(con), kind: "transfer",
    owner, buyer, vehicle: v, papers, delivery: text(body, "delivery", 160), terms, extra_terms: extra, transfer_on: transferOn,
    money: {
      price, fee, buyer_total: buyerTotal, paid_to_date: paid, payment_method: text(body, "payment_method", 60),
      balance, schedule, payment_note: text(body, "payment_note", 300),
      owner_receives: price - (fee.paid_by === "owner" ? fee.amount : 0), payout_on: payoutOn,
    },
    issued_by: con.actor,
  };
  if (existing) {
    await con.run("UPDATE agreements SET vehicle_id = ?, agreed_on = ?, buyer_name = ?, owner_name = ?, vehicle = ?, price = ?, data = ? WHERE id = ?",
      vehicleId, agreedOn, buyer.name, owner.name, v.title, price, JSON.stringify(data), existing.id);
    await log(con, now, "agreement.edited", `Edited transfer of ownership agreement ${number} (before anyone signed): ${v.title}, ${owner.name} to ${buyer.name}`,
      "agreement", existing.id);
    return { ok: true, id: existing.id, agreement_no: number };
  }
  const id = await con.insert(
    "INSERT INTO agreements (kind, agreement_no, sale_id, vehicle_id, agreed_on, buyer_name, owner_name, vehicle, price, data, token, " +
      "allow_download, created_by, created_at) VALUES ('transfer',?,NULL,?,?,?,?,?,?,?,?,?,?,?)",
    number, vehicleId, agreedOn, buyer.name, owner.name, v.title, price, JSON.stringify(data), newToken(),
    (await settings(con)).allow_download ? 1 : 0, con.actor, ts(now),
  );
  await log(con, now, "agreement.made", `Made transfer of ownership agreement ${number}: ${v.title}, ${owner.name} to ${buyer.name}`, "agreement", id);
  if (vehicleId) await log(con, now, "agreement.made", `Transfer agreement ${number}: ${owner.name} to ${buyer.name}`, "vehicle", vehicleId);
  return { ok: true, id, agreement_no: number };
}
