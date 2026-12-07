import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState } from "../../shared/components/ui.jsx";
import { date, monthLabel, naira, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz } from "../business.jsx";
import { LINE_ICON, lineOptions, searcher } from "../components/lines.js";
import { KIND_LABEL, Loaded, PageHeader, SearchInput, Segmented, StatusChip, rowProps, Pager, usePager } from "../components/common.jsx";

const KIND_ICON = { invoice: "file", receipt: "receipt", proforma: "clipboard" };

export default function Archive() {
  const biz = useBiz();
  usePageTitle(`Archive · ${biz.name}`);
  const state = usePolling(biz.api("/documents"), 60000);
  return (
    <>
      <PageHeader title="Archive" />
      <Loaded state={state} blocks={[80, 460]}>{(data) => <ArchiveList documents={data.documents} />}</Loaded>
    </>
  );
}

function ArchiveList({ documents }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const [kind, setKind] = useState("all");
  const [month, setMonth] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [line, setLine] = useState("all");
  const lines = lineOptions(biz, documents.map((d) => d.line));
  const inLine = documents.filter((d) => line === "all" || !lines.length || d.line === line);
  const months = useMemo(() => [...new Set(documents.map((d) => d.issued_on.slice(0, 7)))], [documents]);
  const matches = useMemo(() => searcher(query), [query]);
  const rows = inLine.filter((d) => (kind === "all" || d.kind === kind) && (!month || d.issued_on.startsWith(month))
    && (!status || d.status === status)
    && matches(d.number, d.party, d.summary, d.created_by, String(d.amount), naira(d.amount), d.issued_on, date(d.issued_on),
      KIND_LABEL[d.kind], d.status === "void" ? ["void", d.void_reason] : ""));
  const count = (k) => inLine.filter((d) => k === "all" || d.kind === k).length;
  const filtered = query.trim() || line !== "all" || month || status;

  const pager = usePager(rows);
  return (
    <>
      <p className="page-intro">
        Every {biz.name} invoice, receipt and proforma, kept exactly as it was issued, with the prices, customer and company
        details of that day. Voided documents stay here marked void, so no number is ever missing.
      </p>
      <section className="card flush">
        {lines.length ? (
          <div className="line-switch" role="group" aria-label="Which documents">
            {[{ value: "all", label: "Everything", icon: "grid" }, ...lines].map((o) => (
              <button key={o.value} type="button" className={`line-tab${line === o.value ? " on" : ""}`} aria-pressed={line === o.value}
                onClick={() => setLine(o.value)}>
                <Icon name={o.icon} size={18} /><span>{o.label}</span>
                <span className="line-count">{o.value === "all" ? documents.length : documents.filter((d) => d.line === o.value).length}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="toolbar">
          <Segmented value={kind} onChange={setKind} label="Type"
            options={[["all", "All"], ["invoice", "Invoices"], ["receipt", "Receipts"], ["proforma", "Proformas"]]
              .map(([value, label]) => ({ value, label, count: count(value) }))} />
          <div className="toolbar-filters">
            <select className="select sm" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
              <option value="">Any month</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <select className="select sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">Issued and void</option>
              <option value="issued">Issued only</option>
              <option value="void">Void only</option>
            </select>
            <SearchInput value={query} onChange={setQuery} placeholder="Number, customer, item, amount…" />
          </div>
        </div>
        {filtered ? (
          <div className="search-note">
            <span>{plural(rows.length, "document")}{query.trim() ? <> matching “<b>{query.trim()}</b>”</> : null}</span>
            <button type="button" className="link-btn small"
              onClick={() => { setQuery(""); setLine("all"); setMonth(""); setStatus(""); setKind("all"); }}>Show everything</button>
          </div>
        ) : null}
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Document</th><th className="hide-sm">Date</th><th>Customer</th><th className="hide-md">Description</th>
                  <th className="right">Amount</th><th>Status</th><th className="hide-lg">Issued by</th>
                </tr>
              </thead>
              <tbody>
                {pager.rows.map((d) => (
                  <tr key={d.id} {...rowProps(() => navigate(biz.to(`/documents/${d.id}`)))} className={`clickable${d.status === "void" ? " row-void" : ""}`}>
                    <td>
                      <Link className="cell-btn doc-cell" to={biz.to(`/documents/${d.id}`)}>
                        <span className={`doc-kind ${d.kind}`} aria-hidden="true"><Icon name={KIND_ICON[d.kind]} size={16} /></span>
                        <span className="stack-sm">
                          <b className="nowrap">{d.number}</b>
                          <span className="nowrap">{KIND_LABEL[d.kind]}{lines.length && LINE_ICON[d.line]
                            ? <> · <Icon name={LINE_ICON[d.line]} size={12} className="line-ico" />{d.line === "charger" ? "EV charger" : d.line === "repair" ? "Repair" : "Rent"}</> : null}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="hide-sm nowrap small">{date(d.issued_on)}</td>
                    <td>{d.party}</td>
                    <td className="hide-md small ink-2 clip">{d.summary}</td>
                    <td className="right num">{naira(d.amount)}</td>
                    <td><StatusChip state={d.status} /></td>
                    <td className="hide-lg small muted">{d.created_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="documents" /></>
        ) : (
          <EmptyState icon="archive" title={documents.length ? "Nothing matches" : "The archive is empty"}>
            {documents.length ? "Try another filter or search." : "Invoices, receipts and proformas appear here as soon as they're issued."}
          </EmptyState>
        )}
        {rows.length ? <div className="card-foot small muted">{plural(rows.length, "document")} shown</div> : null}
      </section>
    </>
  );
}
