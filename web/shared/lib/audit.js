// Telling the admin's Audit log what happened in the browser, where the server can't see it: printing (or saving as PDF
// from the print window), downloads, and copying or sending a signing link on WhatsApp. Never blocks or fails the page.
import { api } from "./api.js";

/** What's on screen to print, set by the page showing it: { business, what: "invoice INV-0042", ref_type, ref_id }. */
let subject = null;
export function setPrintSubject(s) {
  subject = s;
  return () => { if (subject === s) subject = null; };
}

/** kind: print | download | copy_link | whatsapp | share */
export function auditEvent(kind, info = {}) {
  api.post("/api/audit/event", { kind, ...info }).catch(() => {});
}

/** Once per app: every print (the button, Ctrl+P or the browser menu) goes in the audit log. */
let watching = false;
export function watchPrinting(fallback) {
  if (watching || typeof window === "undefined") return;
  watching = true;
  let last = 0;
  window.addEventListener("beforeprint", () => {
    if (Date.now() - last < 2000) return;   // some browsers fire it twice
    last = Date.now();
    auditEvent("print", subject || fallback());
  });
}
