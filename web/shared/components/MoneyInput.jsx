// A naira amount that shows its commas as it's typed (25,000,000), while the form keeps just the digits ("25000000").
// The cursor stays after the same digit when a comma appears or goes.
import { useLayoutEffect, useRef } from "react";

const digits = (s) => String(s ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
const withCommas = (d) => (d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "");

export default function MoneyInput({ value, onChange, className = "input sm", ...rest }) {
  const ref = useRef(null);
  const caret = useRef(null);   // how many digits come before the cursor, after a change
  const shown = withCommas(digits(value));

  useLayoutEffect(() => {
    const el = ref.current;
    if (caret.current === null || !el || document.activeElement !== el) return;
    let seen = 0;
    let pos = 0;
    while (pos < shown.length && seen < caret.current) { if (/\d/.test(shown[pos])) seen++; pos++; }
    el.setSelectionRange(pos, pos);
    caret.current = null;
  }, [shown]);

  return (
    <input ref={ref} className={className} inputMode="numeric" autoComplete="off" value={shown} {...rest}
      onChange={(e) => {
        const el = e.target;
        caret.current = digits(el.value.slice(0, el.selectionStart ?? el.value.length)).length;
        onChange(digits(el.value));
      }} />
  );
}
