// The JSON API. Every route says who may call it: anyone, or signed-in staff.
//
//     /api/...             the group: sign-in, staff accounts, which businesses there are
//     /api/<business>/...  one business: its sales, proformas, expenses, archive and settings (shared code below),
//                          plus that business's own pages (the routes in biz/<business>.ts)
//
// makeHandler() turns a postgres.js connection into a fetch-style handler (Request → Response), so the same code runs
// as the Supabase Edge Function (index.ts) and under Node for testing.

import { AppError, Db, makeShared } from "./db.ts";
import type { Business } from "./biz.ts";
import { PUBLIC, Routes, STAFF, type Ctx } from "./routes.ts";
import * as core from "./core.ts";
import * as customers from "./customers.ts";
import * as expenses from "./expenses.ts";
import * as sales from "./sales.ts";
import * as receipts from "./receipts.ts";
import { overview } from "./dashboard.ts";
import * as auth from "./auth.ts";
import * as access from "./access.ts";
import { day, get, Now, ts } from "./util.ts";
import { felsmart } from "./biz/felsmart.ts";
import { sunny } from "./biz/sunny.ts";
import { agro } from "./biz/agro.ts";
import { properties } from "./biz/properties.ts";

const BIZ: Record<string, Business> = { felsmart, sunny, agro, properties };
const GROUP_SCHEMA = "felsmart_group";
const CORE_TABLES = ["activity", "receipt_shares", "documents", "expenses", "expense_groups", "proforma_items", "proformas", "payments", "payment_plan",
  "sale_items", "sales", "customers", "counters"];
const MAX_BODY = 600_000;   // a logo upload is the largest thing staff send
// Routes that wait on another service (reading a VIN photo): who's asking is checked in a short transaction, then the
// work runs outside it, so the business isn't locked and no database connection is held while it waits.
const OUTSIDE = /^\/api\/[a-z]+\/vehicles\/scan-vin$/;
class Outside {
  ctx: Ctx;
  constructor(ctx: Ctx) { this.ctx = ctx; }
}

// The sample account the ERP started with. Its password is published (README), so it can't be used to sign in.
const DEMO_ADMIN_EMAIL = "admin@felsmart.com";
const DEMO_ADMIN_PASSWORD = "felsmart2026";

export interface Options {
  /** Open sign-in: no email or password, pressing Sign in goes straight in as the first staff account. */
  openSignin: boolean;
  /** Who may call the API from a browser ("*" or a list of site origins). */
  allowOrigins: string[] | "*";
}

const GROUP = new Routes();    // /api/...
const SHARED = new Routes();   // /api/<business>/... for every business
const BIZ_PATH = new RegExp("^/api/(" + Object.keys(BIZ).join("|") + ")(/.*)$");

function find(method: string, path: string) {
  const m = path.match(BIZ_PATH);
  if (m) {
    const [, key, rest] = m;
    const found = SHARED.find(method, rest) || BIZ[key].routes.find(method, rest);
    return found ? { key, who: found[0], fn: found[1], match: found[2] } : null;
  }
  const found = GROUP.find(method, path);
  return found ? { key: null, who: found[0], fn: found[1], match: found[2] } : null;
}

const isDemo = async (con: Db) => (await core.getSetting(con, "demo")) === "1";

// ---------------------------------------------------------------- the group: sign-in and staff

let OPTIONS: Options = { openSignin: false, allowOrigins: "*" };

// What the sign-in page needs to know: whether sign-in is open (no password). Only an admin makes accounts.
GROUP.get("/api/demo-account", () => ({ open: OPTIONS.openSignin, enabled: false, email: null, password: null }), PUBLIC);

async function startSession(c: Ctx, staffId: number) {
  const token = await auth.createSession(c.group, staffId, c.now);
  c.me = await auth.me(c.group, staffId);
  const name = c.me!.name;
  await core.log(c.group, c.now, "staff.signin", `${name} signed in`, "staff", staffId, name);
  c.out.token = token;
  return token;
}

GROUP.post("/api/login", async (c) => {
  let staffId: number;
  const login = String(get(c.body, "login") || get(c.body, "email") || "").trim().toLowerCase();
  if (OPTIONS.openSignin && !login) {
    // open sign-in: the first approved account
    staffId = await c.group.scalar("SELECT id FROM staff WHERE status = 'active' AND NOT blocked ORDER BY is_admin DESC, id LIMIT 1");
    if (!staffId) throw new AppError("There are no staff accounts yet.", 401);
  } else {
    if (!OPTIONS.openSignin && login === DEMO_ADMIN_EMAIL && String(get(c.body, "password") || "") === DEMO_ADMIN_PASSWORD) {
      throw new AppError("The sample account's password is public, so it can't be used. Ask the admin for your login.", 403);
    }
    staffId = await auth.staffLogin(c.group, login, get(c.body, "password"), c.client);
  }
  return { ok: true, token: await startSession(c, staffId) };
}, PUBLIC);

GROUP.post("/api/logout", async (c) => {
  const id = await auth.sessionUser(c.group, c.token, c.now);
  if (id) {
    c.me = await auth.me(c.group, id);
    await core.log(c.group, c.now, "staff.signout", `${c.me!.name} signed out`, "staff", id, c.me!.name);
  }
  await auth.endSession(c.group, c.token);
  c.out.token = null;
  return { ok: true };
}, PUBLIC);

GROUP.get("/api/me", (c) => {
  const me = c.me!;
  // only the businesses they may open (an admin: all of them)
  const businesses = Object.entries(core.BUSINESSES).filter(([key]) => me.is_admin || me.permissions[key]).map(([key, v]) => ({ key, ...v }));
  return { ...me, businesses };
});

// Everyone signed in: their own password, and telling the audit log what happened in the browser (print, download…)
const SELF = new Set(["/api/me", "/api/logout", "/api/account/password", "/api/audit/event"]);
GROUP.post("/api/account/password", (c) => auth.changePassword(c.group, c.now, c.userId!, c.body, c.token));

const CLIENT_EVENTS: Record<string, string> = {
  print: "Printed", download: "Downloaded", copy_link: "Copied the signing link of", whatsapp: "Sent on WhatsApp the signing link of",
  share: "Shared",
};
GROUP.post("/api/audit/event", async (c) => {
  const kind = String(get(c.body, "kind") || "");
  if (!CLIENT_EVENTS[kind]) throw new AppError("Unknown event.");
  const what = String(get(c.body, "what") || "a page").replace(/\s+/g, " ").trim().slice(0, 160);
  const biz = String(get(c.body, "business") || "");
  const refType = String(get(c.body, "ref_type") || "").slice(0, 30) || null;
  const refId = parseInt(String(get(c.body, "ref_id") || ""), 10) || null;
  c.audit.push({ schema: BIZ[biz] ? biz : GROUP_SCHEMA, actor: c.me!.name, action: `client.${kind}`,
    summary: `${CLIENT_EVENTS[kind]} ${what}`, refType, refId });
  return { ok: true };
});

// Admins only (see the check in makeHandler): staff logins and the audit log
GROUP.get("/api/staff", async (c) => ({ staff: await auth.staffList(c.group), ...auth.accessOptions() }));
GROUP.post("/api/staff", (c) => auth.addStaff(c.group, c.now, c.body));
GROUP.post("/api/staff/(\\d+)", (c) => auth.updateStaff(c.group, c.now, c.arg(1), c.body, c.userId!));
GROUP.post("/api/staff/(\\d+)/password", (c) => auth.resetPassword(c.group, c.now, c.arg(1), c.body));
GROUP.post("/api/staff/(\\d+)/block", (c) => auth.setBlocked(c.group, c.now, c.arg(1), c.body, c.userId!));
GROUP.post("/api/staff/(\\d+)/approve", (c) => auth.approveStaff(c.group, c.now, c.arg(1)));
GROUP.post("/api/staff/(\\d+)/delete", (c) => auth.removeStaff(c.group, c.now, c.arg(1), c.userId));

GROUP.get("/api/audit", async (c) => {
  const where: string[] = [];
  const args: any[] = [];
  const q = c.query;
  if (q.staff) { where.push(q.staff === "public" ? "staff_id IS NULL" : "staff_id = ?"); if (q.staff !== "public") args.push(parseInt(q.staff, 10) || 0); }
  if (q.business) { where.push(q.business === "group" ? "business IS NULL" : "business = ?"); if (q.business !== "group") args.push(q.business); }
  if (q.action) { where.push("action LIKE ?"); args.push(q.action.replace(/[%_]/g, "") + "%"); }
  if (q.from) { where.push("at >= ?"); args.push(q.from); }
  if (q.to) { where.push("at < ?"); args.push(q.to + " 99"); }
  if (q.q) { where.push("(summary ILIKE ? OR staff_name ILIKE ?)"); const t = `%${q.q.replace(/[%_]/g, "")}%`; args.push(t, t); }
  const before = parseInt(q.before || "", 10);
  if (before) { where.push("id < ?"); args.push(before); }
  const limit = 200;
  const rows = await c.group.rows(`SELECT id, at, staff_id, staff_name, business, action, summary, ref_type, ref_id, client FROM audit
    ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ${limit + 1}`, ...args);
  return {
    rows: rows.slice(0, limit), more: rows.length > limit,
    staff: await c.group.rows("SELECT id, name, username FROM staff ORDER BY lower(name)"),
  };
});

// ---------------------------------------------------------------- every business

SHARED.get("/badges", async (c) => {
  const today = day(c.now);
  return {
    overdue: await sales.overdueCount(c.con, c.now),
    proformas: await c.con.scalar("SELECT COUNT(*) FROM proformas WHERE status = 'open' AND valid_until >= ?", today),
    ...(await c.biz.counts(c.con, c.now)),
  };
});

// sales, invoices and receipts
SHARED.get("/form-options", (c) => sales.formOptions(c.con, c.biz));
SHARED.get("/sales", (c) => sales.saleList(c.con, c.now));
SHARED.post("/sales", (c) => sales.createSale(c.con, c.now, c.biz, c.body));
SHARED.post("/sales/(\\d+)/payments", (c) => sales.recordPayment(c.con, c.now, c.arg(1), c.body));
SHARED.post("/sales/(\\d+)/edit", (c) => sales.editSale(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/sales/(\\d+)/void", (c) => sales.voidSale(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/payments/(\\d+)/void", (c) => sales.voidPayment(c.con, c.now, c.arg(1), c.body));

// proformas
SHARED.get("/proformas", (c) => sales.proformaList(c.con, c.now, c.biz));
SHARED.post("/proformas", (c) => sales.createProforma(c.con, c.now, c.biz, c.body));
SHARED.post("/proformas/(\\d+)/convert", (c) => sales.convertProforma(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/proformas/(\\d+)/edit", (c) => sales.editProforma(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/proformas/(\\d+)/void", (c) => sales.voidProforma(c.con, c.now, c.arg(1), c.body));

// customers
SHARED.get("/customers", (c) => customers.customerList(c.con, c.now));
SHARED.get("/customers/(\\d+)", (c) => customers.customerDetail(c.con, c.now, c.arg(1)));
SHARED.post("/customers", (c) => customers.create(c.con, c.now, c.body));
SHARED.post("/customers/(\\d+)", (c) => customers.update(c.con, c.now, c.arg(1), c.body));
// share with another business in the group: it gets its own copy (needs leave to add customers there too)
SHARED.post("/customers/(\\d+)/share", (c) => customers.share(c.con, c.now, c.arg(1), c.body,
  (to) => !!c.me && (c.me.is_admin || access.allowed(c.me.permissions, to, access.need(to, "POST", "/customers")))));
SHARED.post("/customers/(\\d+)/delete", (c) => customers.remove(c.con, c.now, c.arg(1)));

// dashboard and company expenses
SHARED.get("/dashboard", (c) => overview(c.con, c.now, c.biz));
SHARED.get("/expenses", (c) => expenses.expenseList(c.con, c.biz));
SHARED.post("/expenses", (c) => expenses.create(c.con, c.now, c.biz, c.body));
SHARED.post("/expenses/(\\d+)", (c) => expenses.update(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/expense-entries", (c) => expenses.createEntry(c.con, c.now, c.biz, c.body));
SHARED.post("/expense-entries/([ge]\\d+)", (c) => expenses.updateEntry(c.con, c.now, c.biz, c.match[1], c.body));
SHARED.post("/expense-entries/([ge]\\d+)/delete", (c) => expenses.removeEntry(c.con, c.now, c.match[1]));
SHARED.post("/expenses/(\\d+)/delete", (c) => expenses.remove(c.con, c.now, c.arg(1)));

// archive
SHARED.get("/documents", (c) => core.archiveList(c.con));
SHARED.get("/documents/(\\d+)", async (c) => {
  const doc = await core.getDocument(c.con, c.arg(1));
  return doc.kind === "receipt" ? { ...doc, share: await receipts.shareFor(c.con, doc.id) } : doc;
});

// receipts sent to the customer to sign: staff make the link, the customer opens it without signing in
// what prints on a document besides what was issued: stamp, company signature, bank details
SHARED.post("/documents/(\\d+)/show", (c) => core.setShow(c.con, c.now, c.arg(1), c.body));
SHARED.post("/documents/(\\d+)/share", (c) => receipts.share(c.con, c.now, c.arg(1)));
SHARED.post("/documents/(\\d+)/share/download", (c) => receipts.setDownload(c.con, c.now, c.arg(1), c.body));
SHARED.post("/documents/(\\d+)/share/new-link", (c) => receipts.newLink(c.con, c.now, c.arg(1)));
SHARED.get(`/public/receipts/${receipts.TOKEN}`, (c) => receipts.publicReceipt(c.con, c.match[1]), PUBLIC);
SHARED.post(`/public/receipts/${receipts.TOKEN}/sign`, (c) => receipts.sign(c.con, c.now, c.match[1], c.body, c.client), PUBLIC);

// settings
SHARED.get("/settings", async (c) => ({
  company: await core.company(c.con), bank_accounts: await core.bankAccounts(c.con),
  doc_kinds: core.DOC_KINDS, documents: await core.documentSettings(c.con),
  categories: await core.categories(c.con), logo: await core.logo(c.con), signature: await core.companySignature(c.con),
  demo: await isDemo(c.con),
}));
SHARED.post("/settings/company", (c) => core.updateCompany(c.con, c.now, c.body));
SHARED.post("/settings/bank-accounts", (c) => core.updateBankAccounts(c.con, c.now, c.body));
SHARED.post("/settings/documents", (c) => core.updateDocuments(c.con, c.now, c.body));
SHARED.post("/settings/categories", (c) => core.updateCategories(c.con, c.now, c.body));
SHARED.post("/settings/logo", (c) => core.updateLogo(c.con, c.now, c.body));
SHARED.post("/settings/signature", (c) => core.updateSignature(c.con, c.now, c.body));

/** Delete this business's records and start empty. Its settings and the staff accounts are kept. */
SHARED.post("/clear-demo", async (c) => {
  const tables = [...c.biz.TABLES, ...CORE_TABLES];
  await c.con.run(`TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`);
  await core.putSetting(c.con, "demo", "0");
  await core.log(c.con, c.now, "demo.cleared", "Cleared the sample data. Ready for real records.");
  return { ok: true };
});

// ---------------------------------------------------------------- the audit log

const DOC_KINDS: Record<string, string> = { invoice: "invoice", receipt: "receipt", proforma: "proforma" };
const VIEW_AGAIN_MS = 10 * 60 * 1000;   // pages poll: one "opened" line per person and document every 10 minutes

/** Write what this request did into felsmart_group.audit, with who did it. Runs inside the request's transaction. */
async function recordAudit(c: Ctx, method: string, path: string, result: any, need: access.Need) {
  if (result instanceof Reply) return;
  const lines = [...c.audit];
  const biz = c.key;
  // opening a document or an agreement (not lists: those aren't logged)
  if (method === "GET" && c.me && biz && result && typeof result === "object") {
    let ref: [string, number, string] | null = null;
    if (/^\/api\/\w+\/documents\/\d+$/.test(path)) ref = ["document", result.id, `${DOC_KINDS[result.kind] || result.kind} ${result.number}`];
    if (/^\/api\/\w+\/agreements\/\d+$/.test(path)) ref = ["agreement", result.id, `agreement ${result.agreement_no}`];
    if (ref) {
      const since = ts(new Now(new Date(c.now.d.getTime() - VIEW_AGAIN_MS)));
      const seen = await c.group.one(`SELECT 1 FROM audit WHERE staff_id = ? AND action = 'document.opened' AND business = ? AND ref_type = ?
        AND ref_id = ? AND at > ?`, c.me.id, biz, ref[0], ref[1], since);
      if (!seen) lines.push({ schema: biz, actor: c.me.name, action: "document.opened", summary: `Opened ${ref[2]}`, refType: ref[0], refId: ref[1] });
    }
  }
  // a change by staff that the code didn't describe: still recorded
  if (method === "POST" && c.me && !lines.length && !SELF.has(path)) {
    const page = need && need !== "any" ? (Array.isArray(need.page) ? need.page[0] : need.page) : "the ERP";
    lines.push({ schema: biz || GROUP_SCHEMA, actor: c.me.name, action: "change.other", summary: `Saved a change on ${page} (${path})`,
      refType: null, refId: null });
  }
  for (const e of lines) {
    // a signed-in person is named from their account; someone signing a link, by the name they signed with
    const staffId = c.me && e.actor === c.me.name ? c.me.id : null;
    await c.group.run(`INSERT INTO audit (at, staff_id, staff_name, business, action, summary, ref_type, ref_id, client)
      VALUES (?,?,?,?,?,?,?,?,?)`, ts(c.now), staffId, e.actor, e.schema === GROUP_SCHEMA ? null : e.schema, e.action,
      e.summary.slice(0, 500), e.refType, e.refId, c.client);
  }
}

/** A sign-in that didn't work: its own transaction, since the request's was rolled back. Never the password. */
async function failedSignin(sql: any, body: any, client: string, why: string) {
  const login = String(get(body, "login") || get(body, "email") || "").trim().toLowerCase().slice(0, 120) || "(nothing typed)";
  await sql.begin(async (tx: any) => {
    const group = new Db(makeShared(tx), GROUP_SCHEMA);
    const who = await group.one("SELECT id, name FROM staff WHERE username = ? OR email = ? ORDER BY id LIMIT 1", login, login);
    await group.run(`INSERT INTO audit (at, staff_id, staff_name, business, action, summary, ref_type, ref_id, client)
      VALUES (?,?,?,?,?,?,?,?,?)`, ts(new Now()), who ? who.id : null, who ? who.name : login, null, "staff.signin_failed",
      `Failed sign-in as "${login}": ${why}`.slice(0, 500), "staff", who ? who.id : null, client);
  });
}

// ---------------------------------------------------------------- HTTP

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  let allow = "*";
  if (OPTIONS.allowOrigins !== "*") allow = OPTIONS.allowOrigins.includes(origin) ? origin : OPTIONS.allowOrigins[0] || "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-erp-session, authorization, apikey, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

class Reply {
  status: number;
  payload: any;
  constructor(status: number, payload: any) {
    this.status = status;
    this.payload = payload;
  }
}

export function makeHandler(sql: any, options: Partial<Options> = {}) {
  OPTIONS = { ...OPTIONS, ...options };

  return async function handle(req: Request): Promise<Response> {
    const cors = corsHeaders(req);
    const json = (status: number, payload: any) => new Response(JSON.stringify(payload), {
      status,
      headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff" },
    });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "GET" && req.method !== "POST") return json(405, { error: "Not allowed." });

    const url = new URL(req.url);
    // The function is reached at …/functions/v1/api/…; keep the path from /api on.
    let path = url.pathname;
    const at = path.indexOf("/api/");
    if (at > 0) path = path.slice(at);

    const query: Record<string, string> = {};
    for (const [k, v] of url.searchParams) if (v !== "" && !(k in query)) query[k] = v;

    let body: Record<string, any> = {};
    if (req.method === "POST") {
      // JSON only: browsers can't send this cross-site without asking first, which blocks forged form posts.
      if (!(req.headers.get("content-type") || "").startsWith("application/json")) return json(415, { error: "Send JSON." });
      if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return json(413, { error: "Request too large." });
      const raw = await req.text();
      if (raw.length > MAX_BODY) return json(413, { error: "Request too large." });
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          return json(400, { error: "Bad JSON." });
        }
        if (body === null || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "Bad JSON." });
      }
    }

    const found = find(req.method, path);
    if (!found) return json(404, { error: "Not found." });
    const token = req.headers.get("x-erp-session") || null;
    const client = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const need = found.key ? access.need(found.key, req.method, path.slice(("/api/" + found.key).length)) : null;

    try {
      const result = await sql.begin(async (tx: any) => {
        const shared = makeShared(tx);
        if (req.method === "POST" && !OUTSIDE.test(path)) {
          // one change at a time per business (and for the staff list), as the single-process server did
          await tx`SELECT pg_advisory_xact_lock(hashtext(${"erp:" + (found.key || "group")}))`;
        }
        const group = new Db(shared, GROUP_SCHEMA);
        const con = new Db(shared, found.key || GROUP_SCHEMA);
        const now = new Now();
        let userId: number | null = null;
        let me: Ctx["me"] = null;
        let actor = "System";
        if (found.who !== PUBLIC) {
          userId = await auth.sessionUser(group, token, now);
          if (!userId) return new Reply(401, { error: "Please sign in." });
          me = await auth.me(group, userId);
          actor = me!.name;
          // what they may do: admins everything; others what the admin gave them
          if (!me!.is_admin) {
            const ok = found.key ? access.allowed(me!.permissions, found.key, need!) : SELF.has(path);
            if (!ok) return new Reply(403, { error: access.refusal(found.key ? need! : null) });
          }
        }
        group.actor = actor;
        con.actor = actor;
        const ctx: Ctx = {
          con, group, biz: found.key ? BIZ[found.key] : (null as any), key: found.key, now, match: found.match, body, query,
          userId, token, client, out: {}, me, audit: shared.events,
          arg(i: number) {
            return parseInt(found.match[i], 10);
          },
        };
        if (OUTSIDE.test(path)) return new Outside(ctx);
        const result = await found.fn(ctx);
        await recordAudit(ctx, req.method, path, result, need);
        return result;
      });
      if (result instanceof Reply) return json(result.status, result.payload);
      // nothing in the database changes here; ctx.con must not be used, its transaction has ended
      if (result instanceof Outside) return json(200, await found.fn(result.ctx));
      return json(200, result);
    } catch (e) {
      if (e instanceof AppError) {
        if (path === "/api/login") await failedSignin(sql, body, client, e.message).catch((x) => console.error("audit:", x));
        return json(e.status, { error: e.message });
      }
      console.error("Error:", e);
      return json(500, { error: "Something went wrong on the server." });
    }
  };
}

export { STAFF };
