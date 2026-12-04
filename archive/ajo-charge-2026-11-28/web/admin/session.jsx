import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setSignedOutHandler } from "../shared/lib/api.js";
import { ErrorState, FullPageLoader } from "../shared/components/ui.jsx";

const StaffContext = createContext(null);

/** Checks the staff sign-in, keeps the sidebar counts fresh, and sends signed-out visitors to /signin. */
export function StaffSession({ children }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ staff: null, error: null });

  const toSignIn = useCallback(() => navigate("/signin", { replace: true }), [navigate]);

  const refresh = useCallback(async () => {
    try {
      const staff = await api.get("/api/admin/me");
      setState({ staff, error: null });
    } catch (error) {
      if (error.status !== 401) setState((s) => ({ ...s, error }));
    }
  }, []);

  useEffect(() => {
    setSignedOutHandler(toSignIn);
    refresh();
    const timer = setInterval(() => document.visibilityState === "visible" && refresh(), 30000);
    return () => {
      clearInterval(timer);
      setSignedOutHandler(null);
    };
  }, [refresh, toSignIn]);

  const signOut = useCallback(async () => {
    await api.post("/api/admin/logout").catch(() => {});
    toSignIn();
  }, [toSignIn]);

  if (!state.staff) {
    if (state.error) return <div className="full-center"><ErrorState error={state.error} onRetry={refresh} /></div>;
    return <FullPageLoader />;
  }
  return <StaffContext.Provider value={{ ...state.staff, refresh, signOut }}>{children}</StaffContext.Provider>;
}

/** The signed-in staff member: { name, email, counts, refresh, signOut } */
export function useStaff() {
  return useContext(StaffContext);
}
