// The business being viewed (Felsmart, FEL Sunny, FEL Agro or FEL Properties) and helpers for its addresses.
// Shared pages (Sales, Proforma, Expenses, Archive, Settings) read it with useBiz() and work for any business.
import { createContext, useCallback, useContext, useMemo } from "react";
import { canDo, useStaff } from "./session.jsx";

const BizContext = createContext(null);

/** Shows its children only to someone allowed to do `action` on `page` (the server refuses it anyway). */
export function Can({ page, action = "view", children }) {
  const can = useCan();
  return can(page, action) ? children : null;
}

/** can(page, action) for the business on screen: see canDo in session.jsx. */
export function useCan() {
  const staff = useStaff();
  const biz = useContext(BizContext);
  return useCallback((page, action = "view") => canDo(staff, biz?.key, page, action), [staff, biz?.key]);
}

export function BizProvider({ biz, children }) {
  const value = useMemo(() => ({
    ...biz,
    api: (path) => `/api/${biz.key}${path}`,              // biz.api("/sales") → /api/sunny/sales
    to: (path = "") => `/${biz.key}${path}`,              // biz.to("/sales") → /sunny/sales
    itemLink: (id) => `/${biz.key}/${biz.item.page}?${biz.item.param}=${id}`,
    linkTo: (id) => (biz.link ? `/${biz.key}/${biz.link.page}?${biz.link.param}=${id}` : null),
  }), [biz]);
  return <BizContext.Provider value={value}>{children}</BizContext.Provider>;
}

/** The current business: { key, name, tagline, color, nav, item, api(), to(), itemLink() … } */
export function useBiz() {
  return useContext(BizContext);
}

const LAST = "felsmart.lastBusiness";

export function rememberBusiness(key) {
  try { localStorage.setItem(LAST, key); } catch { /* private mode: nothing to remember */ }
}

export function lastBusiness() {
  try { return localStorage.getItem(LAST); } catch { return null; }
}
