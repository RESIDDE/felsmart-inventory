import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, forgetSession, setSignedOutHandler } from "../shared/lib/api.js";
import { ErrorState, FullPageLoader } from "../shared/components/ui.jsx";

const StaffContext = createContext(null);

/**
 * Checks the staff sign-in (one sign-in for every business) and sends signed-out visitors to /signin.
 * `version` goes up whenever a page saves something, so the side bar refreshes its badge numbers.
 */
export function StaffSession({ children }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ staff: null, error: null });
  const [version, setVersion] = useState(0);

  const toSignIn = useCallback(() => navigate("/signin", { replace: true }), [navigate]);

  const load = useCallback(async () => {
    try {
      const staff = await api.get("/api/me");
      setState({ staff, error: null });
    } catch (error) {
      if (error.status !== 401) setState((s) => ({ ...s, error }));
    }
  }, []);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    setSignedOutHandler(toSignIn);
    load();
    return () => setSignedOutHandler(null);
  }, [load, toSignIn]);

  const signOut = useCallback(async () => {
    await api.post("/api/logout").catch(() => {});
    forgetSession();
    toSignIn();
  }, [toSignIn]);

  if (!state.staff) {
    if (state.error) return <div className="full-center"><ErrorState error={state.error} onRetry={load} /></div>;
    return <FullPageLoader />;
  }
  return <StaffContext.Provider value={{ ...state.staff, version, refresh, signOut }}>{children}</StaffContext.Provider>;
}

/** The signed-in staff member: { id, name, email, businesses, version, refresh, signOut } */
export function useStaff() {
  return useContext(StaffContext);
}
