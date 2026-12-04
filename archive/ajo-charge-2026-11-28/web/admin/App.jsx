import { Navigate, Route, Routes } from "react-router-dom";
import { StaffSession } from "./session.jsx";
import Layout from "./Layout.jsx";
import SignIn from "./pages/SignIn.jsx";
import Overview from "./pages/Overview.jsx";
import Scan from "./pages/Scan.jsx";
import Chargers from "./pages/Chargers.jsx";
import Crews from "./pages/Crews.jsx";
import Drivers from "./pages/Drivers.jsx";
import CrewTab from "./pages/CrewTab.jsx";
import Settings from "./pages/Settings.jsx";
import Customers from "./pages/Customers.jsx";
import Reports from "./pages/Reports.jsx";

// Admin dashboard routes, all under /admin
export default function App() {
  return (
    <Routes>
      <Route path="/signin" element={<SignIn />} />
      <Route element={<StaffSession><Layout /></StaffSession>}>
        <Route index element={<Overview />} />
        <Route path="scan" element={<Scan />} />
        <Route path="chargers" element={<Chargers />} />
        <Route path="crews" element={<Crews />} />
        <Route path="drivers" element={<Drivers />} />
        <Route path="customers" element={<Customers />} />
        <Route path="crew-tab" element={<CrewTab />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
