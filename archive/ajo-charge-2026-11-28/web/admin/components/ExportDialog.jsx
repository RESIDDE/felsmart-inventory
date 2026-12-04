import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import Dialog from "./Dialog.jsx";

const SECTIONS = [
  ["rankings", "Crews, top drivers and top customers"],
  ["charges", "Every charge"],
  ["tabs", "Crew Tab ledger"],
  ["free_days", "Free Days"],
  ["rewards", "Customer rewards"],
  ["activity", "Activity log"],
  ["prices", "Price history"],
];
const FORMATS = [
  ["pdf", "PDF", "Full report. Letterhead and watermark on every page.", "file"],
  ["docx", "Word", "Full report as a .docx you can edit.", "file"],
  ["png", "PNG image", "One-page summary. Good for WhatsApp.", "image"],
];

export default function ExportDialog({ report, onClose }) {
  const toast = useToast();
  const [sections, setSections] = useState(Object.fromEntries(SECTIONS.map(([k]) => [k, true])));
  const [busy, setBusy] = useState(null);
  const co = report.company;
  const count = (key) => (key === "rankings" ? report.crews.length : report.tables[key].length);

  async function go(format) {
    setBusy(format);
    try {
      const { exportReport } = await import("../reports/exportDocs.js");
      await exportReport(format, report, sections);
      toast.success(`Report downloaded as ${format === "docx" ? "Word" : format.toUpperCase()}.`);
    } catch (e) {
      toast.error(`Couldn't create the report: ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog title="Export report" onClose={onClose} width={600}>
      <div className="letterhead-preview" aria-hidden="true">
        <div className="between" style={{ alignItems: "flex-start" }}>
          <div className="stack-sm">
            <img src="/brand/felsmart-logo.png" alt="" />
            <span className="lp-product">AJO CHARGE · STATION REPORT</span>
          </div>
          <div className="lp-company">
            <b>{co.name}</b>
            {co.address ? <span>{co.address}</span> : null}
            {[co.phone, co.email].filter(Boolean).length ? <span>{[co.phone, co.email].filter(Boolean).join(" · ")}</span> : null}
            {co.website ? <span>{co.website}</span> : null}
          </div>
        </div>
        <div className="lp-rule" />
        <b className="lp-title">Station report</b>
        <span className="lp-range">{report.range.label}</span>
        <svg className="lp-mark" viewBox="-12 -8 184 192"><polygon points="40,0 62,0 21,176 0,176" /><polygon points="75,0 96,0 56,176 34,176" /><polygon points="110,0 158,0 118,176 70,176" /></svg>
      </div>

      {!co.address || !co.phone ? (
        <div className="confirm-box warn">
          <p className="small">Your letterhead has no {!co.address ? "address" : "phone number"} yet. <Link to="/settings" onClick={onClose}>Add company details</Link></p>
        </div>
      ) : null}

      <section className="dialog-section">
        <span className="dialog-label">Include</span>
        <div className="export-sections">
          <label className="check"><input type="checkbox" checked disabled /><span>Summary and charts</span></label>
          {SECTIONS.map(([key, label]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={sections[key]} onChange={(e) => setSections({ ...sections, [key]: e.target.checked })} />
              <span>{label} <small className="muted">({count(key).toLocaleString()})</small></span>
            </label>
          ))}
        </div>
      </section>

      <section className="dialog-section">
        <span className="dialog-label">Download as</span>
        <div className="export-formats">
          {FORMATS.map(([format, label, note, icon]) => (
            <button key={format} type="button" className="export-format" disabled={!!busy} onClick={() => go(format)}>
              <span className={`icon-tile sm ${format === "pdf" ? "rose" : format === "docx" ? "night" : "amber"}`}>
                {busy === format ? <Spinner /> : <Icon name={icon} size={20} />}
              </span>
              <span className="stack-sm"><b>{label}</b><span className="muted xsmall">{note}</span></span>
              <Icon name="download" size={18} />
            </button>
          ))}
        </div>
      </section>
    </Dialog>
  );
}
