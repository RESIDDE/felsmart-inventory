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
import { day, get, Now } from "./util.ts";
import { felsmart } from "./biz/felsmart.ts";
import { sunny } from "./biz/sunny.ts";
import { agro } from "./biz/agro.ts";
import { properties } from "./biz/properties.ts";

const BIZ: Record<string, Business> = { felsmart, sunny, agro, properties };
const GROUP_SCHEMA = "felsmart_group";
const CORE_TABLES = ["activity", "receipt_shares", "documents", "expenses", "expense_groups", "proforma_items", "proformas", "payments", "payment_plan",
  "sale_items", "sales", "customers", "counters"];
const MAX_BODY = 600_000;   // a logo upload is the largest thing staff send

// The sample account the ERP started with. Its password is published (README), so once sign-in needs a password it
// can't be used with it: create your own account (the first one is approved at once), then remove this one.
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

/** Whether anyone can sign in with a password of their own: an approved account other than the sample one on its published password. */
async function hasRealAccount(group: Db) {
  const n = await group.scalar("SELECT COUNT(*) FROM staff WHERE status = 'active' AND email <> ?", DEMO_ADMIN_EMAIL);
  if (Number(n) > 0) return true;
  const sample = await group.one("SELECT password_hash FROM staff WHERE email = ? AND status = 'active'", DEMO_ADMIN_EMAIL);
  return !!sample && !(await auth.checkSecret(DEMO_ADMIN_PASSWORD, sample.password_hash));
}

// What the sign-in page needs to know: whether sign-in is open (no password), and whether the next new account is the first.
GROUP.get("/api/demo-account", async (c) => {
  const first = !(await hasRealAccount(c.group));
  return { open: OPTIONS.openSignin, first, enabled: false, email: null, password: null };
}, PUBLIC);

async function startSession(c: Ctx, staffId: number) {
  const token = await auth.createSession(c.group, staffId, c.now);
  const name = (await c.group.one("SELECT name FROM staff WHERE id = ?", staffId))!.name;
  await core.log(c.group, c.now, "staff.signin", `${name} signed in`, null, null, name);
  c.out.token = token;
  return token;
}

GROUP.post("/api/login", async (c) => {
  let staffId: number;
  if (OPTIONS.openSignin && !String(get(c.body, "email") || "").trim()) {
    // open sign-in: the first approved account
    staffId = await c.group.scalar("SELECT id FROM staff WHERE status = 'active' ORDER BY id LIMIT 1");
    if (!staffId) throw new AppError("There are no staff accounts yet.", 401);
  } else {
    const email = String(get(c.body, "email") || "").trim().toLowerCase();
    if (!OPTIONS.openSignin && email === DEMO_ADMIN_EMAIL && String(get(c.body, "password") || "") === DEMO_ADMIN_PASSWORD) {
      throw new AppError("The sample account's password is public, so it can't be used. Create your own account instead.", 403);
    }
    staffId = await auth.staffLogin(c.group, email, get(c.body, "password"), c.client);
  }
  return { ok: true, token: await startSession(c, staffId) };
}, PUBLIC);

// Create an account on the sign-in page: no email is sent. It waits for approval, unless it's the first real one.
GROUP.post("/api/signup", async (c) => {
  const first = !(await hasRealAccount(c.group));
  const made = await auth.signUp(c.group, c.now, c.body, c.client, first);
  if (!made.approved) return { ok: true, approved: false };
  return { ok: true, approved: true, token: await startSession(c, made.id) };
}, PUBLIC);

GROUP.post("/api/logout", async (c) => {
  await auth.endSession(c.group, c.token);
  c.out.token = null;
  return { ok: true };
}, PUBLIC);

GROUP.get("/api/me", async (c) => {
  const row = (await c.group.one("SELECT id, name, email FROM staff WHERE id = ?", c.userId))!;
  return {
    id: row.id, name: row.name, email: row.email,
    businesses: Object.entries(core.BUSINESSES).map(([key, v]) => ({ key, ...v })),
  };
});

GROUP.post("/api/staff", (c) => auth.addStaff(c.group, c.now, c.body));
GROUP.post("/api/staff/(\\d+)/approve", (c) => auth.approveStaff(c.group, c.now, c.arg(1)));
GROUP.post("/api/staff/(\\d+)/delete", (c) => auth.removeStaff(c.group, c.now, c.arg(1), c.userId));
GROUP.post("/api/account/password", (c) => auth.changePassword(c.group, c.now, c.userId!, c.body, c.token));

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
SHARED.post("/sales/(\\d+)/void", (c) => sales.voidSale(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/payments/(\\d+)/void", (c) => sales.voidPayment(c.con, c.now, c.arg(1), c.body));

// proformas
SHARED.get("/proformas", (c) => sales.proformaList(c.con, c.now, c.biz));
SHARED.post("/proformas", (c) => sales.createProforma(c.con, c.now, c.biz, c.body));
SHARED.post("/proformas/(\\d+)/convert", (c) => sales.convertProforma(c.con, c.now, c.biz, c.arg(1), c.body));
SHARED.post("/proformas/(\\d+)/void", (c) => sales.voidProforma(c.con, c.now, c.arg(1), c.body));

// customers
SHARED.get("/customers", (c) => customers.customerList(c.con, c.now));
SHARED.get("/customers/(\\d+)", (c) => customers.customerDetail(c.con, c.now, c.arg(1)));
SHARED.post("/customers", (c) => customers.create(c.con, c.now, c.body));
SHARED.post("/customers/(\\d+)", (c) => customers.update(c.con, c.now, c.arg(1), c.body));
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
SHARED.post("/documents/(\\d+)/share", (c) => receipts.share(c.con, c.now, c.arg(1)));
SHARED.post("/documents/(\\d+)/share/download", (c) => receipts.setDownload(c.con, c.now, c.arg(1), c.body));
SHARED.post("/documents/(\\d+)/share/new-link", (c) => receipts.newLink(c.con, c.now, c.arg(1)));
SHARED.get(`/public/receipts/${receipts.TOKEN}`, (c) => receipts.publicReceipt(c.con, c.match[1]), PUBLIC);
SHARED.post(`/public/receipts/${receipts.TOKEN}/sign`, (c) => receipts.sign(c.con, c.now, c.match[1], c.body, c.client), PUBLIC);

// settings
SHARED.get("/settings", async (c) => ({
  company: await core.company(c.con), bank_accounts: await core.bankAccounts(c.con),
  doc_kinds: core.DOC_KINDS, documents: await core.documentSettings(c.con),
  categories: await core.categories(c.con), logo: await core.logo(c.con), staff: await auth.staffList(c.group),
  demo: await isDemo(c.con),
}));
SHARED.post("/settings/company", (c) => core.updateCompany(c.con, c.now, c.body));
SHARED.post("/settings/bank-accounts", (c) => core.updateBankAccounts(c.con, c.now, c.body));
SHARED.post("/settings/documents", (c) => core.updateDocuments(c.con, c.now, c.body));
SHARED.post("/settings/categories", (c) => core.updateCategories(c.con, c.now, c.body));
SHARED.post("/settings/logo", (c) => core.updateLogo(c.con, c.now, c.body));

/** Delete this business's records and start empty. Its settings and the staff accounts are kept. */
SHARED.post("/clear-demo", async (c) => {
  const tables = [...c.biz.TABLES, ...CORE_TABLES];
  await c.con.run(`TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`);
  await core.putSetting(c.con, "demo", "0");
  await core.log(c.con, c.now, "demo.cleared", "Cleared the sample data. Ready for real records.");
  return { ok: true };
});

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

    try {
      const result = await sql.begin(async (tx: any) => {
        const shared = makeShared(tx);
        if (req.method === "POST") {
          // one change at a time per business (and for the staff list), as the single-process server did
          await tx`SELECT pg_advisory_xact_lock(hashtext(${"erp:" + (found.key || "group")}))`;
        }
        const group = new Db(shared, GROUP_SCHEMA);
        const con = new Db(shared, found.key || GROUP_SCHEMA);
        const now = new Now();
        let userId: number | null = null;
        let actor = "System";
        if (found.who !== PUBLIC) {
          userId = await auth.sessionUser(group, token, now);
          if (!userId) return new Reply(401, { error: "Please sign in." });
          actor = await group.scalar("SELECT name FROM staff WHERE id = ?", userId);
        }
        group.actor = actor;
        con.actor = actor;
        const ctx: Ctx = {
          con, group, biz: found.key ? BIZ[found.key] : (null as any), key: found.key, now, match: found.match, body, query,
          userId, token, client, out: {},
          arg(i: number) {
            return parseInt(found.match[i], 10);
          },
        };
        return await found.fn(ctx);
      });
      if (result instanceof Reply) return json(result.status, result.payload);
      return json(200, result);
    } catch (e) {
      if (e instanceof AppError) return json(e.status, { error: e.message });
      console.error("Error:", e);
      return json(500, { error: "Something went wrong on the server." });
    }
  };
}

export { STAFF };
