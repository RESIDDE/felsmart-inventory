// Staff sign-in (username or email + password), sessions and staff accounts. Passwords are PBKDF2-SHA256, the same
// format the Python server wrote, so existing accounts keep working.
//
// Only an admin makes accounts (Settings → Staff accounts): they choose the username and password, what the person may
// do (lib/access.ts), and can reset the password or block the account. Nobody can make their own account.

import { AppError, Db } from "./db.ts";
import { log } from "./core.ts";
import { cleanPermissions, PAGES, parsePermissions, PRESETS } from "./access.ts";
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
  // only an approved account that isn't blocked: blocking someone signs them out at once
  const r = await con.one(`SELECT s.user_id FROM auth_sessions s JOIN staff u ON u.id = s.user_id AND u.status = 'active' AND NOT u.blocked
    WHERE s.token_hash = ? AND s.kind = 'staff' AND s.expires_at > ?`, await tokenHash(token), ts(now));
  return r ? r.user_id : null;
}

export async function endSession(con: Db, token: string | null) {
  if (token) await con.run("DELETE FROM auth_sessions WHERE token_hash = ?", await tokenHash(token));
}

/** Sign in with a username or an email address. Returns the account's id, or throws with what went wrong. */
export async function staffLogin(con: Db, login: any, password: any, client: string) {
  const who = String(login || "").trim().toLowerCase();
  if (!who || !password) throw new AppError("Enter your username and password.");
  const key = `${who}|${client}`;
  checkLocked(key);
  const staff = await con.one("SELECT id, password_hash, status, blocked FROM staff WHERE username = ? OR email = ? ORDER BY id LIMIT 1", who, who);
  if (!staff || !(await checkSecret(String(password), staff.password_hash))) {
    recordFailure(key);
    throw new AppError("That username and password don't match.", 401);
  }
  failures.delete(key);
  if (staff.blocked) throw new AppError(BLOCKED, 403);
  if (staff.status !== "active") throw new AppError(PENDING, 403);
  return staff.id as number;
}

// ---------------------------------------------------------------- staff accounts

export const PENDING = "Your account is waiting to be approved. Ask the admin to approve it in Settings → Staff accounts, then sign in.";
export const BLOCKED = "Your account has been blocked. Ask the admin if you think that's a mistake.";

/** The signed-in person: who they are and what they may do. */
export async function me(con: Db, id: number) {
  const r = await con.one("SELECT id, name, email, username, is_admin, role, permissions FROM staff WHERE id = ?", id);
  if (!r) return null;
  return { id: r.id as number, name: r.name as string, email: r.email as string | null, username: r.username as string | null,
    is_admin: !!r.is_admin, role: r.role as string | null, permissions: parsePermissions(r.permissions) };
}

export async function staffList(con: Db) {
  const rows = await con.rows(`SELECT id, name, email, username, status, blocked, is_admin, role, permissions, created_at,
    approved_by, approved_at FROM staff ORDER BY status = 'pending' DESC, is_admin DESC, lower(name), id`);
  for (const r of rows) {
    r.permissions = parsePermissions(r.permissions);
    r.is_admin = !!r.is_admin;
    r.blocked = !!r.blocked;
    // when they were last seen signing in
    r.last_signin = await con.scalar("SELECT max(at) FROM audit WHERE staff_id = ? AND action = 'staff.signin'", r.id);
  }
  return rows;
}

function checkPassword(password: any) {
  if (String(password || "").length < MIN_PASSWORD) throw new AppError(`Use a password of at least ${MIN_PASSWORD} characters.`);
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** Name, username, email (optional) and access from the admin's form; checks the username and email are free. */
async function staffFields(con: Db, body: any, id: number | null) {
  const name = String(get(body, "name") || "").trim().slice(0, 80);
  const username = String(get(body, "username") || "").trim().toLowerCase();
  const email = String(get(body, "email") || "").trim().toLowerCase().slice(0, 120) || null;
  if (!name) throw new AppError("Enter their name.");
  if (!USERNAME_RE.test(username)) {
    throw new AppError("Username: 3 to 30 letters or numbers (dots, dashes and underscores allowed), no spaces.");
  }
  if (email && !EMAIL_RE.test(email)) throw new AppError("Enter a valid email address, or leave it empty.");
  if (await con.one("SELECT 1 FROM staff WHERE (username = ? OR email = ?) AND id IS DISTINCT FROM ?", username, username, id)) {
    throw new AppError("Someone already signs in with that username. Choose another.");
  }
  if (email && await con.one("SELECT 1 FROM staff WHERE (email = ? OR username = ?) AND id IS DISTINCT FROM ?", email, email, id)) {
    throw new AppError("Someone already signs in with that email.");
  }
  const isAdmin = !!get(body, "is_admin");
  const role = isAdmin ? "Admin" : String(get(body, "role") || "").trim().slice(0, 40) || "Custom";
  const permissions = isAdmin ? {} : cleanPermissions(get(body, "permissions"));
  if (!isAdmin && !Object.keys(permissions).length) throw new AppError("Give them access to at least one page of one business.");
  return { name, username, email, isAdmin, role, permissions };
}

const describe = (f: { name: string; username: string }) => `${f.name} (${f.username})`;

/** The admin making a staff account: they set the password and pass it on privately. */
export async function addStaff(con: Db, now: Now, body: any) {
  const f = await staffFields(con, body, null);
  const password = get(body, "password") || "";
  checkPassword(password);
  const id = await con.insert(`INSERT INTO staff (name, email, username, password_hash, created_at, status, approved_by, approved_at,
    is_admin, role, permissions) VALUES (?,?,?,?,?,'active',?,?,?,?,?)`, f.name, f.email, f.username, await hashSecret(String(password)),
    ts(now), con.actor, ts(now), f.isAdmin, f.role, JSON.stringify(f.permissions));
  await log(con, now, "staff.added", `Created a staff login for ${describe(f)}: ${f.isAdmin ? "admin" : f.role}`, "staff", id);
  return { ok: true, staff: await staffList(con) };
}

const adminCount = (con: Db) => con.scalar("SELECT COUNT(*) FROM staff WHERE is_admin AND NOT blocked AND status = 'active'").then(Number);

/** The admin changing someone's name, username, email or access. */
export async function updateStaff(con: Db, now: Now, staffId: number, body: any, me: number) {
  const row = await con.one("SELECT name, is_admin, role, permissions FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That staff account no longer exists.", 404);
  const f = await staffFields(con, body, staffId);
  if (row.is_admin && !f.isAdmin) {
    if (staffId === me) throw new AppError("You can't take admin away from your own account.");
    if ((await adminCount(con)) <= 1) throw new AppError("Keep at least one admin.");
  }
  await con.run("UPDATE staff SET name = ?, username = ?, email = ?, is_admin = ?, role = ?, permissions = ? WHERE id = ?",
    f.name, f.username, f.email, f.isAdmin, f.role, JSON.stringify(f.permissions), staffId);
  const access = f.isAdmin ? "admin (everything)" : `${f.role}: ${Object.entries(f.permissions)
    .map(([b, pages]) => `${b} (${Object.keys(pages).length} pages)`).join(", ")}`;
  await log(con, now, "staff.access", `Changed the login of ${describe(f)}. Access: ${access}`, "staff", staffId);
  return { ok: true, staff: await staffList(con) };
}

/** The admin setting a new password for someone. It signs them out everywhere. */
export async function resetPassword(con: Db, now: Now, staffId: number, body: any) {
  const row = await con.one("SELECT name, username FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That staff account no longer exists.", 404);
  const password = get(body, "password") || "";
  checkPassword(password);
  await con.run("UPDATE staff SET password_hash = ? WHERE id = ?", await hashSecret(String(password)), staffId);
  await con.run("DELETE FROM auth_sessions WHERE kind = 'staff' AND user_id = ?", staffId);
  await log(con, now, "staff.password_reset", `Reset the password of ${row.name}${row.username ? ` (${row.username})` : ""}`, "staff", staffId);
  return { ok: true, staff: await staffList(con) };
}

/** Block or unblock a login. Blocking signs them out at once. Admins can't be blocked (take admin away first). */
export async function setBlocked(con: Db, now: Now, staffId: number, body: any, me: number) {
  const row = await con.one("SELECT name, username, is_admin FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That staff account no longer exists.", 404);
  const blocked = !!get(body, "blocked");
  if (blocked && staffId === me) throw new AppError("You can't block your own account.");
  if (blocked && row.is_admin) throw new AppError("An admin can't be blocked. Change their access to a staff role first.");
  await con.run("UPDATE staff SET blocked = ? WHERE id = ?", blocked, staffId);
  if (blocked) await con.run("DELETE FROM auth_sessions WHERE kind = 'staff' AND user_id = ?", staffId);
  await log(con, now, blocked ? "staff.blocked" : "staff.unblocked",
    `${blocked ? "Blocked" : "Unblocked"} the login of ${row.name}${row.username ? ` (${row.username})` : ""}`, "staff", staffId);
  return { ok: true, staff: await staffList(con) };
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
  const row = await con.one("SELECT name, email, username, status, is_admin FROM staff WHERE id = ?", staffId);
  if (!row) throw new AppError("That staff account no longer exists.", 404);
  if (row.is_admin && (await adminCount(con)) <= 1) throw new AppError("Keep at least one admin.");
  await con.run("DELETE FROM auth_sessions WHERE kind = 'staff' AND user_id = ?", staffId);
  await con.run("DELETE FROM staff WHERE id = ?", staffId);
  await log(con, now, "staff.removed", `Removed the login of ${row.name} (${row.username || row.email})`, "staff", staffId);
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
  await log(con, now, "staff.password", "Changed their own password", "staff", staffId);
  return { ok: true };
}

/** For the admin's access form: every business's pages and actions, and each preset filled in for every business. */
export const accessOptions = () => ({
  pages: PAGES,
  presets: Object.entries(PRESETS).map(([key, p]) => ({ key, label: p.label, hint: p.hint,
    access: Object.fromEntries(Object.keys(PAGES).map((b) => [b, p.pages(b)])) })),
});
