// Felsmart's vehicle agreements on white A4 paper, drawn from the copy frozen when each was made. Staff print them;
// the other parties see the same paper on the link. Always one page.
//   sale      Vehicle sale and payment agreement: Felsmart sells, to the buyer; price, payments and balance dates
//   transfer  Transfer of ownership agreement: an owner transfers a vehicle to a buyer, Felsmart arranging it as agent
import { amountInWords, date, dateTime, naira } from "../../shared/lib/format.js";
import { useRef } from "react";
import { useBiz } from "../../app/business.jsx";
import { LetterFoot, LetterHead, useOnePage } from "../../app/components/Letterhead.jsx";
import Stamp from "../../app/components/Stamp.jsx";
import { KINDS, kindOf } from "./agreementKinds.js";

export const ROLES = KINDS.sale.roles;

export default function AgreementPaper({ a, full = false }) {
  const biz = useBiz();
  const ref = useRef(null);
  const kind = kindOf(a);
  useOnePage(ref, true, [a]);   // always one A4 page, however long the terms
  const d = a.data;
  const c = d.company || {};
  const transfer = kind.key === "transfer";
  return (
    <article ref={ref} className={`paper paper-agreement one-page${biz.letterhead ? ` lh-${biz.letterhead.style}` : ""}${a.status === "void" ? " is-void" : ""}${full ? " paper-full" : ""}`}
      aria-label={`${kind.title} ${a.agreement_no}`} style={{ "--p-red": biz.key === "felsmart" ? "#FF3A20" : biz.color }}>
      {a.status === "void" ? <div className="paper-void" aria-hidden="true">VOID</div> : null}
      <div className="paper-fit">
        <LetterHead c={c} logo={d.logo} title={kind.title}
          rows={transfer ? [["No.", a.agreement_no], ["Date", date(a.agreed_on)], ["Transfer date", date(d.transfer_on)]]
            : [["No.", a.agreement_no], ["Date", date(a.agreed_on)], ["Invoice", d.money.invoice_no]]} />
        {transfer ? <TransferBody a={a} c={c} /> : <SaleBody a={a} c={c} />}
        {a.status === "void" ? <p className="paper-void-note">This agreement was voided: {a.void_reason}</p> : null}
        <LetterFoot c={c} meta={`${a.agreement_no} · made by ${d.issued_by} on ${dateTime(a.created_at)}`} />
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- sale and payment

function SaleBody({ a, c }) {
  const biz = useBiz();
  const d = a.data;
  const m = d.money;
  const b = d.buyer;
  return (
    <>
      <p className="agr-intro">
        This agreement is made on <b>{date(a.agreed_on)}</b> between <b>{c.name || biz.name}</b>
        {c.address ? <>, of {c.address}</> : null}{c.rc_number ? <> (RC {c.rc_number})</> : null} (the <b>Seller</b>), and{" "}
        <Party p={b} /> (the <b>Buyer</b>).
      </p>
      <Vehicle v={d.vehicle} n={1} />
      <section className="agr-section">
        <h3><span>2</span>Price and payment</h3>
        <dl className="agr-money">
          <div className="agr-price"><dt>Agreed price of the vehicle</dt><dd><b>{naira(m.price)}</b><small>{amountInWords(m.price)}</small></dd></div>
          <div><dt>Paid at signing</dt><dd>{naira(m.paid_to_date)}</dd></div>
          <div><dt>Balance</dt><dd>{m.balance > 0 ? <b>{naira(m.balance)}</b> : "Paid in full"}</dd></div>
        </dl>
        {m.schedule ? (
          <div className="agr-pay">
            <div>
              <span className="paper-label">Payments received</span>
              {m.payments.length ? (
                <table className="agr-table">
                  <thead><tr><th>Date</th><th>Receipt</th><th>Method</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {m.payments.map((p) => <tr key={p.receipt_no}><td>{date(p.paid_on)}</td><td>{p.receipt_no}</td><td>{p.method}</td><td className="num">{naira(p.amount)}</td></tr>)}
                  </tbody>
                  {m.payments.length > 1 ? <tfoot><tr><td colSpan={3}>Total received</td><td className="num">{naira(m.paid_to_date)}</td></tr></tfoot> : null}
                </table>
              ) : <p className="agr-none">None at signing.</p>}
            </div>
            <Balance m={m} paid={<>The Buyer has paid the full amount of invoice {m.invoice_no}, {naira(m.invoice_total)}
              {m.paid_in_full_on ? <>, the last payment received on {date(m.paid_in_full_on)}</> : null}. Nothing more is owed on it.</>} />
          </div>
        ) : null}
        <p className="agr-small">
          Invoice {m.invoice_no} of {date(m.sold_on)}, total {naira(m.invoice_total)}
          {m.others?.length ? <>, which also covers {m.others.map((o) => `${o.description} (${naira(o.amount)})`).join(", ")}</> : null}.
          {!m.schedule && m.plan?.length && m.balance > 0 ? <> Balance payable: {m.plan.map((r) => `${r.label} ${naira(r.amount)} by ${date(r.due_on)}`).join("; ")}.</> : null}
          {m.payment_note ? <> {sentence(m.payment_note)}</> : null}
        </p>
      </section>
      <section className="agr-section">
        <h3><span>3</span>Delivery and papers</h3>
        <p>{d.delivery ? <>Delivery: {d.delivery}. </> : null}
          {d.papers?.length ? <>The Seller hands over the following with the vehicle: {d.papers.join(", ")}.</>
            : "No vehicle papers are listed as handed over."}</p>
      </section>
      <Terms terms={d.terms} n={4} />
      <Signatures a={a} c={c} n={5} />
    </>
  );
}

// ---------------------------------------------------------------- transfer of ownership

const FEE_PAYER = { owner: "the Owner", buyer: "the Buyer" };

function TransferBody({ a, c }) {
  const biz = useBiz();
  const d = a.data;
  const m = d.money;
  const fee = m.fee;
  const company = c.name || biz.name;
  return (
    <>
      <p className="agr-intro">
        This agreement is made on <b>{date(a.agreed_on)}</b> between <Party p={d.owner} /> (the <b>Owner</b>), and{" "}
        <Party p={d.buyer} /> (the <b>Buyer</b>). The sale was arranged by <b>{company}</b>
        {c.address ? <>, of {c.address}</> : null}{c.rc_number ? <> (RC {c.rc_number})</> : null}, acting as agent (<b>Felsmart</b>).
      </p>
      <Vehicle v={d.vehicle} n={1} />
      <section className="agr-section">
        <h3><span>2</span>Price, payment and fee</h3>
        <dl className={`agr-money${fee.paid_by === "buyer" ? " four" : ""}`}>
          <div className="agr-price"><dt>Price agreed for the vehicle</dt><dd><b>{naira(m.price)}</b><small>{amountInWords(m.price)}</small></dd></div>
          <div><dt>Felsmart's fee</dt><dd>{fee.amount ? <>{naira(fee.amount)}<small>{fee.type === "percent" ? `${fee.rate}% of the price, ` : ""}paid by {FEE_PAYER[fee.paid_by]}</small></> : "None"}</dd></div>
          {fee.paid_by === "buyer" ? <div><dt>Buyer pays in all</dt><dd><b>{naira(m.buyer_total)}</b></dd></div> : null}
          <div><dt>Owner receives</dt><dd><b>{naira(m.owner_receives)}</b><small>{m.payout_on ? `by ${date(m.payout_on)}` : "once the Buyer has paid in full"}</small></dd></div>
        </dl>
        <div className="agr-pay">
          <div>
            <span className="paper-label">Paid by the Buyer at signing</span>
            {m.paid_to_date ? (
              <table className="agr-table">
                <tbody><tr><td>{date(a.agreed_on)}</td><td>{m.payment_method || "Paid to Felsmart"}</td><td className="num"><b>{naira(m.paid_to_date)}</b></td></tr></tbody>
              </table>
            ) : <p className="agr-none">Nothing yet.</p>}
          </div>
          <Balance m={m} paid={<>The Buyer has paid the full amount, {naira(m.buyer_total)}, to Felsmart. Nothing more is owed by the Buyer.</>} />
        </div>
        <p className="agr-small">
          The Buyer pays through Felsmart. Felsmart pays the Owner {naira(m.owner_receives)}
          {fee.paid_by === "owner" && fee.amount ? <> (the price less Felsmart's fee)</> : null}
          {m.payout_on ? <> by {date(m.payout_on)}</> : <> once the Buyer has paid in full</>}.
          {m.payment_note ? <> {sentence(m.payment_note)}</> : null}
        </p>
      </section>
      <section className="agr-section">
        <h3><span>3</span>Transfer, delivery and papers</h3>
        <p>Ownership of the vehicle passes from the Owner to the Buyer on <b>{date(d.transfer_on)}</b> (the transfer date).{" "}
          {d.delivery ? <>Delivery: {d.delivery}. </> : null}
          {d.papers?.length ? <>The Owner hands over to the Buyer: {d.papers.join(", ")}.</> : "No vehicle papers are listed as handed over."}</p>
      </section>
      <Terms terms={d.terms} n={4} />
      <Signatures a={a} c={c} n={5} />
    </>
  );
}

// ---------------------------------------------------------------- parts both use

const sentence = (t) => t.replace(/\.?$/, ".");

function Party({ p }) {
  return (
    <><b>{p.name}</b>, of {p.address}{p.id_type ? <> ({p.id_type} {p.id_number})</> : null}{p.phone ? <>, phone {p.phone}</> : null}</>
  );
}

function Vehicle({ v, n }) {
  const specs = [
    ["Make and model", [v.make, v.model, v.trim].filter(Boolean).join(" ")], ["Year", v.year], ["Colour", v.color],
    ["Chassis / VIN", v.vin], ["Engine number", v.engine_no], ["Plate number", v.plate], ["Mileage", v.mileage],
    ["Condition", v.condition], ["Body", v.body_type], ["Transmission", v.transmission], ["Fuel", v.fuel],
    ["Engine", v.engine_size], ["Customs", v.customs], ["Keys", v.keys], ["Stock number", v.stock_no],
  ].filter(([, x]) => x !== null && x !== undefined && x !== "");
  return (
    <section className="agr-section">
      <h3><span>{n}</span>The vehicle</h3>
      <dl className="agr-specs">{specs.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>
    </section>
  );
}

/** The dates the Buyer agrees to pay the balance by, or that it's paid in full (`paid`: what that box says). */
function Balance({ m, paid }) {
  if (!(m.balance > 0)) return <div className="agr-paid"><b>Paid in full</b><span>{paid}</span></div>;
  return (
    <div>
      <span className="paper-label">Balance to be paid</span>
      <table className="agr-table">
        <thead><tr><th>No.</th><th>On or before</th><th>Note</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {m.schedule.map((r, i) => <tr key={i}><td>{i + 1}</td><td><b>{date(r.due_on)}</b></td><td>{r.label}</td><td className="num"><b>{naira(r.amount)}</b></td></tr>)}
        </tbody>
        <tfoot><tr><td colSpan={3}>Balance</td><td className="num">{naira(m.balance)}</td></tr></tfoot>
      </table>
      <p className="agr-pay-clause">The Buyer agrees to pay each amount above on or before its date. A receipt is issued for every payment.</p>
    </div>
  );
}

function Terms({ terms, n }) {
  return (
    <section className="agr-section">
      <h3><span>{n}</span>Terms</h3>
      <ol className="agr-terms">{terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
    </section>
  );
}

function Signatures({ a, c, n }) {
  const biz = useBiz();
  const kind = kindOf(a);
  const sigs = a.signatures || {};
  const company = c.name || biz.name;
  const named = { buyer: a.data.buyer.name, owner: a.data.owner?.name };
  return (
    <section className="agr-section agr-signs">
      <h3><span>{n}</span>Signatures <em>Signed by the parties, in the presence of the witnesses.</em></h3>
      <div className={`agr-sign-grid${Object.keys(kind.roles).length > 4 ? " five" : ""}`}>
        {Object.entries(kind.roles).map(([role, label]) => (
          <SignBox key={role} role={role} label={label} s={sigs[role]} named={named[role]}
            staff={role === kind.staff ? company : null}
            stamp={role === kind.staff && a.status !== "void" ? <Stamp c={c} className="stamp-agr" /> : null} />
        ))}
      </div>
    </section>
  );
}

/** One signature place. `staff`: the company Felsmart's signatory signs for. `named`: the party's name, printed before they sign. */
function SignBox({ role, label, s, named, staff, stamp }) {
  const witness = role.startsWith("witness");
  return (
    <div className={`agr-sign${s ? " is-signed" : ""}`}>
      <span className="paper-label">{label}</span>
      <div className="agr-sign-line">{stamp}{s ? <img src={s.signature} alt={`Signature of ${s.name}`} /> : null}</div>
      <dl>
        <div><dt>Name</dt><dd>{s ? s.name : named || ""}</dd></div>
        {staff ? <div><dt>Position</dt><dd>{s?.occupation || ""}</dd></div> : null}
        {witness ? <div><dt>Address</dt><dd>{s?.address || ""}</dd></div> : null}
        {witness ? <div><dt>Occupation</dt><dd>{s?.occupation || ""}</dd></div> : null}
        {witness ? <div><dt>Phone</dt><dd>{s?.phone || ""}</dd></div> : null}
        <div><dt>Date</dt><dd>{s ? `${dateTime(s.signed_at)} (e-signed)` : ""}</dd></div>
      </dl>
      {staff ? <small>For and on behalf of {staff}</small> : null}
    </div>
  );
}
