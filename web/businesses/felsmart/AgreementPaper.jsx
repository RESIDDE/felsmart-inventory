// A vehicle sale agreement on white A4 paper, drawn from the copy frozen when it was made, with the four signature
// places (seller, buyer, witness 1, witness 2). Staff print it; the buyer and witnesses see the same paper on the link.
import { amountInWords, date, dateTime, naira } from "../../shared/lib/format.js";
import { useRef } from "react";
import { useBiz } from "../../app/business.jsx";
import { LetterFoot, LetterHead, useOnePage } from "../../app/components/Letterhead.jsx";
import Stamp from "../../app/components/Stamp.jsx";

export const ROLES = { seller: "Seller", buyer: "Buyer", witness1: "Witness 1", witness2: "Witness 2" };

export default function AgreementPaper({ a, full = false }) {
  const biz = useBiz();
  const ref = useRef(null);
  const d = a.data;
  const c = d.company || {};
  const v = d.vehicle;
  const m = d.money;
  const b = d.buyer;
  const sigs = a.signatures || {};
  useOnePage(ref, true, [a]);   // always one A4 page, however long the terms
  const specs = [
    ["Make and model", [v.make, v.model, v.trim].filter(Boolean).join(" ")], ["Year", v.year], ["Colour", v.color],
    ["Chassis / VIN", v.vin], ["Engine number", v.engine_no], ["Plate number", v.plate], ["Mileage", v.mileage],
    ["Condition", v.condition], ["Body", v.body_type], ["Transmission", v.transmission], ["Fuel", v.fuel],
    ["Engine", v.engine_size], ["Customs", v.customs], ["Keys", v.keys], ["Stock number", v.stock_no],
  ].filter(([, x]) => x !== null && x !== undefined && x !== "");

  return (
    <article ref={ref} className={`paper paper-agreement one-page${biz.letterhead ? ` lh-${biz.letterhead.style}` : ""}${a.status === "void" ? " is-void" : ""}${full ? " paper-full" : ""}`}
      aria-label={`Vehicle sale agreement ${a.agreement_no}`} style={{ "--p-red": biz.key === "felsmart" ? "#FF3A20" : biz.color }}>
      {a.status === "void" ? <div className="paper-void" aria-hidden="true">VOID</div> : null}
      <div className="paper-fit">
        <LetterHead c={c} logo={d.logo} title="Vehicle sale agreement"
          rows={[["No.", a.agreement_no], ["Date", date(a.agreed_on)], ["Invoice", m.invoice_no]]} />

        <p className="agr-intro">
          This agreement is made on <b>{date(a.agreed_on)}</b> between <b>{c.name || biz.name}</b>
          {c.address ? <>, of {c.address}</> : null}{c.rc_number ? <> (RC {c.rc_number})</> : null} (the <b>Seller</b>), and{" "}
          <b>{b.name}</b>, of {b.address}{b.id_type ? <> ({b.id_type} {b.id_number})</> : null}{b.phone ? <>, phone {b.phone}</> : null} (the <b>Buyer</b>).
        </p>

        <section className="agr-section">
          <h3><span>1</span>The vehicle</h3>
          <dl className="agr-specs">
            {specs.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}
          </dl>
        </section>

        <section className="agr-section">
          <h3><span>2</span>Price and payment</h3>
          <dl className="agr-money">
            <div className="agr-price"><dt>Agreed price of the vehicle</dt><dd><b>{naira(m.price)}</b><small>{amountInWords(m.price)}</small></dd></div>
            <div><dt>Paid at signing</dt><dd>{naira(m.paid_to_date)}</dd></div>
            <div><dt>Balance</dt><dd>{m.balance > 0 ? <b>{naira(m.balance)}</b> : "Paid in full"}</dd></div>
          </dl>
          <p className="agr-small">
            Invoice {m.invoice_no} of {date(m.sold_on)}, total {naira(m.invoice_total)}
            {m.others?.length ? <>, which also covers {m.others.map((o) => `${o.description} (${naira(o.amount)})`).join(", ")}</> : null}.
            {m.plan?.length && m.balance > 0 ? <> Balance payable: {m.plan.map((r) => `${r.label} ${naira(r.amount)} by ${date(r.due_on)}`).join("; ")}.</> : null}
          </p>
        </section>

        <section className="agr-section">
          <h3><span>3</span>Delivery and papers</h3>
          <p>{d.delivery ? <>Delivery: {d.delivery}. </> : null}
            {d.papers?.length ? <>The Seller hands over the following with the vehicle: {d.papers.join(", ")}.</>
              : "No vehicle papers are listed as handed over."}</p>
        </section>

        <section className="agr-section">
          <h3><span>4</span>Terms</h3>
          <ol className="agr-terms">{d.terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
        </section>

        <section className="agr-section agr-signs">
          <h3><span>5</span>Signatures <em>Signed by the parties, in the presence of the witnesses.</em></h3>
          <div className="agr-sign-grid">
            {Object.entries(ROLES).map(([role, label]) => (
              <SignBox key={role} role={role} label={label} s={sigs[role]} company={c.name || biz.name} buyer={b.name}
                stamp={role === "seller" && a.status !== "void" ? <Stamp c={c} className="stamp-agr" /> : null} />
            ))}
          </div>
        </section>

        {a.status === "void" ? <p className="paper-void-note">This agreement was voided: {a.void_reason}</p> : null}
        <LetterFoot c={c} meta={`${a.agreement_no} · made by ${d.issued_by} on ${dateTime(a.created_at)}`} />
      </div>
    </article>
  );
}

function SignBox({ role, label, s, company, buyer, stamp }) {
  const witness = role.startsWith("witness");
  const who = role === "seller" ? `For and on behalf of ${company}` : role === "buyer" ? buyer : "";
  return (
    <div className={`agr-sign${s ? " is-signed" : ""}`}>
      <span className="paper-label">{label}</span>
      <div className="agr-sign-line">{stamp}{s ? <img src={s.signature} alt={`Signature of ${s.name}`} /> : null}</div>
      <dl>
        <div><dt>Name</dt><dd>{s ? s.name : role === "buyer" ? buyer : ""}</dd></div>
        {role === "seller" ? <div><dt>Position</dt><dd>{s?.occupation || ""}</dd></div> : null}
        {witness ? <div><dt>Address</dt><dd>{s?.address || ""}</dd></div> : null}
        {witness ? <div><dt>Occupation</dt><dd>{s?.occupation || ""}</dd></div> : null}
        {witness ? <div><dt>Phone</dt><dd>{s?.phone || ""}</dd></div> : null}
        <div><dt>Date</dt><dd>{s ? `${dateTime(s.signed_at)} (e-signed)` : ""}</dd></div>
      </dl>
      {who && role === "seller" ? <small>{who}</small> : null}
    </div>
  );
}
