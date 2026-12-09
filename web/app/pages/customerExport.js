// Customers as downloadable files: the whole list (or what's filtered), or one customer with their purchases.
import { date, naira, today } from "../../shared/lib/format.js";
import { stateLabel } from "../components/common.jsx";
import { downloadCsv, downloadPdf, downloadWord, fileName } from "../../shared/lib/exporting.js";

/** The business's full name for the top of an export. */
export const companyOf = (biz) => biz.letterhead?.defaults?.name || biz.company || biz.name;

const kindLabel = (c) => (c.kind === "company" ? "Company" : "Individual");
const idOf = (c) => (c.id_type ? `${c.id_type}${c.id_number ? ` · ${c.id_number}` : ""}` : "");
const addressOf = (c) => [c.address, c.city].filter(Boolean).join(", ");
const phonesOf = (c) => [c.phone, c.alt_phone].filter(Boolean).join(" · ");

/** Contact and identity details, the same for the list and a single customer. */
function details(c, fromName) {
  const pairs = [
    ["Type", kindLabel(c)],
    ["Phone", phonesOf(c)],
    ["Email", c.email],
    ["Address", addressOf(c)],
  ];
  if (c.kind === "company") pairs.push(["RC number", c.rc_number], ["Contact person", c.contact_person]);
  else pairs.push(["ID", idOf(c)]);
  pairs.push(["Customer since", date(c.created_at)]);
  if (c.shared_from) pairs.push(["Shared from", fromName(c.shared_from)]);
  return pairs;
}

/** What they've bought and owe. */
function money(c) {
  return [
    ["Invoices", String(c.invoices || 0)],
    ["Bought", naira(c.spent)],
    ["Paid", naira(c.paid)],
    ["Owing", naira(c.owing)],
    ["Overdue", naira(c.overdue)],
    ["Last purchase", c.last ? date(c.last) : "—"],
  ];
}

// ---------------------------------------------------------------- the list

/** Every field, one customer a row, with plain numbers so a spreadsheet can add them up. */
function listCsv(rows, fromName) {
  return [
    ["Customer no", "Name", "Type", "Phone", "Second phone", "Email", "Address", "City", "ID type", "ID number",
      "RC number", "Contact person", "Notes", "Invoices", "Items bought", "Bought (NGN)", "Paid (NGN)", "Owing (NGN)",
      "Overdue (NGN)", "Last purchase", "Open proformas", "Shared from", "Customer since"],
    ...rows.map((c) => [c.customer_no, c.name, kindLabel(c), c.phone, c.alt_phone, c.email, c.address, c.city, c.id_type,
      c.id_number, c.rc_number, c.contact_person, c.notes, c.invoices || 0, c.items || 0, c.spent || 0, c.paid || 0,
      c.owing || 0, c.overdue || 0, c.last || "", c.open_proformas || 0, c.shared_from ? fromName(c.shared_from) : "",
      String(c.created_at || "").slice(0, 10)]),
  ];
}

function listReport(biz, rows, label, fromName) {
  return {
    title: `${biz.name} customers`,
    company: companyOf(biz),
    subtitle: `${label} · ${rows.length} ${rows.length === 1 ? "customer" : "customers"} · exported ${date(today())}`,
    blocks: rows.map((c) => ({
      heading: c.name,
      sub: `${c.customer_no} · ${kindLabel(c)}`,
      pairs: [...details(c, fromName).slice(1), ...money(c)],
      note: c.notes ? `Notes: ${c.notes}` : "",
    })),
  };
}

/** Download the customers on screen (after filters and search). format: csv | pdf | word. */
export async function exportCustomers(format, { biz, rows, label, fromName }) {
  const base = fileName(biz.name, "customers", label === "All customers" ? "" : label, today());
  if (format === "csv") return downloadCsv(`${base}.csv`, listCsv(rows, fromName));
  const report = listReport(biz, rows, label, fromName);
  if (format === "word") return downloadWord(`${base}.doc`, report);
  return downloadPdf(`${base}.pdf`, report);
}

// ---------------------------------------------------------------- one customer

function oneReport(biz, c, fromName) {
  const purchases = {
    title: "Purchases",
    columns: ["Invoice", "Date", "What", "Total", "Paid", "Balance", "Status"],
    align: ["left", "left", "left", "right", "right", "right", "left"],
    rows: c.sales.map((s) => [s.invoice_no, date(s.sold_on), s.summary, naira(s.total), naira(s.paid), naira(s.balance), stateLabel(s.state)]),
  };
  const proformas = {
    title: "Proformas",
    columns: ["Proforma", "Issued", "Valid until", "Total", "Status"],
    align: ["left", "left", "left", "right", "left"],
    rows: c.proformas.map((p) => [p.proforma_no, date(p.issued_on), date(p.valid_until), naira(p.total), stateLabel(p.state)]),
  };
  return {
    title: `${c.name} (${c.customer_no})`,
    company: companyOf(biz),
    subtitle: `Customer record · exported ${date(today())}`,
    blocks: [{
      heading: "Details",
      pairs: [...details(c, fromName), ...money(c)],
      note: c.notes ? `Notes: ${c.notes}` : "",
      tables: [purchases, proformas],
    }],
  };
}

function oneCsv(c, fromName) {
  const rows = [["Field", "Value"], ["Customer no", c.customer_no], ["Name", c.name], ...details(c, fromName),
    ["Notes", c.notes || ""], ...money(c)];
  if (c.sales.length) {
    rows.push([], ["Invoice", "Date", "What", "Total (NGN)", "Paid (NGN)", "Balance (NGN)", "Status"],
      ...c.sales.map((s) => [s.invoice_no, s.sold_on, s.summary, s.total, s.paid, s.balance, stateLabel(s.state)]));
  }
  if (c.proformas.length) {
    rows.push([], ["Proforma", "Issued", "Valid until", "Total (NGN)", "Status"],
      ...c.proformas.map((p) => [p.proforma_no, p.issued_on, p.valid_until, p.total, stateLabel(p.state)]));
  }
  return rows;
}

/** Download one customer's record with their purchases and proformas. */
export async function exportCustomer(format, { biz, customer: c, fromName }) {
  const base = fileName(biz.name, c.customer_no, c.name);
  if (format === "csv") return downloadCsv(`${base}.csv`, oneCsv(c, fromName));
  const report = oneReport(biz, c, fromName);
  if (format === "word") return downloadWord(`${base}.doc`, report);
  return downloadPdf(`${base}.pdf`, report);
}
