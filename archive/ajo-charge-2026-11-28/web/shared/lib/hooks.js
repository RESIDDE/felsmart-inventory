import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

/** Sets the browser tab title. */
export function usePageTitle(title, app = "Ajo Charge") {
  useEffect(() => {
    document.title = title ? `${title} · ${app}` : app;
  }, [title, app]);
}

function editingAForm() {
  const el = document.activeElement;
  return !!(el && el.closest && el.closest("form") && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
}

/**
 * Loads JSON from the API and refreshes it every `interval` ms while the tab is visible.
 * Refreshing pauses while someone is typing in a form so their dropdowns don't jump.
 */
export function usePolling(url, interval = 20000) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const data = await api.get(url);
      if (alive.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (alive.current) setState((s) => ({ ...s, error, loading: false }));
      return null;
    }
  }, [url]);

  useEffect(() => {
    alive.current = true;
    reload();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !editingAForm()) reload();
    }, interval);
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload, interval]);

  return { ...state, reload };
}

/** True while the CSS media query matches, e.g. useMediaQuery("(min-width: 900px)"). */
export function useMediaQuery(query) {
  const get = () => typeof window !== "undefined" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/** Seconds counting down to zero, restarted whenever `start` changes. */
export function useCountdown(start) {
  const [left, setLeft] = useState(start);
  useEffect(() => {
    setLeft(start);
    if (start == null) return undefined;
    const began = Date.now();
    const t = setInterval(() => setLeft(Math.max(0, start - Math.floor((Date.now() - began) / 1000))), 1000);
    return () => clearInterval(t);
  }, [start]);
  return left;
}
