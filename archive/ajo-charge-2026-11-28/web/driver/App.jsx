import { Navigate, Route, Routes } from "react-router-dom";
import { DriverSession } from "./session.jsx";
import Layout from "./Layout.jsx";
import SignIn from "./pages/SignIn.jsx";
import Home from "./pages/Home.jsx";
import Crew from "./pages/Crew.jsx";
import CrewTab from "./pages/CrewTab.jsx";
import Account from "./pages/Account.jsx";

// Driver app routes, all under /driver
export default function App() {
  return (
    <Routes>
      <Route path="/signin" element={<SignIn />} />
      <Route element={<DriverSession><Layout /></DriverSession>}>
        <Route index element={<Home />} />
        <Route path="crew" element={<Crew />} />
        <Route path="tab" element={<CrewTab />} />
        <Route path="account" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
