// What a staff account may do. The admin sets it in Settings → Staff accounts, per business, per page and per action.
// Admin accounts may do everything. Each API route is checked here before it runs, so a hidden button is never the
// only thing stopping someone.
//
// permissions (stored as JSON on the staff row): { felsmart: { sales: ["view", "add"], vehicles: ["view"] }, sunny: {...} }
// A business with no pages listed is one they can't open at all.

export const ACTIONS = ["view", "add", "edit", "delete", "print", "send"] as const;
export type Action = typeof ACTIONS[number];
export type Permissions = Record<string, Record<string, string[]>>;

const ALL: Action[] = ["view", "add", "edit", "delete"];
const DOCS: Action[] = ["view", "add", "edit", "delete", "print", "send"];

/** Each business's pages (as in its menu) and the actions that mean something on each. */
export const PAGES: Record<string, Record<string, Action[]>> = {
  felsmart: {
    dashboard: ["view"], vehicles: ALL, chargers: ALL, repairs: DOCS, sources: ALL, customers: ALL, sales: DOCS, agreements: DOCS,
    proformas: ["view", "add", "edit", "delete", "print"], expenses: ALL, archive: ["view", "print"], settings: ["view", "edit"],
  },
  sunny: {
    dashboard: ["view"], products: ALL, customers: ALL, sales: DOCS, proformas: ["view", "add", "edit", "delete", "print"], purchases: ALL,
    expenses: ALL, archive: ["view", "print"], settings: ["view", "edit"],
  },
  agro: {
    dashboard: ["view"], farm: ALL, produce: ALL, sales: DOCS, proformas: ["view", "add", "edit", "delete", "print"], expenses: ALL,
    archive: ["view", "print"], settings: ["view", "edit"],
  },
  properties: {
    dashboard: ["view"], properties: ALL, sales: DOCS, rentals: ALL, proformas: ["view", "add", "edit", "delete", "print"],
    expenses: ALL, archive: ["view", "print"], settings: ["view", "edit"],
  },
};

// Ready-made access, applied to each business the admin ticks. They can be changed box by box afterwards.
type Preset = { label: string; hint: string; pages: (biz: string) => Record<string, Action[]> };
const pick = (biz: string, f: (page: string, acts: Action[]) => Action[]) =>
  Object.fromEntries(Object.entries(PAGES[biz]).map(([p, a]) => [p, f(p, a)]).filter(([, a]) => (a as Action[]).length));

export const PRESETS: Record<string, Preset> = {
  manager: { label: "Manager", hint: "Everything except deleting and settings",
    pages: (b) => pick(b, (p, a) => (p === "settings" ? ["view"] : a.filter((x) => x !== "delete"))) },
  sales: { label: "Sales staff", hint: "Sells, makes proformas and agreements, sends signing links",
    pages: (b) => pick(b, (p, a) => {
      if (["sales", "agreements", "proformas", "customers"].includes(p)) return a.filter((x) => x !== "delete");
      if (["dashboard", "archive"].includes(p)) return a;
      if (p === "chargers") return ["view", "add"];   // they sell chargers too
      if (p === "repairs") return ["view", "add", "edit", "print"];   // and book cars into the workshop
      if (["settings", "expenses", "purchases", "sources"].includes(p)) return [];
      return ["view"];
    }) },
  accountant: { label: "Accountant", hint: "Sees everything, records expenses and payments",
    pages: (b) => pick(b, (p, a) => {
      if (p === "expenses") return a.filter((x) => x !== "delete");
      if (p === "sales") return ["view", "add", "print"];
      if (p === "purchases") return ["view", "add", "edit"];
      return a.filter((x) => x === "view" || x === "print");
    }) },
  viewer: { label: "View only", hint: "Can look, can't change anything",
    pages: (b) => pick(b, (p, a) => (p === "settings" ? [] : a.filter((x) => x === "view"))) },
};

/** Keep only real businesses, pages and actions; drop pages left with nothing. */
export function cleanPermissions(raw: any): Permissions {
  const out: Permissions = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [biz, pages] of Object.entries(PAGES)) {
    const given = raw[biz];
    if (!given || typeof given !== "object") continue;
    const kept: Record<string, string[]> = {};
    for (const [page, allowed] of Object.entries(pages)) {
      const acts = Array.isArray(given[page]) ? allowed.filter((a) => given[page].includes(a)) : [];
      // anything you can do on a page needs seeing it
      if (acts.length && !acts.includes("view")) acts.unshift("view");
      if (acts.length) kept[page] = acts;
    }
    if (Object.keys(kept).length) out[biz] = kept;
  }
  return out;
}

export function parsePermissions(text: string | null): Permissions {
  try {
    return cleanPermissions(JSON.parse(text || "{}"));
  } catch {
    return {};
  }
}

export const can = (perms: Permissions, biz: string, page: string, action: string) =>
  !!perms[biz]?.[page]?.includes(action);

// ---------------------------------------------------------------- which page and action a route needs

// API paths that belong to a page with another name
const ALIAS: Record<string, string> = {
  "vehicle-options": "vehicles", "agreement-draft": "agreements", "agreement-settings": "agreements",
  "transfer-draft": "agreements", transfers: "agreements", payments: "sales", "expense-entries": "expenses",
  suppliers: "purchases", batches: "farm", estates: "properties", units: "properties", leases: "rentals",
};
const DELETE = new Set(["delete", "void", "unsign"]);
const SEND = new Set(["share", "new-link", "download", "sign"]);
const ADD = new Set(["payments", "convert", "harvest", "bill", "pay", "receive", "sell", "invoice", "note", "scan-vin", "photos"]);

export type Need = { page: string | string[]; action: Action } | "any" | null;

/**
 * What a business route needs, from its method and path (without /api/<business>). "any": being allowed into the
 * business at all. null: admins only. A page given as a list: any one of them will do.
 */
export function need(biz: string, method: string, rest: string): Need {
  const segs = rest.split("?")[0].split("/").filter(Boolean);
  const first = segs[0] || "";
  const last = segs[segs.length - 1];
  const pages = PAGES[biz] || {};
  if (first === "badges" || first === "form-options") return "any";
  if (first === "clear-demo") return null;
  if (first === "settings") return { page: "settings", action: method === "GET" ? "view" : "edit" };
  if (first === "documents") {
    // stamp / signature / bank details on or off: whoever may print it
    if (method === "POST" && last === "show") return { page: ["sales", "proformas", "archive"], action: "print" };
    if (method === "POST") return { page: "sales", action: "send" };      // a receipt's signing link
    if (segs.length === 1) return { page: "archive", action: "view" };
    return { page: ["sales", "proformas", "archive", "expenses"], action: "view" };   // opening one document
  }
  // reading a VIN photo saves nothing: whoever adds vehicles, sales or proformas may use it (the sale form has it too)
  if (first === "vehicles" && last === "scan-vin" && method === "POST") return { page: ["vehicles", "sales", "proformas"], action: "add" };
  let page = ALIAS[first] || first;
  if (first === "plots") page = biz === "agro" ? "farm" : "properties";
  if (page === "customers" && !pages.customers) page = "sales";
  if (!pages[page]) return null;
  if (method === "GET") return { page, action: "view" };
  let action: Action;
  if (DELETE.has(last)) action = "delete";
  else if (SEND.has(last)) action = "send";
  else if (segs.length === 1 || ADD.has(last)) action = "add";
  else action = "edit";
  if (first === "agreement-settings") action = "edit";
  if (!pages[page].includes(action)) action = "edit";
  return { page, action };
}

export function allowed(perms: Permissions, biz: string, n: Need) {
  if (n === null) return false;
  if (n === "any") return !!perms[biz];
  const pages = Array.isArray(n.page) ? n.page : [n.page];
  return pages.some((p) => can(perms, biz, p, n.action));
}

/** The page/action in words, for the refusal message. */
export function refusal(n: Need) {
  if (n === null || n === "any") return "Only an admin can do that.";
  const page = Array.isArray(n.page) ? n.page[0] : n.page;
  const verb = { view: "open", add: "add to", edit: "change", delete: "delete or void on", print: "print from", send: "send signing links from" }[n.action];
  return `Your account isn't allowed to ${verb} ${page}. Ask an admin to give you access.`;
}
