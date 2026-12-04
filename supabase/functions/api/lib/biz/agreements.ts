// Felsmart's vehicle sale agreements. Staff make one for a vehicle on a sale: it freezes the seller, buyer, vehicle,
// price and terms as agreed (like the documents archive), and gets a private link. Four people sign it: the seller
// (staff, in the app), the buyer, and two witnesses, either on the link or in person on the staff page. Each signs once.
// The buyer may download the agreement from the link when staff allow it.

import { AppError, Db, nextNumber } from "../db.ts";
import { getSetting, letterhead, log, logo, putSetting } from "../core.ts";
import { paidTotal } from "../sales.ts";
import { ID_TYPES } from "../customers.ts";
import { dayField, get, Now, text, ts } from "../util.ts";
import { agreementVehicle, vehicleTitle } from "./felsmart.ts";

type R = Record<string, any>;

export const TOKEN = "([A-Za-z0-9_-]{40,64})";
export const ROLES: Record<string, string> = { seller: "Seller", buyer: "Buyer", witness1: "Witness 1", witness2: "Witness 2" };
const ON_LINK = ["buyer", "witness1", "witness2"];   // the seller signs in the app
const MAX_SIGNATURE = 300_000;

export const DEFAULT_TERMS = [
  "The Seller sells and the Buyer buys the vehicle described above, for the price stated in this agreement.",
  "The Seller confirms that it is the lawful owner of the vehicle and has the right to sell it, and that to the best of its knowledge the vehicle is free of any loan, lien or claim by anyone else.",
  "The Buyer confirms that they have inspected and test-driven the vehicle and accept it in its present condition, except for any warranty stated in this agreement.",
  "Ownership passes to the Buyer when the price has been paid in full. Until then, the vehicle's papers remain with the Seller.",
  "From delivery, the Buyer is responsible for the vehicle: its registration, insurance, fines, and any use of it.",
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
    allow_download: (await getSetting(con, "agreement_download")) !== "0",
  };
}

export async function updateSettings(con: Db, now: Now, body: any) {
  if (body && "terms" in body) {
    const terms = String(body.terms ?? "").split("\n").map((t) => t.trim()).filter(Boolean);
    if (!terms.length) throw new AppError("Keep at least one term.");
    if (terms.length > 30) throw new AppError("Use 30 terms or fewer.");
    if (terms.some((t) => t.length > 1000)) throw new AppError("Each term must be under 1,000 characters.");
    await putSetting(con, "agreement_terms", terms.join("\n"));
  }
  if (body && "allow_download" in body) await putSetting(con, "agreement_download", body.allow_download === true ? "1" : "0");
  await log(con, now, "settings.agreements", "Updated the standard terms of sale agreements");
  return { ok: true, settings: await settings(con) };
}

// ---------------------------------------------------------------- the list, and what's ready for an agreement

export async function list(con: Db) {
  const rows = await con.rows(
    "SELECT a.id, a.agreement_no, a.sale_id, a.vehicle_id, a.agreed_on, a.buyer_name, a.vehicle, a.price, a.status, a.void_reason, " +
      "a.created_by, a.created_at, s.invoice_no, " +
      "(SELECT string_agg(role, ',') FROM agreement_signatures g WHERE g.agreement_id = a.id) AS signed " +
      "FROM agreements a JOIN sales s ON s.id = a.sale_id ORDER BY a.agreed_on DESC, a.id DESC",
  );
  const agreements = rows.map((r) => ({ ...r, signed: r.signed ? r.signed.split(",") : [] }));
  // vehicles sold on a live sale that have no live agreement yet
  const ready = await con.rows(
    "SELECT s.id AS sale_id, s.invoice_no, s.sold_on, s.customer_name, i.item_id AS vehicle_id, i.description AS vehicle, i.amount " +
      "FROM sale_items i JOIN sales s ON s.id = i.sale_id " +
      "WHERE s.status = 'active' AND i.item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agreements a " +
      "WHERE a.sale_id = s.id AND a.vehicle_id = i.item_id AND a.status = 'active') ORDER BY s.sold_on DESC, s.id DESC",
  );
  return { agreements, ready, settings: await settings(con) };
}

/** What the form starts with for a vehicle on a sale: the buyer as on record, the vehicle's papers. */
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
  };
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

export async function create(con: Db, now: Now, body: any) {
  const saleId = Number(get(body, "sale_id"));
  const vehicleId = Number(get(body, "vehicle_id"));
  if (!Number.isInteger(saleId) || !Number.isInteger(vehicleId)) throw new AppError("Choose the vehicle sold.");
  const { sale, line, vehicle } = await saleVehicle(con, saleId, vehicleId);
  if (await con.one("SELECT 1 FROM agreements WHERE sale_id = ? AND vehicle_id = ? AND status = 'active'", saleId, vehicleId)) {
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

  const paid = await paidTotal(con, sale.id);
  const others = (await con.rows("SELECT description, amount FROM sale_items WHERE sale_id = ? AND id != ? ORDER BY position", sale.id, line.id));
  const plan = await con.rows("SELECT label, due_on, amount FROM payment_plan WHERE sale_id = ? ORDER BY position", sale.id);
  const standard = (await settings(con)).terms.split("\n").filter(Boolean);
  const v = agreementVehicle(vehicle);
  const terms = [...standard, ...(vehicle.warranty ? [`Warranty: ${vehicle.warranty}.`] : []), ...extra];

  const number = await nextNumber(con, "agreement", "AGR");
  const data = {
    ...(await letterhead(con)), logo: await logo(con),
    buyer, vehicle: v, papers, delivery, terms,
    money: { price: line.amount, invoice_no: sale.invoice_no, sold_on: sale.sold_on, invoice_total: sale.total, others,
      paid_to_date: paid, balance: Math.max(0, sale.total - paid), plan },
    issued_by: con.actor,
  };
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
    id: a.id, agreement_no: a.agreement_no, sale_id: a.sale_id, vehicle_id: a.vehicle_id, agreed_on: a.agreed_on,
    buyer_name: a.buyer_name, vehicle: a.vehicle, price: a.price, status: a.status, void_reason: a.void_reason,
    created_at: a.created_at, data: JSON.parse(a.data), signatures, allow_download: !!a.allow_download,
    complete: Object.keys(ROLES).every((r) => signatures[r]),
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
  await log(con, now, "agreement.void", `Voided sale agreement ${a.agreement_no}: ${reason}`, "agreement", id);
  return { ok: true };
}

/** When a sale is voided, its agreements go with it. */
export async function voidForSale(con: Db, now: Now, sale: R) {
  const live = await con.rows("SELECT id, agreement_no FROM agreements WHERE sale_id = ? AND status = 'active'", sale.id);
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
  if (!ROLES[role]) throw new AppError("Choose whose signature to remove.");
  const gone = await con.one("DELETE FROM agreement_signatures WHERE agreement_id = ? AND role = ? RETURNING name", id, role);
  if (!gone) throw new AppError("That signature isn't there.");
  await log(con, now, "agreement.unsigned", `${a.agreement_no}: removed the ${ROLES[role].toLowerCase()}'s signature (${gone.name})`,
    "agreement", id);
  return { ok: true };
}

// ---------------------------------------------------------------- signing

async function addSignature(con: Db, now: Now, a: R, role: string, body: any, from: string, actor: string) {
  if (a.status === "void") throw new AppError("This agreement was cancelled, so it can't be signed.");
  const name = String(get(body, "name") || "").trim().replace(/\s+/g, " ");
  if (name.length < 2) throw new AppError("Type the full name of the person signing.");
  if (name.length > 120) throw new AppError("That name is too long.");
  const signature = String(get(body, "signature") || "");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature)) throw new AppError("Draw the signature in the box.");
  if (signature.length > MAX_SIGNATURE) throw new AppError("That signature is too large. Clear it and sign again.");
  if (get(body, "agree") !== true) throw new AppError("Tick the box to confirm.");
  const witness = role.startsWith("witness");
  const address = text(body, "address", 240, witness ? "Enter the witness's address." : null);
  const occupation = text(body, "occupation", 80, role === "seller" ? "Enter the position of the person signing for the seller." : null);
  const phone = text(body, "phone", 40);
  // a witness must be someone other than the buyer and the seller's signatory
  if (witness) {
    const others = await con.rows("SELECT role, name FROM agreement_signatures WHERE agreement_id = ?", a.id);
    const clash = others.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new AppError(`${name} has already signed as ${ROLES[clash.role].toLowerCase()}. A witness must be someone else.`);
    if (name.toLowerCase() === a.buyer_name.toLowerCase()) throw new AppError("The buyer can't also be a witness.");
  }
  const done = await con.one(
    "INSERT INTO agreement_signatures (agreement_id, role, name, occupation, address, phone, signature, signed_at, signed_from) " +
      "VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (agreement_id, role) DO NOTHING RETURNING id",
    a.id, role, name, occupation, address, phone, signature, ts(now), from.slice(0, 120),
  );
  if (!done) throw new AppError(`The ${ROLES[role].toLowerCase()} has already signed this agreement.`, 409);
  await log(con, now, "agreement.signed", `${name} signed sale agreement ${a.agreement_no} as ${ROLES[role].toLowerCase()}`,
    "agreement", a.id, actor);
}

/** Staff page: the seller signs, or a buyer or witness signs in person on the staff device. */
export async function signInPerson(con: Db, now: Now, id: number, body: any) {
  const a = await getRow(con, id);
  const role = get(body, "role");
  if (!ROLES[role]) throw new AppError("Choose who is signing.");
  await addSignature(con, now, a, role, body, `in person: ${con.actor}`, con.actor);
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
  if (!ON_LINK.includes(role)) throw new AppError("Choose who is signing: the buyer, witness 1 or witness 2.");
  const name = String(get(body, "name") || "").trim();
  await addSignature(con, now, a, role, body, `link: ${client}`, `${name} (${ROLES[role].toLowerCase()}, on the link)`);
  return { ok: true, agreement: await publicView(con, token) };
}

