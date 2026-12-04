// The driver's QR code ("charge pass"). The attendant scans it to record a charge.
// It changes every 30 seconds, so a screenshot can't be reused.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../../shared/components/Icon.jsx";
import ModernQR from "../../shared/components/ModernQR.jsx";
import { Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";

/** Fetches the current code and refreshes it the moment it expires. */
export function usePass(active = true) {
  const [pass, setPass] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!active) return undefined;
    let timer;
    let alive = true;
    async function load() {
      clearTimeout(timer);
      try {
        const p = await api.get("/api/driver/pass");
        if (!alive) return;
        setPass({ ...p, expiresAt: Date.now() + p.expires_in * 1000 });
        setError(null);
        timer = setTimeout(load, Math.max(1, p.expires_in) * 1000 + 250);
      } catch (e) {
        if (!alive) return;
        setError(e);
        timer = setTimeout(load, 5000);
      }
    }
    load();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);

  const left = pass ? Math.max(0, Math.ceil((pass.expiresAt - now) / 1000)) : 0;
  return { pass, error, left };
}

/** The QR code in its white rounded frame, with the refresh countdown under it. */
export function PassCode({ pass, left, error, size = 220 }) {
  return (
    <div className="pass-code">
      <div className="qr-frame" style={{ "--qr": `${size}px` }}>
        {pass ? (
          <ModernQR key={pass.token} value={pass.token} size={size} label="Your Ajo Charge QR code" className="qr-fade" />
        ) : (
          <div className="qr-placeholder">{error ? <Icon name="alert" size={28} /> : <Spinner />}</div>
        )}
      </div>
      {error && !pass ? (
        <span className="pass-timer-text">Can't load your code. Check your connection.</span>
      ) : (
        <div className="pass-timer" aria-live="off">
          <div className="pass-timer-bar"><span style={{ width: `${pass ? (left / pass.window) * 100 : 0}%` }} /></div>
          <span className="pass-timer-text">{pass ? `New code in ${left}s` : "Loading your code…"}</span>
        </div>
      )}
    </div>
  );
}

/** Desktop: the QR code as a card on the home page. */
export function PassCard({ driver }) {
  const { pass, error, left } = usePass(true);
  return (
    <section className="card pass-card" aria-label="Your QR code">
      <div className="chart-head">
        <div className="card-title">
          <span className="icon-tile orange"><Icon name="qr" size={24} /></span>
          <h2>My QR code</h2>
        </div>
        <span className="period">Show at the counter</span>
      </div>
      <PassCode pass={pass} left={left} error={error} size={200} />
      <p className="pass-note">The attendant scans this to start your charge. It works out Free Days and Crew Tab for you.</p>
      <span className="pass-plate">{driver.name} · {driver.plate}</span>
    </section>
  );
}

/** Header button that pops the QR code up (the main way in on phones). */
export function PassButton({ driver }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="circle pass-btn" onClick={() => setOpen(true)} aria-label="Show my QR code" title="My QR code">
        <Icon name="qr" size={22} />
      </button>
      {open ? <PassSheet driver={driver} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PassSheet({ driver, onClose }) {
  const { pass, error, left } = usePass(true);
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div className="pass-overlay" onClick={onClose}>
      <div className="pass-sheet" role="dialog" aria-modal="true" aria-label="Your QR code" onClick={(e) => e.stopPropagation()}>
        <div className="between">
          <div className="stack-sm">
            <h2 className="title">My QR code</h2>
            <span className="muted small">Show this to the attendant</span>
          </div>
          <button ref={closeRef} type="button" className="circle pass-close" onClick={onClose} aria-label="Close">
            <Icon name="x" size={20} />
          </button>
        </div>
        <PassCode pass={pass} left={left} error={error} size={236} />
        <span className="pass-plate">{driver.name} · {driver.plate}</span>
      </div>
    </div>,
    document.body,
  );
}
