// Money, dates and words, the way they appear on screen and on printed documents.

/** naira(28500000) → "₦28,500,000" */
export function naira(n) {
  const v = Number(n || 0);
  return (v < 0 ? "-₦" : "₦") + Math.abs(v).toLocaleString("en-NG");
}

/** nairaShort(28500000) → "₦28.5m" for tiles where the full figure won't fit */
export function nairaShort(n) {
  const v = Number(n || 0);
  const a = Math.abs(v);
  const one = (x) => (Math.round(x * 10) / 10).toLocaleString("en-NG", { maximumFractionDigits: 1 });
  const sign = v < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}₦${one(a / 1e9)}bn`;
  if (a >= 1e6) return `${sign}₦${one(a / 1e6)}m`;
  if (a >= 1e4) return `${sign}₦${one(a / 1e3)}k`;
  return naira(v);
}

/** Digits only, for money fields: "₦25,000,000" → "25000000" */
export function digits(value) {
  return String(value ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 13);
}

export function plural(n, one, many = one + "s") {
  return `${Number(n).toLocaleString("en-NG")} ${n === 1 ? one : many}`;
}

/** pct(25, 200) → 13 (a whole percent between 0 and 100) */
export function pct(value, max) {
  if (!max) return 0;
  return Math.max(0, Math.min(100, Math.round((100 * value) / max)));
}

export function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

export function km(n) {
  return n == null ? "" : `${Number(n).toLocaleString("en-NG")} km`;
}

// ---------------------------------------------------------------- dates (YYYY-MM-DD from the server, local time)

function parseDay(s) {
  const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** date("2026-11-28") → "28 Nov 2026" */
export function date(s) {
  if (!s) return "";
  return parseDay(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** dateTime("2026-11-28 14:05:00") → "28 Nov 2026, 14:05" */
export function dateTime(s) {
  if (!s) return "";
  return `${date(s)}, ${String(s).slice(11, 16)}`;
}

/** Today as YYYY-MM-DD in local time. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(s, n) {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** addMonths("2026-01-31", 1) → "2026-02-28": the same day n months on, or that month's last day. */
export function addMonths(s, n) {
  const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
  const first = new Date(y, m - 1 + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const day = Math.min(d, last);
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 12 → "12", 12.5 → "12.5", 1200 → "1,200" */
export function qty(n) {
  return Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

/** units(12, "bag") → "12 bags", units(12.5, "kg") → "12.5 kg", units(3) → "3" */
export function units(n, unit) {
  if (!unit) return qty(n);
  if (["kg", "tonne", "litre"].includes(unit)) return `${qty(n)} ${unit}`;
  return `${qty(n)} ${unit}${Number(n) === 1 ? "" : "s"}`;
}

/** Whole days from today until s: 0 today, 3 in three days, -2 two days ago. */
export function daysFromToday(s) {
  return Math.round((parseDay(s) - parseDay(today())) / 86400000);
}

/** monthLabel("2026-11") → "November 2026" */
export function monthLabel(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

// ---------------------------------------------------------------- amount in words, for invoices and receipts

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];

function underThousand(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts = [];
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest) {
    const words = rest < 20 ? ONES[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : "");
    parts.push(hundreds ? `and ${words}` : words);
  }
  return parts.join(" ");
}

/** amountInWords(28500000) → "Twenty-eight million, five hundred thousand naira only" */
export function amountInWords(n) {
  let v = Math.floor(Math.abs(Number(n) || 0));
  if (v === 0) return "Zero naira only";
  const groups = [];
  for (let i = 0; v > 0; i += 1) {
    const g = v % 1000;
    if (g) groups.unshift(underThousand(g) + (SCALES[i] ? ` ${SCALES[i]}` : ""));
    v = Math.floor(v / 1000);
  }
  const text = `${groups.join(", ")} naira only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
