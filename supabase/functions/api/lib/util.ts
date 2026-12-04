// Time, number formatting and the form readers shared by every page.
//
// Timestamps are stored as Lagos local-time text, e.g. 2026-11-21 14:05:00; business dates as 2026-11-21.

import { AppError } from "./db.ts";

// ---------------------------------------------------------------- time (Africa/Lagos, UTC+1, no daylight saving)

const LAGOS_OFFSET_MS = 60 * 60 * 1000;

/** The current local time. The Date's UTC fields hold Lagos wall-clock time. */
export class Now {
  readonly d: Date;
  constructor(d?: Date) {
    const base = d ?? new Date(Date.now() + LAGOS_OFFSET_MS);
    this.d = new Date(Math.floor(base.getTime() / 1000) * 1000);
  }
  get year() {
    return this.d.getUTCFullYear();
  }
}

const p2 = (n: number) => String(n).padStart(2, "0");

export function ts(now: Now): string {
  const d = now.d;
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
}

export function day(now: Now): string {
  return ts(now).slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-11-21" → a Date at UTC midnight. Throws for anything that isn't a real date. */
export function parseDay(s: string): Date {
  if (typeof s !== "string" || !DAY_RE.test(s)) throw new Error("bad day");
  const [y, m, d] = s.split("-").map(Number);
  const out = new Date(Date.UTC(y, m - 1, d));
  if (out.getUTCFullYear() !== y || out.getUTCMonth() !== m - 1 || out.getUTCDate() !== d) throw new Error("bad day");
  return out;
}

const fmtDay = (d: Date) => `${String(d.getUTCFullYear()).padStart(4, "0")}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;

export function isDay(s: any): boolean {
  try {
    parseDay(s);
    return true;
  } catch {
    return false;
  }
}

export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  return fmtDay(new Date(d.getTime() + n * 86400000));
}

/** addMonths("2026-01-31", 1) → "2026-02-28": the same day n months on, or the month's last day. */
export function addMonths(s: string, n: number): string {
  const d = parseDay(s);
  let month = d.getUTCMonth() + n;
  const year = d.getUTCFullYear() + Math.floor(month / 12);
  month = ((month % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fmtDay(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), last))));
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

/** Monday = 0 … Sunday = 6 */
export function weekday(s: string): number {
  return (parseDay(s).getUTCDay() + 6) % 7;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];

/** "2026-11-28" → "28 Nov 2026" */
export function dayText(s: string): string {
  const d = parseDay(s);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export { MONTHS_LONG };

// ---------------------------------------------------------------- Python-style helpers

/** Python's truthiness: empty strings, lists and objects, 0, null and undefined are false. */
export function T(x: any): boolean {
  if (x === null || x === undefined || x === false || x === 0 || x === "") return false;
  if (Array.isArray(x)) return x.length > 0;
  if (typeof x === "object") return Object.keys(x).length > 0;
  return true;
}

export const isDict = (x: any): x is Record<string, any> => x !== null && typeof x === "object" && !Array.isArray(x);

/** dict.get(key, default): the default only when the key is missing (not when it holds null). */
export function get(o: any, key: string, def: any = null): any {
  return isDict(o) && key in o ? o[key] : def;
}

/** Python's round(): halves go to the even neighbour. */
export function pyRound(x: number, nd = 0): number {
  const m = 10 ** nd;
  const y = x * m;
  let r = Math.round(y);
  if (Math.abs(y % 1) === 0.5) {
    const f = Math.floor(y);
    r = f % 2 === 0 ? f : f + 1;
  }
  return nd ? r / m : r;
}

/** 1234567 → "1,234,567" */
export function commas(n: number): string {
  const neg = n < 0;
  const s = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + s;
}

/** f"{x:.{nd}f}" with thousands commas when asked */
export function fixed(x: number, nd: number, withCommas = false): string {
  const s = pyRound(x, nd).toFixed(nd);
  if (!withCommas) return s;
  const [i, f] = s.split(".");
  return (s.startsWith("-") ? "-" : "") + commas(Math.abs(Number(i))) + (f !== undefined ? "." + f : "");
}

/** f"{x:g}": 7.5 → "7.5", 10.0 → "10" */
export function g(x: number): string {
  return String(Number(Number(x).toPrecision(6)));
}

export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s;
}

export function naira(n: number | null | undefined): string {
  return "₦" + commas(n || 0);
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + (b || 0), 0);

export const count = <X>(xs: X[], f: (x: X) => any) => xs.reduce((a, x) => a + (f(x) ? 1 : 0), 0);

/** Group rows into lists by a key. */
export function groupBy<X>(xs: X[], key: (x: X) => any): Map<any, X[]> {
  const m = new Map<any, X[]>();
  for (const x of xs) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(x);
  }
  return m;
}

/** Python's sorted() on strings (by code point). */
export const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);

export const sortedStrings = (xs: Iterable<string>) => [...xs].sort(cmp);

// ---------------------------------------------------------------- reading what staff type into the forms

const str = (v: any) => (v === null || v === undefined || v === false ? "" : v === true ? "True" : String(v));

/** A trimmed string (null when empty). `required` is the message to show when it's missing. */
export function text(body: any, key: string, limit = 120, required: string | null = null): string | null {
  const raw = isDict(body) ? body[key] : undefined;
  const value = (T(raw) ? str(raw) : "").replace(/[ \t]+/g, " ").trim().slice(0, limit);
  if (!value && required) throw new AppError(required);
  return value || null;
}

const blank = (v: any) => v === null || v === undefined || str(v).trim() === "";

/** Whole naira from 25000000, "25,000,000" or "₦25,000,000". */
export function money(value: any, label: string, required = true, allowZero = false): number {
  if (blank(value)) {
    if (required) throw new AppError(`${label}: enter an amount.`);
    return 0;
  }
  let s = str(value).replace(/[₦,\s]|NGN/gi, "");
  if (s.endsWith(".00")) s = s.slice(0, -3);
  if (!/^\d{1,13}$/.test(s)) throw new AppError(`${label}: enter a whole number of naira.`);
  const n = parseInt(s, 10);
  if (n === 0 && !allowZero) throw new AppError(`${label} must be more than ₦0.`);
  return n;
}

export function whole(value: any, label: string, lo: number, hi: number, required = false): number | null {
  if (blank(value)) {
    if (required) throw new AppError(`${label}: enter a number.`);
    return null;
  }
  const s = str(value).replace(/[,\s]/g, "");
  if (!/^\d{1,9}$/.test(s)) throw new AppError(`${label}: enter a whole number.`);
  const n = parseInt(s, 10);
  if (!(lo <= n && n <= hi)) throw new AppError(`${label} must be between ${commas(lo)} and ${commas(hi)}.`);
  return n;
}

/** A quantity above zero: whole numbers for products, up to two decimals for produce (e.g. 12.5 kg). */
export function quantity(value: any, label: string, decimals = 0, required = true): number | null {
  if (blank(value)) {
    if (required) throw new AppError(`${label}: enter a quantity.`);
    return null;
  }
  const s = str(value).replace(/[,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) {
    throw new AppError(!decimals ? `${label}: enter a whole number.` : `${label}: enter a number, e.g. 12.5.`);
  }
  let n = parseFloat(s);
  if (!decimals) {
    if (n !== Math.trunc(n)) throw new AppError(`${label}: enter a whole number.`);
    n = Math.trunc(n);
  }
  if (n <= 0) throw new AppError(`${label} must be more than 0.`);
  return n;
}

/** 12 → "12", 12.5 → "12.5" */
export function qtyText(n: number): string {
  if (n !== Math.trunc(n)) return fixed(n, 2, true).replace(/0+$/, "").replace(/\.$/, "");
  return commas(n);
}

export function dayField(body: any, key: string, label: string, now: Now | null, defaultToday = true): string | null {
  const value = str(get(body, key) || "").trim();
  if (!value) return defaultToday ? day(now!) : null;
  if (!isDay(value)) throw new AppError(`Choose a valid ${label}.`);
  return value;
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PHONE_RE = /^[0-9+()\-\s]{7,20}$/;

/** Customer details typed on a form (walk-in sales, rent bills). */
export function typedCustomer(body: any) {
  const c = get(body, "customer") || {};
  if (!isDict(c)) throw new AppError("Enter the customer's details.");
  const email = text(c, "email", 120);
  if (email && !EMAIL_RE.test(email)) throw new AppError("Enter a valid customer email, or leave it blank.");
  const phone = text(c, "phone", 40);
  if (phone && !PHONE_RE.test(phone)) throw new AppError("Enter a valid customer phone number, or leave it blank.");
  return {
    name: text(c, "name", 120, "Enter the customer's name.")!,
    phone,
    email: email ? email.toLowerCase() : null,
    address: text(c, "address", 240),
  };
}

export function totals(items: any[], discount: number, vatOn: boolean, vatRate: any) {
  const subtotal = sum(items.map((x) => x.amount));
  if (discount > subtotal) throw new AppError("The discount can't be more than the subtotal.");
  const rate = vatOn ? Number(vatRate) : 0;
  const taxable = subtotal - discount;
  const vat = pyRound((taxable * rate) / 100);
  return { subtotal, discount, vat_rate: rate, vat, total: taxable + vat };
}
