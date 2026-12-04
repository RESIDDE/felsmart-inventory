import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { PageLoader } from "../shared/components/ui.jsx";
import { BUSINESSES, BUSINESS_LIST } from "../businesses/index.js";
import { BizProvider, lastBusiness } from "./business.jsx";
import Layout from "./Layout.jsx";
import { StaffSession } from "./session.jsx";
import Archive from "./pages/Archive.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import DocumentPage from "./pages/Document.jsx";
import Expenses from "./pages/Expenses.jsx";
import Proformas from "./pages/Proformas.jsx";
import Sales from "./pages/Sales.jsx";
import Settings from "./pages/Settings.jsx";
import ReceiptSign from "./pages/ReceiptSign.jsx";
import SignIn from "./pages/SignIn.jsx";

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

function BusinessApp() {
  const { biz } = useParams();
  const location = useLocation();
  const config = BUSINESSES[biz];
  if (RENAMED[biz]) return <Navigate to={location.pathname.replace(`/${biz}`, `/${RENAMED[biz]}`) + location.search} replace />;
  if (!config) return <Navigate to="/" replace />;
  const pages = { ...config.pages, ...SHARED_PAGES };
  const home = config.nav[0].to;
  return (
    <BizProvider biz={config}>
      <Layout>
        {/* key: switching business starts every page fresh (filters, open windows) */}
        <Suspense fallback={<PageLoader blocks={[110, 420]} />}>
          <Routes key={config.key}>
            <Route index element={<Navigate to={home} replace />} />
            {Object.entries(pages).map(([path, Page]) => <Route key={path} path={path} element={<Page />} />)}
            <Route path="documents/:id" element={<DocumentPage />} />
            {/* absolute: a relative "dashboard" from /sunny/customers would become /sunny/customers/dashboard, forever */}
            <Route path="*" element={<Navigate to={`/${config.key}/${home}`} replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </BizProvider>
  );
}
