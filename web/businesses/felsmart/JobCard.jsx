// A repair job card on the Felsmart letterhead, to print when the car is booked in (the customer signs that they left
// it, and what it was like) or when it's collected. Drawn from the job as it is now.
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { date, dateTime, naira } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { setPrintSubject } from "../../shared/lib/audit.js";
import { useBiz } from "../../app/business.jsx";
import { Loaded, PageHeader, Toggle } from "../../app/components/common.jsx";
import { LetterFoot, LetterHead } from "../../app/components/Letterhead.jsx";
import { CompanySign } from "../../app/components/Stamp.jsx";
import { STATUS_WORD } from "./Repairs.jsx";

const KIND_WORD = { part: "Part", labour: "Labour", other: "Other" };

export default function JobCard() {
  const biz = useBiz();
  const { id } = useParams();
  const state = usePolling(biz.api(`/repairs/${id}/card`), 60000);
  const navigate = useNavigate();
  const location = useLocation();
  const j = state.data?.job;
  usePageTitle(j ? `Job card ${j.job_no} - ${j.customer_name}` : "Job card", biz.name);
  useEffect(() => (j ? setPrintSubject({ business: biz.key, what: `job card ${j.job_no}`, ref_type: "repair", ref_id: j.id }) : undefined),
    [j?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // stamp and signature on the printed card; just for this print (a job card isn't an archived document)
  const [show, setShow] = useState({ stamp: true, signature: true });
  const back = () => (location.key !== "default" ? navigate(-1) : navigate(biz.to(`/repairs?job=${id}`)));
  return (
    <>
      <PageHeader title={j ? `Job card ${j.job_no}` : "Job card"}>
        <button type="button" className="btn" onClick={back}><Icon name="arrowLeft" size={18} />Back</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!j}><Icon name="printer" size={18} />Print or save as PDF</button>
      </PageHeader>
      <Loaded state={state} blocks={[900]}>
        {(d) => (
          <div className="doc-page">
            <div className="card show-card">
              <span className="field-label">On this job card</span>
              <div className="row wrap show-toggles">
                <Toggle small checked={show.stamp} label="Company stamp" onChange={(on) => setShow({ ...show, stamp: on })} />
                {d.signature ? <Toggle small checked={show.signature} label="Company signature" onChange={(on) => setShow({ ...show, signature: on })} /> : null}
              </div>
            </div>
            <JobPaper d={d} show={show} />
          </div>
        )}
      </Loaded>
    </>
  );
}

function JobPaper({ d, show }) {
  const biz = useBiz();
  const ref = useRef(null);
  const j = d.job;
  const c = d.company || {};
  const rule = biz.key === "felsmart" ? "#FF3A20" : biz.color;
  const rows = [["Job no.", j.job_no], ["Date in", date(j.received_on)], ["Promised", j.promised_on ? date(j.promised_on) : null],
    ["Status", STATUS_WORD[j.status]]];
  const car = [
    ["Make and model", [j.year, j.make, j.model].filter(Boolean).join(" ")], ["Colour", j.color], ["Plate number", j.plate],
    ["Chassis / VIN", j.vin], ["Mileage", j.mileage != null ? `${j.mileage.toLocaleString("en-GB")} km` : null], ["Fuel / charge", j.fuel_level],
  ];
  return (
    <article ref={ref} className={`paper paper-jobcard${biz.letterhead ? ` lh-${biz.letterhead.style}` : ""}`} aria-label={`Job card ${j.job_no}`}
      style={{ "--p-red": rule }}>
      <div className="paper-fit">
        <LetterHead c={c} logo={d.logo} title="Job card" rows={rows} />

        <section className="paper-parties">
          <div className="paper-party">
            <span className="paper-label">Customer</span>
            <b>{j.customer_name}</b>
            {j.customer_phone || j.customer_email ? <span>{[j.customer_phone, j.customer_email].filter(Boolean).join("  ·  ")}</span> : null}
          </div>
          <div className="paper-party">
            <span className="paper-label">Vehicle</span>
            <dl className="job-car">
              {car.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}
            </dl>
          </div>
        </section>

        <section className="paper-note"><span className="paper-label">Customer's complaint</span><p>{j.complaint}</p></section>
        {j.diagnosis ? <section className="paper-note"><span className="paper-label">Diagnosis</span><p>{j.diagnosis}</p></section> : null}
        {j.work_done ? <section className="paper-note"><span className="paper-label">Work done</span><p>{j.work_done}</p></section> : null}

        {j.lines.length ? (
          <>
            <table className="paper-table">
              <thead><tr><th className="n">#</th><th>Parts and labour</th><th className="right">Qty / hrs</th><th className="right">Price</th><th className="right">Amount</th></tr></thead>
              <tbody>
                {j.lines.map((l, i) => (
                  <tr key={l.id}>
                    <td className="n">{i + 1}</td>
                    <td><b>{l.description}</b><small>{KIND_WORD[l.kind]}</small></td>
                    <td className="right">{l.qty}</td>
                    <td className="right">{naira(l.unit_price)}</td>
                    <td className="right">{naira(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="paper-sum">
              <div className="paper-words">
                <span className="paper-label">{j.invoice ? `Invoiced on ${j.invoice.invoice_no}` : "Estimate"}</span>
                <p>{j.invoice ? "The invoice shows the final amount, with any VAT or discount." : "Prices may change if more work is found; the customer is told first."}</p>
              </div>
              <dl className="paper-totals">
                <div><dt>Parts</dt><dd>{naira(j.parts)}</dd></div>
                <div><dt>Labour and other</dt><dd>{naira(j.estimate - j.parts)}</dd></div>
                <div className="grand"><dt>{j.invoice ? "Total (before VAT)" : "Estimate"}</dt><dd>{naira(j.estimate)}</dd></div>
              </dl>
            </div>
          </>
        ) : null}

        {j.notes ? <section className="paper-note"><span className="paper-label">Notes at check-in</span><p>{j.notes}</p></section> : null}
        <section className="paper-note">
          <span className="paper-label">Terms</span>
          <p>The vehicle is left at the owner's risk. Valuables should be removed. Extra work beyond this job card is done only with the
            customer's approval. The vehicle is released when the invoice is paid.</p>
        </section>

        <div className="paper-sign">
          <div className="paper-sign-co"><span><CompanySign c={c} stamp={show.stamp} signature={show.signature} src={d.signature} /></span>For {c.name}{j.technician ? ` · technician: ${j.technician}` : ""}</div>
          <div><span />Customer's signature (car left)</div>
          <div><span />Customer's signature (car collected)</div>
        </div>
        <LetterFoot c={c} meta={`${j.job_no} · booked in by ${j.created_by} · printed ${dateTime(localStamp())}`} />
      </div>
    </article>
  );
}

// now as "YYYY-MM-DDTHH:MM" in local time (toISOString would give UTC, an hour behind in Lagos)
function localStamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
