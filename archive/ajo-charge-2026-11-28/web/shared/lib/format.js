export function naira(n) {
  return "₦" + Number(n || 0).toLocaleString("en-NG");
}

// Charges are priced per 1% of battery added: (battery % at the end - battery % at the start) x price per 1%.

/** perPct(300) → "₦300 per 1%" */
export function perPct(rate) {
  return `${naira(rate)} per 1%`;
}

/** What a charge costs. Returns null until both battery levels are known. */
export function chargeCost(startPct, endPct, rate) {
  if (startPct == null || endPct == null || endPct === "" || Number.isNaN(Number(endPct))) return null;
  return Math.max(0, Number(endPct) - Number(startPct)) * (rate || 0);
}

/** batteryRange(24, 85) → "24% → 85%"; while charging, batteryRange(24) → "from 24%" */
export function batteryRange(startPct, endPct) {
  if (startPct == null) return "";
  return endPct == null ? `from ${startPct}%` : `${startPct}% → ${endPct}%`;
}

/** A whole-number battery level typed by staff, or null if it isn't one between min and max. */
export function parsePct(value, min = 0, max = 100) {
  const s = String(value ?? "").trim().replace(/%$/, "");
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

/** plural(1, "charge") → "1 charge", plural(3, "charge") → "3 charges" */
export function plural(n, one, many = one + "s") {
  return `${n} ${n === 1 ? one : many}`;
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** 0803 123 4567 */
export function phone(p) {
  const d = String(p || "");
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : d;
}

export function seasonText(season) {
  if (!season) return "";
  return season.launch ? `Launch Season · week ${season.week} of ${season.weeks}` : "Standard rate";
}

export function pct(value, max) {
  if (!max) return 0;
  return Math.max(0, Math.min(100, Math.round((100 * value) / max)));
}

/** ordinal(1) → "1st", ordinal(2) → "2nd", ordinal(11) → "11th" */
export function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
