// API route tables. Group routes live at /api/... (sign-in, staff); business routes at /api/<business>/..., written
// here without the prefix: "/sales" answers /api/felsmart/sales, /api/sunny/sales and so on.

import type { Db, Shared } from "./db.ts";
import type { Business } from "./biz.ts";
import type { Now } from "./util.ts";

export const PUBLIC = "public";
export const STAFF = "staff";

export interface Ctx {
  con: Db;           // the business's schema (unused on group routes)
  group: Db;         // staff and sign-ins
  biz: Business;
  key: string | null;
  now: Now;
  match: RegExpMatchArray;
  body: Record<string, any>;
  query: Record<string, string>;
  userId: number | null;
  token: string | null;
  client: string;
  arg(i: number): number;
  out: { token?: string | null };   // a new session token for the browser to keep (or null to forget it)
  /** The signed-in person and what they may do (on PUBLIC routes: only once sign-in has found them). */
  me: { id: number; name: string; is_admin: boolean; permissions: Record<string, Record<string, string[]>> } | null;
  /** Extra lines for the audit log (most come from core.log, see db.ts). */
  audit: Shared["events"];
}

type Handler = (c: Ctx) => Promise<any> | any;

export class Routes {
  items: [string, RegExp, string, Handler][] = [];

  add(method: string, pattern: string, who: string, fn: Handler) {
    this.items.push([method, new RegExp("^" + pattern + "$"), who, fn]);
  }

  get(pattern: string, fn: Handler, who = STAFF) {
    this.add("GET", pattern, who, fn);
  }

  post(pattern: string, fn: Handler, who = STAFF) {
    this.add("POST", pattern, who, fn);
  }

  find(method: string, path: string): [string, Handler, RegExpMatchArray] | null {
    for (const [m, pattern, who, fn] of this.items) {
      const match = path.match(pattern);
      if (m === method && match) return [who, fn, match];
    }
    return null;
  }
}
