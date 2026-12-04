// The Dashboard page of each business. The shared part is the money (sales and collections by month and week, what
// customers owe, open proformas, spending, latest sales, what needs attention); each business adds its own tiles,
// feature card and "top" list (biz.dashboard).

import type { Db } from "./db.ts";
import type { Business } from "./biz.ts";
import { company } from "./core.ts";
import { saleList } from "./sales.ts";
import { addDays, addMonths, commas, day, fixed, Now, pyRound, sum, weekday } from "./util.ts";

const MONTHS = 6;
const WEEKS = 8;

/** ₦1.2bn, ₦345m, ₦12.5k: for card captions. */
export function short(n: number | null | undefined): string {
  const x = n || 0;
  for (const [size, suffix] of [[1_000_000_000, "bn"], [1_000_000, "m"], [1_000, "k"]] as [number, string][]) {
    if (Math.abs(x) >= size) {
      const value = x / size;
      const t = Math.abs(value) < 100 ? fixed(value, 1).replace(/0+$/, "").replace(/\.$/, "") : fixed(value, 0);
      return `₦${t}${suffix}`;
    }
  }
  return `₦${commas(pyRound(x))}`;
}

export const link = (page: string, query: string | null = null) => ({ page, query });

const plural = (n: number, word: string, many = word + "s") => (n !== 1 ? many : word);

async function byMonth(con: Db, sql: string, since: string) {
  const m = new Map<string, number>();
  for (const r of await con.rows(sql, since)) m.set(r.m, r.v || 0);
  return m;
}

export async function overview(con: Db, now: Now, biz: Business) {
  const today = day(now);
  const first = today.slice(0, 8) + "01";
  const months: string[] = [];
  for (let k = MONTHS - 1; k >= 0; k--) months.push(addMonths(first, -k).slice(0, 7));
  const since = months[0] + "-01";
  const invoiced = await byMonth(con, "SELECT substr(sold_on, 1, 7) AS m, SUM(total) AS v FROM sales WHERE status = 'active' AND sold_on >= ? GROUP BY 1", since);
  const count = await byMonth(con, "SELECT substr(sold_on, 1, 7) AS m, COUNT(*) AS v FROM sales WHERE status = 'active' AND sold_on >= ? GROUP BY 1", since);
  const collected = await byMonth(con, "SELECT substr(paid_on, 1, 7) AS m, SUM(amount) AS v FROM payments WHERE status = 'active' AND paid_on >= ? GROUP BY 1", since);
  const spent = await byMonth(con, "SELECT substr(spent_on, 1, 7) AS m, SUM(amount) AS v FROM expenses WHERE spent_on >= ? GROUP BY 1", since);

  const monday = addDays(today, -weekday(today));
  const starts: string[] = [];
  for (let k = WEEKS - 1; k >= 0; k--) starts.push(addDays(monday, -7 * k));
  const paidRows = await con.rows("SELECT paid_on, amount FROM payments WHERE status = 'active' AND paid_on >= ? AND paid_on < ?",
    starts[0], addDays(monday, 7));
  const weeks = starts.map((s) => ({
    start: s,
    amount: sum(paidRows.filter((p) => p.paid_on >= s && p.paid_on < addDays(s, 7)).map((p) => p.amount)),
    current: s === monday,
  }));

  const listing = await saleList(con, now);
  const active = listing.sales.filter((s: any) => s.status === "active");
  const summary = listing.summary;
  const recent90 = active.filter((s: any) => s.sold_on >= addDays(today, -90));
  const billed90 = sum(recent90.map((s: any) => s.total));
  const paid90 = sum(recent90.map((s: any) => s.paid));

  const open = await con.rows("SELECT total, valid_until FROM proformas WHERE status = 'open' AND valid_until >= ?", today);
  const expiring = open.filter((p) => p.valid_until <= addDays(today, 3));

  const month = months[months.length - 1];
  const last = months[months.length - 2];
  const categories = await con.rows("SELECT category, SUM(amount) AS amount FROM expenses WHERE substr(spent_on, 1, 7) = ? " +
    "GROUP BY category ORDER BY amount DESC LIMIT 3", month);

  const own: Record<string, any> = await biz.dashboard(con, now);
  const attention: any[] = [...(own.attention || [])];
  if (summary.overdue) {
    attention.unshift({ tone: "bad", title: `${summary.overdue} overdue ${plural(summary.overdue, "invoice")}`,
      detail: `${short(summary.arrears)} is past its due date`, link: link("sales", "show=overdue") });
  }
  if (expiring.length) {
    attention.push({ tone: "warn", title: `${expiring.length} ${plural(expiring.length, "proforma")} expiring in 3 days`,
      detail: `worth ${short(sum(expiring.map((p) => p.total)))}: follow up before the prices lapse`, link: link("proformas") });
  }

  const tiles = [
    ...(own.tiles || []),
    { key: "owed", label: "Owed by customers", icon: "banknote", value: summary.outstanding, format: "money",
      sub: `${summary.owing} ${plural(summary.owing, "invoice")} not fully paid` + (summary.overdue ? ` · ${summary.overdue} overdue` : ""),
      tone: summary.overdue ? "warn" : "", link: link("sales", "show=owing") },
    { key: "proformas", label: "Open proformas", icon: "clipboard", value: open.length, format: "count",
      sub: open.length ? `worth ${short(sum(open.map((p) => p.total)))}` : "none waiting on a customer", link: link("proformas") },
  ];

  return {
    today,
    tiles,
    trend: {
      months,
      invoiced: months.map((m) => invoiced.get(m) || 0),
      collected: months.map((m) => collected.get(m) || 0),
      spent: months.map((m) => spent.get(m) || 0),
      count: months.map((m) => count.get(m) || 0),
    },
    weeks,
    money: {
      invoiced_month: invoiced.get(month) || 0, invoiced_last: invoiced.get(last) || 0,
      count_month: count.get(month) || 0,
      collected_month: collected.get(month) || 0, collected_last: collected.get(last) || 0,
      spent_month: spent.get(month) || 0, spent_last: spent.get(last) || 0,
      owed: summary.outstanding, overdue: summary.arrears,
      collection_rate: billed90 ? pyRound((100 * paid90) / billed90) : null,
      categories,
    },
    recent: active.slice(0, 6).map((s: any) => {
      const o: Record<string, any> = {};
      for (const k of ["id", "invoice_no", "customer_name", "sold_on", "summary", "total", "balance", "state", "kind"]) o[k] = s[k];
      return o;
    }),
    attention,
    feature: own.feature ?? null,
    top: own.top ?? null,
    company: (await company(con)).name,
  };
}
