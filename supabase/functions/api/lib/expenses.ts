// Company expenses. One can be tied to what the business tracks costs for (biz.LINK): a vehicle, a farm batch, a
// property. Staff record expenses as entries: one or several entered together (expense_groups), each line its own expense.

import { AppError, Db } from "./db.ts";
import type { Business } from "./biz.ts";
import { categories, log, PAYMENT_METHODS } from "./core.ts";
import { capitalize, dayField, get, isDict, money, naira, Now, sum, T, text, ts } from "./util.ts";

const FIELDS = ["spent_on", "category", "description", "amount", "paid_to", "method", "reference", "link_id"];

async function read(con: Db, biz: Business, body: any, now: Now) {
  const category = String(get(body, "category") || "").trim();
  if (!category) throw new AppError("Choose a category.");
  let linkId: any = get(body, "link_id") || null;
  if (T(linkId)) {
    if (!biz.LINK) throw new AppError("Expenses here aren't tied to anything.");
    const n = typeof linkId === "number" ? Math.trunc(linkId) : /^\s*[+-]?\d+\s*$/.test(String(linkId)) ? parseInt(String(linkId), 10) : NaN;
    if (Number.isNaN(n)) throw new AppError(`Choose a ${biz.LINK.one}, or leave it blank.`);
    linkId = n;
    if (!(await biz.linkExists(con, linkId))) throw new AppError(`That ${biz.LINK.one} is no longer on record.`);
  } else {
    linkId = null;
  }
  const method = get(body, "method") || null;
  if (method && !PAYMENT_METHODS.includes(method)) throw new AppError("Choose how it was paid.");
  return {
    spent_on: dayField(body, "spent_on", "date", now),
    category: category.slice(0, 40),
    description: text(body, "description", 200, "Describe the expense."),
    amount: money(get(body, "amount"), "Amount"),
    paid_to: text(body, "paid_to", 120),
    method,
    reference: text(body, "reference", 80),
    link_id: linkId,
  } as Record<string, any>;
}

export async function create(con: Db, now: Now, biz: Business, body: any) {
  const f = await read(con, biz, body, now);
  if (!(await categories(con)).includes(f.category)) {
    throw new AppError("Choose one of the expense categories (add more in Settings).");
  }
  const id = await con.insert(
    `INSERT INTO expenses (${FIELDS.join(", ")}, created_by, created_at, updated_at) VALUES (${[...FIELDS, 1, 2, 3].map(() => "?").join(", ")})`,
    ...FIELDS.map((k) => f[k]), con.actor, ts(now), ts(now),
  );
  await log(con, now, "expense.added", `Recorded ${f.category.toLowerCase()} expense of ${naira(f.amount)}: ${f.description}`, "expense", id);
  if (f.link_id) {
    await log(con, now, `${biz.LINK!.ref}.expense`, `${f.category}: ${f.description} (${naira(f.amount)})`, biz.LINK!.ref, f.link_id);
  }
  return { ok: true, id };
}

export async function update(con: Db, now: Now, biz: Business, id: number, body: any) {
  const old = await con.one("SELECT * FROM expenses WHERE id = ?", id);
  if (!old) throw new AppError("That expense isn't on record.", 404);
  const f = await read(con, biz, body, now);
  if (f.category !== old.category && !(await categories(con)).includes(f.category)) {
    throw new AppError("Choose one of the expense categories (add more in Settings).");
  }
  await con.run(`UPDATE expenses SET ${FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    ...FIELDS.map((k) => f[k]), ts(now), id);
  const note = old.amount !== f.amount ? ` (amount ${naira(old.amount)} → ${naira(f.amount)})` : "";
  await log(con, now, "expense.edited", `Edited expense: ${f.description}${note}`, "expense", id);
  return { ok: true };
}

export async function remove(con: Db, now: Now, id: number) {
  const old = await con.one("SELECT * FROM expenses WHERE id = ?", id);
  if (!old) throw new AppError("That expense isn't on record.", 404);
  await con.run("DELETE FROM expenses WHERE id = ?", id);
  await log(con, now, "expense.deleted", `Deleted ${old.category.toLowerCase()} expense of ${naira(old.amount)}: ${old.description}`,
    "expense", id);
  return { ok: true };
}

// ---------------------------------------------------------------- entries: several expenses recorded together

const MAX_LINES = 50;
const SHARED = ["spent_on", "method", "reference"];

/** "g12" is expense group 12, "e40" a single expense (40) recorded on its own. */
async function entry(con: Db, key: string): Promise<[Record<string, any> | null, Record<string, any>[]]> {
  const n = parseInt(key.slice(1), 10);
  let group: Record<string, any> | null = null;
  let lines: Record<string, any>[];
  if (key[0] === "g") {
    group = await con.one("SELECT * FROM expense_groups WHERE id = ?", n);
    lines = group ? await con.rows("SELECT * FROM expenses WHERE group_id = ? ORDER BY id", n) : [];
  } else {
    lines = await con.rows("SELECT * FROM expenses WHERE id = ? AND group_id IS NULL", n);
  }
  if (!lines.length) throw new AppError("Those expenses aren't on record any more.", 404);
  return [group, lines];
}

async function readEntry(con: Db, biz: Business, body: any, now: Now, allowedOld: string[] = []) {
  const lines = get(body, "lines");
  if (!Array.isArray(lines) || !lines.length) throw new AppError("Add at least one expense.");
  if (lines.length > MAX_LINES) throw new AppError(`Use ${MAX_LINES} expenses or fewer in one entry.`);
  const shared: Record<string, any> = {};
  for (const k of SHARED) shared[k] = get(body, k);
  const allowed = new Set([...(await categories(con)), ...allowedOld]);
  const out: Record<string, any>[] = [];
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    if (!isDict(line)) throw new AppError("Bad expense line.");
    let f: Record<string, any>;
    try {
      f = await read(con, biz, { ...line, ...shared }, now);
    } catch (e) {
      if (e instanceof AppError) throw new AppError(lines.length > 1 ? `Expense ${n}: ${e.message}` : e.message);
      throw e;
    }
    if (!allowed.has(f.category)) throw new AppError(`Expense ${n}: choose one of the expense categories (add more in Settings).`);
    f.id = get(line, "id");
    out.push(f);
  }
  return { lines: out, title: text(body, "title", 120) };
}

async function logEntry(con: Db, now: Now, verb: string, lines: Record<string, any>[], title: string | null, refId: number) {
  const total = sum(lines.map((f) => f.amount));
  const what = title || (lines.length === 1 ? lines[0].description : `${lines.length} expenses`);
  await log(con, now, `expense.${verb}`, `${capitalize(verb)} expenses: ${what} (${lines.length} ` +
    `${lines.length === 1 ? "line" : "lines"}, ${naira(total)})`, "expense", refId);
}

async function insertLine(con: Db, now: Now, biz: Business, f: Record<string, any>, groupId: number | null) {
  const id = await con.insert(
    `INSERT INTO expenses (group_id, ${FIELDS.join(", ")}, created_by, created_at, updated_at) ` +
      `VALUES (${[0, ...FIELDS, 1, 2, 3].map(() => "?").join(", ")})`,
    groupId, ...FIELDS.map((k) => f[k]), con.actor, ts(now), ts(now),
  );
  if (f.link_id) {
    await log(con, now, `${biz.LINK!.ref}.expense`, `${f.category}: ${f.description} (${naira(f.amount)})`, biz.LINK!.ref, f.link_id);
  }
  return id;
}

export async function createEntry(con: Db, now: Now, biz: Business, body: any) {
  const { lines, title } = await readEntry(con, biz, body, now);
  let groupId: number | null = null;
  if (lines.length > 1 || title) {
    groupId = await con.insert("INSERT INTO expense_groups (title, created_by, created_at, updated_at) VALUES (?,?,?,?)",
      title, con.actor, ts(now), ts(now));
  }
  const ids: number[] = [];
  for (const f of lines) ids.push(await insertLine(con, now, biz, f, groupId));
  await logEntry(con, now, "recorded", lines, title, ids[0]);
  return { ok: true, key: groupId ? `g${groupId}` : `e${ids[0]}`, count: ids.length, total: sum(lines.map((f) => f.amount)) };
}

export async function updateEntry(con: Db, now: Now, biz: Business, key: string, body: any) {
  const [group, old] = await entry(con, key);
  const { lines, title } = await readEntry(con, biz, body, now, old.map((x) => x.category));
  const byId = new Map(old.map((x) => [x.id, x]));
  let groupId: number | null = group ? group.id : null;
  if (group) {
    await con.run("UPDATE expense_groups SET title = ?, updated_at = ? WHERE id = ?", title, ts(now), groupId);
  } else if (lines.length > 1 || title) {
    groupId = await con.insert("INSERT INTO expense_groups (title, created_by, created_at, updated_at) VALUES (?,?,?,?)",
      title, old[0].created_by, old[0].created_at, ts(now));
  }
  const kept = new Set<number>();
  for (const f of lines) {
    let lineId: number | null = null;
    if (T(f.id)) {
      const n = typeof f.id === "number" ? Math.trunc(f.id) : /^\s*[+-]?\d+\s*$/.test(String(f.id)) ? parseInt(String(f.id), 10) : NaN;
      lineId = Number.isNaN(n) ? null : n;
    }
    if (lineId !== null && byId.has(lineId)) {
      kept.add(lineId);
      await con.run(`UPDATE expenses SET group_id = ?, ${FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
        groupId, ...FIELDS.map((k) => f[k]), ts(now), lineId);
    } else {
      await insertLine(con, now, biz, f, groupId);
    }
  }
  for (const x of old) if (!kept.has(x.id)) await con.run("DELETE FROM expenses WHERE id = ?", x.id);
  await logEntry(con, now, "edited", lines, title, old[0].id);
  return { ok: true };
}

export async function removeEntry(con: Db, now: Now, key: string) {
  const [group, old] = await entry(con, key);
  await con.run(`DELETE FROM expenses WHERE id IN (${old.map(() => "?").join(", ")})`, ...old.map((x) => x.id));
  if (group) await con.run("DELETE FROM expense_groups WHERE id = ?", group.id);
  const total = sum(old.map((x) => x.amount));
  const what = (group && group.title) || (old.length === 1 ? old[0].description : `${old.length} expenses`);
  await log(con, now, "expense.deleted", `Deleted expenses: ${what} (${naira(total)})`, "expense", old[0].id);
  return { ok: true };
}

export async function expenseList(con: Db, biz: Business) {
  const out = await con.rows("SELECT * FROM expenses ORDER BY spent_on DESC, id DESC");
  const links = biz.LINK ? await biz.linkOptions(con) : [];
  const names = new Map(links.map((x: any) => [x.id, x.label]));
  for (const e of out) e.link = e.link_id ? names.get(e.link_id) ?? null : null;
  const groups: Record<string, any> = {};
  for (const g of await con.rows("SELECT id, title FROM expense_groups")) groups[g.id] = g.title;
  return { expenses: out, groups, categories: await categories(con), methods: PAYMENT_METHODS, link: biz.LINK, links };
}
