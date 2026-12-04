import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setSignedOutHandler } from "../shared/lib/api.js";
import { ErrorState, FullPageLoader } from "../shared/components/ui.jsx";

const DriverContext = createContext(null);

/** Loads the signed-in driver's data, refreshes it every 30 s, and sends signed-out visitors to /signin. */
export function DriverSession({ children }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ data: null, error: null });

  const toSignIn = useCallback(() => navigate("/signin", { replace: true }), [navigate]);

  const load = useCallback(async () => {
    try {
      const data = await api.get("/api/driver/me");
      setState({ data, error: null });
      return data;
    } catch (error) {
      if (error.status !== 401) setState((s) => ({ ...s, error }));
      return null;
    }
  }, []);

  useEffect(() => {
    setSignedOutHandler(toSignIn);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 30000);
    return () => {
      clearInterval(timer);
      setSignedOutHandler(null);
    };
  }, [load, toSignIn]);

  const signOut = useCallback(async () => {
    await api.post("/api/driver/logout").catch(() => {});
    toSignIn();
  }, [toSignIn]);

  if (!state.data) {
    if (state.error) return <div className="full-center"><ErrorState error={state.error} onRetry={load} /></div>;
    return <FullPageLoader />;
  }
  return <DriverContext.Provider value={{ ...state.data, reload: load, signOut }}>{children}</DriverContext.Provider>;
}

/** Everything the server knows about the signed-in driver (see driver_view in server/ajo/views.py). */
export function useDriver() {
  return useContext(DriverContext);
}
