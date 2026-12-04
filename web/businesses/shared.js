// Pages every business has. Each business lists them in its own `nav`, in the order it wants.
// `count` names a number from /api/<business>/badges shown on the button (red unless `neutral`).

export const DASHBOARD = { to: "dashboard", label: "Dashboard", icon: "grid" };
export const SALES = { to: "sales", label: "Sales", icon: "tag", count: "overdue", countLabel: "overdue" };
export const PROFORMAS = { to: "proformas", label: "Proforma", icon: "clipboard", count: "proformas", countLabel: "open", neutral: true };
export const EXPENSES = { to: "expenses", label: "Company expenses", short: "Expenses", icon: "wallet" };
export const ARCHIVE = { to: "archive", label: "Archive", icon: "archive" };
export const SETTINGS = { to: "settings", label: "Settings", icon: "sliders" };
/** Admins only: everything every staff member did, in every business. */
export const AUDIT = { to: "audit", label: "Audit log", short: "Audit", icon: "shield" };
