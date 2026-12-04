// Receipts sent to the customer to sign. Staff make a private link for a receipt; the customer opens it without
// signing in, sees the receipt exactly as it was issued, signs it once (drawn signature + name), and may download
// it if staff allow that. The link is the only key: 32 random bytes, so it can't be guessed.

import { AppError, Db } from "./db.ts";
import { getDocument, getSetting, log } from "./core.ts";
import { get, Now, ts } from "./util.ts";

/** A link token in a route: what newToken() makes. */
export const TOKEN = "([A-Za-z0-9_-]{40,64})";

const MAX_SIGNATURE = 300_000;   // a drawn signature as a PNG data URL is usually 10–60 KB

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Whether a new signing link lets the customer download, unless staff change it on that receipt. */
export async function downloadDefault(con: Db) {
  return (await getSetting(con, "doc_receipt_download")) !== "0";
}

async function receipt(con: Db, docId: number) {
  const d = await con.one("SELECT id, kind, number, status FROM documents WHERE id = ?", docId);
  if (!d) throw new AppError("That document isn't in the archive.", 404);
  if (d.kind !== "receipt") throw new AppError("Only receipts are sent to customers to sign.");
  return d;
}

/** What staff see about a receipt's link and signature (null: no link made yet). */
export function shareView(s: any) {
  if (!s) return null;
  return {
    token: s.token, allow_download: !!s.allow_download, created_at: s.created_at, created_by: s.created_by,
    signed: !!s.signed_at, signed_name: s.signed_name, signed_at: s.signed_at, signature: s.signature,
  };
}

export async function shareFor(con: Db, docId: number) {
  return shareView(await con.one("SELECT * FROM receipt_shares WHERE document_id = ?", docId));
}

/** Make the receipt's signing link (or return the one it has). */
export async function share(con: Db, now: Now, docId: number) {
  const d = await receipt(con, docId);
  let s = await con.one("SELECT * FROM receipt_shares WHERE document_id = ?", docId);
  if (!s) {
    if (d.status === "void") throw new AppError("This receipt was voided, so it can't be sent for signing.");
    await con.run("INSERT INTO receipt_shares (document_id, token, allow_download, created_by, created_at) VALUES (?,?,?,?,?)",
      docId, newToken(), (await downloadDefault(con)) ? 1 : 0, con.actor, ts(now));
    await log(con, now, "receipt.shared", `Made a signing link for receipt ${d.number}`, "document", docId);
    s = await con.one("SELECT * FROM receipt_shares WHERE document_id = ?", docId);
  }
  return { ok: true, share: shareView(s) };
}

/** Let the customer download the receipt from the link, or not. */
export async function setDownload(con: Db, now: Now, docId: number, body: any) {
  const d = await receipt(con, docId);
  const allow = get(body, "allow") === true;
  const n = await con.one("UPDATE receipt_shares SET allow_download = ? WHERE document_id = ? RETURNING id", allow ? 1 : 0, docId);
  if (!n) throw new AppError("Make a signing link for this receipt first.");
  await log(con, now, "receipt.download", `Receipt ${d.number}: customer download ${allow ? "allowed" : "turned off"}`, "document", docId);
  return { ok: true, share: await shareFor(con, docId) };
}

/** Replace the link: the old one stops working at once (e.g. it was sent to the wrong person). */
export async function newLink(con: Db, now: Now, docId: number) {
  const d = await receipt(con, docId);
  const n = await con.one("UPDATE receipt_shares SET token = ? WHERE document_id = ? RETURNING id", newToken(), docId);
  if (!n) throw new AppError("Make a signing link for this receipt first.");
  await log(con, now, "receipt.relink", `Receipt ${d.number}: made a new signing link (the old one no longer works)`, "document", docId);
  return { ok: true, share: await shareFor(con, docId) };
}

// ---------------------------------------------------------------- the customer's side (no sign-in)

async function byToken(con: Db, token: string) {
  const s = await con.one("SELECT * FROM receipt_shares WHERE token = ?", token);
  if (!s) throw new AppError("This link doesn't work any more. Ask the business to send you a new one.", 404);
  return s;
}

/** The customer's view: the receipt as issued, and whether it's signed. No staff details beyond what's printed. */
export async function publicReceipt(con: Db, token: string) {
  const s = await byToken(con, token);
  const doc = await getDocument(con, s.document_id);
  const { created_by: _who, ref_type: _t, ref_id: _r, ...printed } = doc;
  return {
    document: printed,
    share: { allow_download: !!s.allow_download, signed: !!s.signed_at, signed_name: s.signed_name, signed_at: s.signed_at,
      signature: s.signature },
  };
}

export async function sign(con: Db, now: Now, token: string, body: any, client: string) {
  const s = await byToken(con, token);
  const doc = await con.one("SELECT number, status FROM documents WHERE id = ?", s.document_id);
  if (s.signed_at) throw new AppError("This receipt has already been signed.", 409);
  if (doc.status === "void") throw new AppError("This receipt was cancelled by the business, so it can't be signed.");
  const name = String(get(body, "name") || "").trim().replace(/\s+/g, " ");
  if (name.length < 2) throw new AppError("Type your full name.");
  if (name.length > 80) throw new AppError("That name is too long.");
  const signature = String(get(body, "signature") || "");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature)) throw new AppError("Draw your signature in the box.");
  if (signature.length > MAX_SIGNATURE) throw new AppError("That signature is too large. Clear it and sign again.");
  if (get(body, "agree") !== true) throw new AppError("Tick the box to confirm the receipt is correct.");
  const done = await con.one("UPDATE receipt_shares SET signed_name = ?, signature = ?, signed_at = ?, signed_from = ? " +
    "WHERE id = ? AND signed_at IS NULL RETURNING id", name, signature, ts(now), client.slice(0, 64), s.id);
  if (!done) throw new AppError("This receipt has already been signed.", 409);
  await log(con, now, "receipt.signed", `${name} signed receipt ${doc.number}`, "document", s.document_id, `${name} (customer)`);
  return { ok: true, ...(await publicReceipt(con, token)) };
}
