import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../../shared/components/Icon.jsx";

// Windows on screen, newest last. One can open on top of another (e.g. typing in a vehicle on a new proforma);
// Escape closes only the top one.
const stack = [];

/**
 * A centred pop-up window. Closes with the X, the Escape key, or a click outside.
 * Forms pass closeOnOutside={false} so a stray click doesn't lose what was typed.
 */
export default function Dialog({ title, onClose, children, width = 480, closeOnOutside = true }) {
  const closeRef = useRef(null);
  const boxRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeOnOutsideRef = useRef(closeOnOutside);
  closeOnOutsideRef.current = closeOnOutside;
  const [opener] = useState(() => document.activeElement);   // what had focus when it opened, to go back to

  useEffect(() => {
    const me = {};
    stack.push(me);
    // Start typing in the dialog's first field (or the one that asked for it with autoFocus). Only a dialog with no
    // fields focuses the close button, so a space typed straight away can't close a form and lose what was typed.
    if (!boxRef.current?.contains(document.activeElement) || document.activeElement === closeRef.current) {
      const field = boxRef.current?.querySelector(
        "form input:not([type=hidden]):not([disabled]):not([readonly]), form textarea:not([disabled]), form select:not([disabled])");
      (field || closeRef.current)?.focus();
    }
    const onKey = (e) => {
      if (e.key !== "Escape" || stack[stack.length - 1] !== me) return;
      // In a form, Escape inside a field only leaves the field (it is also how a suggestion list is dismissed),
      // so it can't throw away everything typed. A second Escape, with no field focused, closes the window.
      const el = document.activeElement;
      if (!closeOnOutsideRef.current && boxRef.current?.contains(el) && el.matches("input, textarea, select")) { el.blur(); return; }
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      stack.splice(stack.indexOf(me), 1);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (opener && opener.isConnected && opener !== document.body) opener.focus?.();
    };
  }, []);

  return createPortal(
    <div className="dialog-overlay" onMouseDown={() => closeOnOutside && onCloseRef.current()}>
      <div ref={boxRef} className="dialog" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2 className="title">{title}</h2>
          <button ref={closeRef} type="button" className="circle dialog-close" onClick={() => onCloseRef.current()} aria-label="Close">
            <Icon name="x" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
