// Scroll behaviour for the public website. Everything here does nothing for people who ask
// their device for reduced motion: the page simply shows in its finished state.
import { useEffect, useRef, useState } from "react";

export function reducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Calls fn at most once per animation frame while the page scrolls or resizes. */
function useScrollFrame(fn, deps) {
  useEffect(() => {
    let frame = 0;
    const run = () => { frame = 0; fn(); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(run); };
    run();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** "dark" or "light": the kind of section under the floating nav, so the nav can match it. */
export function useNavTone(offset = 40) {
  const [tone, setTone] = useState("dark");
  useScrollFrame(() => {
    for (const el of document.querySelectorAll("[data-nav]")) {
      const r = el.getBoundingClientRect();
      if (r.top <= offset && r.bottom > offset) {
        setTone(el.dataset.nav);
        return;
      }
    }
  }, [offset]);
  return tone;
}

/** Fades each .lp-reveal element up into place the first time it scrolls into view. */
export function useReveal() {
  useEffect(() => {
    if (reducedMotion() || !("IntersectionObserver" in window)) return undefined;
    const root = document.documentElement;
    root.classList.add("lp-anim");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.12 });
    document.querySelectorAll(".lp-reveal:not(.in)").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/** Which of several steps is crossing the middle of the screen. Returns [active, refFor(i)]. */
export function useActiveStep() {
  const els = useRef([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return undefined;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(Number(e.target.dataset.step));
    }, { rootMargin: "-48% 0px -48% 0px" });
    els.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  return [active, (i) => (el) => { els.current[i] = el; }];
}

/** 0 → 1 as a block scrolls from the bottom of the screen up past the middle (1 straight away with reduced motion). */
export function useScrollProgress(ref) {
  const [p, setP] = useState(() => (reducedMotion() ? 1 : 0));
  useScrollFrame(() => {
    if (reducedMotion() || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const vh = window.innerHeight;
    const start = vh * 0.88;   // block's top here → 0
    const end = vh * 0.5;      // block's bottom here → 1
    const value = (start - r.top) / (start - end + r.height);
    setP(Math.round(Math.max(0, Math.min(1, value)) * 200) / 200);
  }, []);
  return p;
}
