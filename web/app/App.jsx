import { lazy, Suspense, useMemo } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { PageLoader } from "../shared/components/ui.jsx";
import { BUSINESSES, BUSINESS_LIST } from "../businesses/index.js";
import { BizProvider, lastBusiness } from "./business.jsx";
import Layout from "./Layout.jsx";
import { ALWAYS, canDo, StaffSession, useStaff } from "./session.jsx";
import { AUDIT } from "../businesses/shared.js";
import Archive from "./pages/Archive.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import DocumentPage from "./pages/Document.jsx";
import Expenses from "./pages/Expenses.jsx";
import Proformas from "./pages/Proformas.jsx";
import Sales from "./pages/Sales.jsx";
import Settings from "./pages/Settings.jsx";
import ReceiptSign from "./pages/ReceiptSign.jsx";
import SignIn from "./pages/SignIn.jsx";

const Audit = lazy(() => import("./pages/Audit.jsx"));

// Felsmart's sale agreement link (the page loads only when someone opens one)
const AgreementSign = lazy(() => import("../businesses/felsmart/AgreementSign.jsx"));

// Pages every business has. Each business adds its own (Vehicles, Products, Farm, Rentals…) in businesses/<key>.
const SHARED_PAGES = { dashboard: Dashboard, sales: Sales, proformas: Proformas, expenses: Expenses, archive: Archive, settings: Settings };

// Businesses whose address changed: old links and bookmarks still arrive (FEL Sunny was first set up as "sony").
const RENAMED = { sony: "sunny" };

// Addresses are /<business>/<page>, e.g. /sunny/products or /agro/sales. Everything except /signin and the customers'
// receipt and agreement links (/r/..., /a/...) needs a sign-in.
export default function App() {
  const last = RENAMED[lastBusiness()] || lastBusiness();
  return (
    <Routes>
      <Route path="/signin" element={<SignIn />} />
      {/* a receipt sent to a customer to sign: open to anyone with the link, no sign-in */}
      <Route path="/r/:biz/:token" element={<ReceiptSign />} />
      {/* a Felsmart sale agreement sent to the buyer and witnesses to sign */}
      <Route path="/a/:biz/:token" element={<Suspense fallback={<PageLoader blocks={[90, 700]} />}><AgreementSign /></Suspense>} />
      <Route path="/:biz/*" element={<StaffSession><BusinessApp /></StaffSession>} />
      <Route path="*" element={<Navigate to={`/${BUSINESSES[last] ? last : BUSINESS_LIST[0].key}`} replace />} />
    </Routes>
  );
}

// The page a route belongs to, for its permission: "agreements/:id" is part of Agreements.
const pageOf = (path) => path.split("/")[0];

function BusinessApp() {
  const { biz } = useParams();
  const location = useLocation();
  const staff = useStaff();
  const base = BUSINESSES[biz];
  const config = useMemo(() => {
    if (!base) return null;
    // only the pages this person may open, plus the audit log for admins (just before Settings)
    const may = (to) => ALWAYS.includes(to) || canDo(staff, base.key, to, "view");
    const nav = base.nav.filter((n) => may(n.to));
    if (staff.is_admin) nav.splice(nav.findIndex((n) => n.to === "settings"), 0, AUDIT);
    return { ...base, nav };
  }, [base, staff]);
  if (RENAMED[biz]) return <Navigate to={location.pathname.replace(`/${biz}`, `/${RENAMED[biz]}`) + location.search} replace />;
  if (!config) return <Navigate to="/" replace />;
  // a business they weren't given: to the first one they were
  if (!staff.businesses.some((b) => b.key === biz)) {
    const first = staff.businesses[0]?.key;
    return first ? <Navigate to={`/${first}`} replace /> : <NoAccess />;
  }
  const all = { ...config.pages, ...SHARED_PAGES, ...(staff.is_admin ? { audit: Audit } : {}) };
  const pages = Object.fromEntries(Object.entries(all).filter(([path]) =>
    path === "audit" || ALWAYS.includes(path) || canDo(staff, config.key, pageOf(path), "view")));
  const home = config.nav[0].to;
  const docs = canDo(staff, config.key, ["sales", "proformas", "archive", "expenses"], "view");
  return (
    <BizProvider biz={config}>
      <Layout>
        {/* key: switching business starts every page fresh (filters, open windows) */}
        <Suspense fallback={<PageLoader blocks={[110, 420]} />}>
          <Routes key={config.key}>
            <Route index element={<Navigate to={home} replace />} />
            {Object.entries(pages).map(([path, Page]) => <Route key={path} path={path} element={<Page />} />)}
            {docs ? <Route path="documents/:id" element={<DocumentPage />} /> : null}
            {/* absolute: a relative "dashboard" from /sunny/customers would become /sunny/customers/dashboard, forever */}
            <Route path="*" element={<Navigate to={`/${config.key}/${home}`} replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </BizProvider>
  );
}

/** Signed in, but the admin hasn't given them any business yet. */
function NoAccess() {
  const staff = useStaff();
  return (
    <div className="full-center">
      <div className="stack" style={{ gap: 12, maxWidth: 420, textAlign: "center" }}>
        <h1 className="h3">No access yet</h1>
        <p className="muted">Your login works, but the admin hasn't given you access to any business. Ask them to set it in Settings → Staff accounts.</p>
        <button type="button" className="btn btn-dark" onClick={staff.signOut}>Sign out</button>
      </div>
    </div>
  );
}
