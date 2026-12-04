import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Icon from "../../shared/components/Icon.jsx";

/** A centred pop-up window. Closes with the X, the Escape key, or a click outside. */
export default function Dialog({ title, onClose, children, width = 480 }) {
  const closeRef = useRef(null);
  const boxRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    // Keep focus on a field inside the dialog that asked for it (autoFocus); otherwise focus the close button.
    if (!boxRef.current?.contains(document.activeElement)) closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  return createPortal(
    <div className="dialog-overlay" onMouseDown={() => onCloseRef.current()}>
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
