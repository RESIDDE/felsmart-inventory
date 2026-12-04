// Staff sign-in (email + password), sessions and staff accounts. Passwords are PBKDF2-SHA256, the same format the
// Python server wrote, so existing accounts keep working.
//
// Anyone can create an account on the sign-in page (no email is sent or checked), but it waits as "pending" until
// someone already using the ERP approves it in Settings → Staff. Only the very first real account goes straight in.

import { AppError, Db } from "./db.ts";
import { log } from "./core.ts";
import { EMAIL_RE, get, Now, ts } from "./util.ts";

const ITERATIONS = 200_000;
const MIN_PASSWORD = 8;
export const SESSION_HOURS = 12;

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) => new Uint8Array((s.match(/../g) || []).map((h) => parseInt(h, 16)));

async function pbkdf2(secret: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashSecret(secret: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2_sha256$${ITERATIONS}$${hex(salt)}$${await pbkdf2(secret, salt, ITERATIONS)}`;
}

export async function checkSecret(secret: string, stored: string) {
  try {
    const [, iterations, salt, digest] = stored.split("$");
    const test = await pbkdf2(secret, fromHex(salt), parseInt(iterations, 10));
    if (test.length !== digest.length) return false;
    let diff = 0;
    for (let i = 0; i < test.length; i++) diff |= test.charCodeAt(i) ^ digest.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- lockout after repeated failures (per server instance)

const MAX_FAILURES = 5;
const LOCK_MS = 10 * 60 * 1000;
const failures = new Map<string, [number, number]>();

function checkLocked(key: string) {
  const [count, first] = failures.get(key) || [0, 0];
  if (count >= MAX_FAILURES && Date.now() - first < LOCK_MS) throw new AppError("Too many wrong attempts. Try again in 10 minutes.", 429);
  if (Date.now() - first >= LOCK_MS) failures.delete(key);
}

function recordFailure(key: string) {
  const [count, first] = failures.get(key) || [0, Date.now()];
  failures.set(key, [count + 1, first]);
}

// ---------------------------------------------------------------- sessions

async function tokenHash(token: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function createSession(con: Db, userId: number, now: Now) {
  const token = newToken();
  const expires = new Now(new Date(now.d.getTime() + SESSION_HOURS * 3600 * 1000));
  await con.run("DELETE FROM auth_sessions WHERE expires_at < ?", ts(now));
  await con.run("INSERT INTO auth_sessions (token_hash, kind, user_id, created_at, expires_at) VALUES (?,?,?,?,?)",
    await tokenHash(token), "staff", userId, ts(now), ts(expires));
  return token;
}

export async function sessionUser(con: Db, token: string | null, now: Now): Promise<number | null> {
  if (!token) return null;
  // only an approved account's sessions count (a session never outlives its account's approval)
  const r = await con.one(`SELECT s.user_id FROM auth_sessions s JOIN staff u ON u.id = s.user_id AND u.status = 'active'
    WHERE s.token_hash = ? AND s.kind = 'staff' AND s.expires_at > ?`, await tokenHash(token), ts(now));
  return r ? r.user_id : null;
}

export async function endSession(con: Db, token: string | null) {
  if (token) await con.run("DELETE FROM auth_sessions WHERE token_hash = ?", await tokenHash(token));
}

export async function staffLogin(con: Db, email: any, password: any, client: string) {
  const e = String(email || "").trim().toLowerCase();
  if (!e || !password) throw new AppError("Enter your email and password.");
  const key = `${e}|${client}`;
  checkLocked(key);
  const staff = await con.one("SELECT id, password_hash, status FROM staff WHERE email = ?", e);
  if (!staff || !(await checkSecret(String(password), staff.password_hash))) {
    recordFailure(key);
    throw new AppError("That email and password don't match.", 401);
  }
  failures.delete(key);
  if (staff.status !== "active") throw new AppError(PENDING, 403);
  return staff.id as number;
}

// ---------------------------------------------------------------- staff accounts

export const PENDING = "Your account is waiting to be approved. Ask someone who already uses the ERP to approve it in Settings → Staff accounts, then sign in.";

export const staffList = (con: Db) =>
  con.rows("SELECT id, name, email, status, created_at, approved_by, approved_at FROM staff ORDER BY status = 'pending' DESC, id");

function checkPassword(password: any) {
  if (String(password || "").length < MIN_PASSWORD) throw new AppError(`Use a password of at least ${MIN_PASSWORD} characters.`);
}

function accountFields(body: any, whose: "your" | "their") {
  const name = String(get(body, "name") || "").trim().slice(0, 80);
  const email = String(get(body, "email") || "").trim().toLowerCase().slice(0, 120);
  const password = get(body, "password") || "";
  if (!name) throw new AppError(`Enter ${whose} name.`);
  if (!EMAIL_RE.test(email)) throw new AppError("Enter a valid email address.");
  checkPassword(password);
  return { name, email, password: String(password) };
}

/** Staff adding someone in Settings: approved at once. */
export async function addStaff(con: Db, now: Now, body: any) {
  const { name, email, password } = accountFields(body, "their");
  if (await con.one("SELECT 1 FROM staff WHERE email = ?", email)) throw new AppError("Someone already signs in with that email.");
  const id = await con.insert(`INSERT INTO staff (name, email, password_hash, created_at, status, approved_by, approved_at)
    VALUES (?,?,?,?,'active',?,?)`, name, email, await hashSecret(password), ts(now), con.actor, ts(now));
  await log(con, now, "staff.added", `Added staff account for ${name} (${email})`, "staff", id);
  return { ok: true, staff: await staffList(con) };
}

// accounts made on the sign-in page, per address, per server instance: enough for an office, not for a flood
const SIGNUPS_PER_HOUR = 5;
const signups = new Map<string, number[]>();

/**
 * Someone creating their own account on the sign-in page. `first`: nobody can sign in yet (no approved account
 * with a private password), so this account is approved at once and signed in; otherwise it waits for approval.
 */
export async function signUp(con: Db, now: Now, body: any, client: string, first: boolean) {
  const recent = (signups.get(client) || []).filter((t) => Date.now() - t < 3600_000);
  if (recent.length >= SIGNUPS_PER_HOUR) throw new AppError("Too many new accounts from here. Try again in an hour.", 429);
  const { name, email, password } = accountFields(body, "your");
  if (await con.one("SELECT 1 FROM staff WHERE email = ?", email)) {
    throw new AppError("There's already an account with that email. Sign in instead.", 409);
  }
  recent.push(Date.now());
  signups.set(client, recent);
  const id = await con.insert(`INSERT INTO staff (name, email, password_hash, created_at, status, approved_by, approved_at)
    VALUES (?,?,?,?,?,?,?)`, name, email, await hashSecret(password), ts(now), first ? "active" : "pending",
    first ? "First account" : null, first ? ts(now) : null);
  await log(con, now, "staff.signup", first ? `${name} (${email}) created the first account`
    : `${name} (${email}) asked for an account`, "staff", id, name);
  return { id, approved: first };
}

export async function approveStaff(con: Db, now: Now, staffId: number) {
  const row = await con.one("SELECT name, email, status FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That account no longer exists.", 404);
  if (row.status !== "active") {
    await con.run("UPDATE staff SET status = 'active', approved_by = ?, approved_at = ? WHERE id = ?", con.actor, ts(now), staffId);
    await log(con, now, "staff.approved", `Approved the account of ${row.name} (${row.email})`, "staff", staffId);
  }
  return { ok: true, staff: await staffList(con) };
}

export async function removeStaff(con: Db, now: Now, staffId: number, me: number | null) {
  if (staffId === me) throw new AppError("You can't remove your own account.");
  const row = await con.one("SELECT name, email, status FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That staff account no longer exists.", 404);
  const pending = row.status !== "active";
  if (!pending && (await con.scalar("SELECT COUNT(*) FROM staff WHERE status = 'active'")) <= 1) {
    throw new AppError("Keep at least one staff account.");
  }
  await con.run("DELETE FROM auth_sessions WHERE kind = 'staff' AND user_id = ?", staffId);
  await con.run("DELETE FROM staff WHERE id = ?", staffId);
  await log(con, now, pending ? "staff.declined" : "staff.removed",
    `${pending ? "Turned down the account request of" : "Removed staff account for"} ${row.name} (${row.email})`, "staff", staffId);
  return { ok: true, staff: await staffList(con) };
}

export async function changePassword(con: Db, now: Now, staffId: number, body: any, token: string | null) {
  const row = await con.one("SELECT password_hash FROM staff WHERE id = ?", staffId);
  if (!(await checkSecret(String(get(body, "current") || ""), row!.password_hash))) throw new AppError("Your current password isn't right.");
  const updated = get(body, "new") || "";
  checkPassword(updated);
  await con.run("UPDATE staff SET password_hash = ? WHERE id = ?", await hashSecret(String(updated)), staffId);
  // sign out everywhere else; this browser stays signed in
  await con.run("DELETE FROM auth_sessions WHERE kind = 'staff' AND user_id = ? AND token_hash != ?", staffId, await tokenHash(token || ""));
  await log(con, now, "staff.password", "Changed their password", "staff", staffId);
  return { ok: true };
}
