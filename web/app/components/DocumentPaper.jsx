// An invoice, receipt or proforma on white A4 paper, drawn from the archived copy so it always
// shows exactly what was issued. Printing the page prints only this (see document.css).
import { amountInWords, date, dateTime, naira, units } from "../../shared/lib/format.js";
import { useRef } from "react";
import { useBiz } from "../business.jsx";
import { LetterFoot, LetterHead, useOnePage } from "./Letterhead.jsx";
import { CompanySign } from "./Stamp.jsx";

const TITLE = { invoice: "Invoice", receipt: "Receipt", proforma: "Proforma invoice" };

/** What prints unless switched off on that document (older copies of the API don't send it). */
export const SHOW_ALL = { stamp: true, signature: true, bank: true };

/** `signed`: a receipt's customer signature, when the customer has signed it from their link.
 *  `full`: keep the A4 layout even on a phone (the copy drawn for a download). */
export default function DocumentPaper({ doc, signed, full = false }) {
  const biz = useBiz();
  const ref = useRef(null);
  const d = doc.data;
  const c = d.company || {};
  const kind = doc.kind;
  const show = { ...SHOW_ALL, ...doc.show };
  const live = doc.status !== "void";
  // the accounts issued with it; if it had none, the ones in Settings now (when the bank details are switched on)
  // the accounts ticked for this document (as issued until someone changes it)
  const banks = doc.banks_shown ?? (show.bank ? banksOn(d) : []);
  const onePage = kind === "receipt";   // invoices and proformas run onto more pages when they're long
  useOnePage(ref, onePage, [doc, signed, show.stamp, show.signature, banks.length]);
  // Felsmart's rule is its brand red; the other businesses use their own colour
  const rule = biz.key === "felsmart" ? "#FF3A20" : biz.color;
  const rows = [
    ["No.", doc.number], ["Date", date(doc.issued_on)],
    ...(kind === "invoice" ? [["Payment due", d.due_on ? date(d.due_on) : null], ["Proforma", d.proforma_no]] : []),
    ...(kind === "proforma" ? [["Valid until", date(d.valid_until)]] : []),
    ...(kind === "receipt" ? [["Invoice", d.invoice_no]] : []),
  ];
  return (
    <article ref={ref} className={`paper paper-${kind}${onePage ? " one-page" : ""}${biz.letterhead ? ` lh-${biz.letterhead.style}` : ""}${doc.status === "void" ? " is-void" : ""}${full ? " paper-full" : ""}`}
      aria-label={`${TITLE[kind]} ${doc.number}`} style={{ "--p-red": rule }}>
      {doc.status === "void" ? <div className="paper-void" aria-hidden="true">VOID</div> : null}
      <div className="paper-fit">
        <LetterHead c={c} logo={doc.logo} title={TITLE[kind]} rows={rows} />

        {kind === "receipt" ? <ReceiptBody d={d} banks={banks} /> : <InvoiceBody d={d} kind={kind} banks={banks} />}

        <div className="paper-sign">
          {/* the company's signature with its stamp over it, each switchable (neither on a voided one); a proforma is
              only a quote: nothing for the customer to sign */}
          <div className="paper-sign-co"><span>{live ? <CompanySign c={c} stamp={show.stamp} signature={show.signature} src={doc.signature} /> : null}</span>For {c.name}</div>
          {kind === "proforma" ? null : signed?.signature ? (
              <div className="is-signed">
                <span><img src={signed.signature} alt={`Signature of ${signed.signed_name}`} /></span>
                <b>{signed.signed_name}</b>
                <small>Signed electronically on {dateTime(signed.signed_at)}</small>
              </div>
            ) : <div><span />Customer's signature</div>}
        </div>
        {doc.status === "void" ? <p className="paper-void-note">This {TITLE[kind].toLowerCase()} was voided: {doc.void_reason}</p> : null}
        <LetterFoot c={c} meta={`${doc.number} · issued by ${d.issued_by} on ${dateTime(doc.created_at)}`} />
      </div>
    </article>
  );
}

function Party({ label, c }) {
  return (
    <div className="paper-party">
      <span className="paper-label">{label}</span>
      <b>{c.name}</b>
      {c.address ? <span>{c.address}</span> : null}
      {c.phone || c.email ? <span>{[c.phone, c.email].filter(Boolean).join("  ·  ")}</span> : null}
    </div>
  );
}

/** The bank accounts printed on a document (documents from before there could be several kept one, as d.bank). */
export const banksOn = (d) => d.banks || (d.bank?.account_number ? [d.bank] : []);

function InvoiceBody({ d, kind, banks }) {
  const counted = d.items.some((x) => (x.qty ?? 1) !== 1);
  const terms = kind === "invoice" ? d.terms?.invoice_terms : d.terms?.proforma_terms;
  return (
    <>
      <section className="paper-parties">
        <Party label={kind === "proforma" ? "Prepared for" : "Bill to"} c={d.customer} />
        {banks.length ? (
          <div className="paper-party paper-bank">
            <span className="paper-label">Pay to</span>
            {banks.map((b) => (
              <div key={b.account_number} className="paper-bank-one">
                <b>{b.account_name}</b>
                <span>{b.bank_name}</span>
                <span className="paper-acct">{b.account_number}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <table className="paper-table">
        <thead>
          <tr>
            <th className="n">#</th><th>Description</th>
            {counted ? <><th className="right">Qty</th><th className="right">Price</th></> : null}
            <th className="right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {d.items.map((x, i) => (
            <tr key={i}>
              <td className="n">{i + 1}</td>
              <td><b>{x.description}</b>{x.details ? <small>{x.details}</small> : null}</td>
              {counted ? <><td className="right">{units(x.qty ?? 1, x.unit)}</td><td className="right">{naira(x.unit_price ?? x.amount)}</td></> : null}
              <td className="right">{naira(x.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="paper-sum">
        <div className="paper-words">
          <span className="paper-label">Amount in words</span>
          <p>{amountInWords(d.total)}</p>
        </div>
        <dl className="paper-totals">
          <div><dt>Subtotal</dt><dd>{naira(d.subtotal)}</dd></div>
          {d.discount ? <div><dt>Discount</dt><dd>-{naira(d.discount)}</dd></div> : null}
          {d.vat ? <div><dt>VAT ({d.vat_rate}%)</dt><dd>{naira(d.vat)}</dd></div> : null}
          <div className="grand"><dt>Total</dt><dd>{naira(d.total)}</dd></div>
        </dl>
      </div>

      {d.plan?.length ? (
        <section className="paper-note">
          <span className="paper-label">Payment plan</span>
          <table className="paper-plan">
            <tbody>
              {d.plan.map((r) => (
                <tr key={r.label}><td>{r.label}</td><td>due {date(r.due_on)}</td><td className="right">{naira(r.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {d.notes ? <section className="paper-note"><span className="paper-label">Notes</span><p>{d.notes}</p></section> : null}
      {terms ? <section className="paper-note"><span className="paper-label">Terms</span><p>{terms}</p></section> : null}
    </>
  );
}

function ReceiptBody({ d, banks }) {
  // receipts made before quantities were stored have the quantity in the description already
  const lineName = (x) => (x.qty != null && x.qty !== 1 ? `${x.description} × ${x.qty}` : x.description);
  const what = d.items.map(lineName).join(", ");
  const counted = d.items.some((x) => x.qty != null && x.qty !== 1);
  const subtotal = d.subtotal ?? d.items.reduce((t, x) => t + x.amount, 0);
  return (
    <>
      <div className="paper-receipt">
        <dl className="receipt-lines">
          <div><dt>Issued to</dt><dd><b>{d.customer.name}</b>{d.customer.phone ? `  ·  ${d.customer.phone}` : ""}</dd></div>
          <div><dt>The sum of</dt><dd>{amountInWords(d.amount)}</dd></div>
          <div><dt>Being payment for</dt><dd>{what} (invoice {d.invoice_no} of {date(d.sold_on)})</dd></div>
          <div><dt>Paid by</dt><dd>{d.method}{d.reference ? `  ·  Ref ${d.reference}` : ""}</dd></div>
          {d.note ? <div><dt>Note</dt><dd>{d.note}</dd></div> : null}
        </dl>
        <div className="receipt-amount">
          <span>Amount paid</span>
          <b>{naira(d.amount)}</b>
        </div>
      </div>
      <table className="paper-table receipt-items">
        <thead>
          <tr>
            <th className="n">#</th><th>Item</th>
            {counted ? <><th className="right">Qty</th><th className="right">Price</th></> : null}
            <th className="right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {d.items.map((x, i) => (
            <tr key={i}>
              <td className="n">{i + 1}</td>
              <td><b>{x.description}</b>{x.details ? <small>{x.details}</small> : null}</td>
              {counted ? <><td className="right">{units(x.qty ?? 1, x.unit)}</td><td className="right">{naira(x.unit_price ?? x.amount)}</td></> : null}
              <td className="right">{naira(x.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="paper-totals receipt-account">
        {d.discount || d.vat ? <div><dt>Subtotal</dt><dd>{naira(subtotal)}</dd></div> : null}
        {d.discount ? <div><dt>Discount</dt><dd>-{naira(d.discount)}</dd></div> : null}
        {d.vat ? <div><dt>VAT ({d.vat_rate}%) included</dt><dd>{naira(d.vat)}</dd></div> : null}
        <div><dt>Invoice total{d.vat ? " (with VAT)" : ""}</dt><dd>{naira(d.invoice_total)}</dd></div>
        <div><dt>Paid before this receipt</dt><dd>{naira(d.paid_before)}</dd></div>
        <div><dt>Paid to date</dt><dd>{naira(d.paid_to_date)}</dd></div>
        <div className="grand"><dt>Balance</dt><dd>{d.balance > 0 ? naira(d.balance) : "Paid in full"}</dd></div>
      </dl>
      {d.next_due && d.balance > 0 ? (
        <p className="paper-next">Next payment: <b>{naira(d.next_due.amount)}</b> ({d.next_due.label.toLowerCase()}) due {date(d.next_due.due_on)}</p>
      ) : null}
      {banks.length ? (
        <section className="paper-note receipt-banks">
          <span className="paper-label">Our bank details</span>
          {banks.map((b) => (
            <p key={b.account_number}><b>{b.account_name}</b>  ·  {b.bank_name}  ·  <span className="paper-acct">{b.account_number}</span></p>
          ))}
        </section>
      ) : null}
      {d.terms?.receipt_note ? <p className="paper-thanks">{d.terms.receipt_note}</p> : null}
    </>
  );
}
