import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState } from "../../shared/components/ui.jsx";
import { date, monthLabel, naira, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz } from "../business.jsx";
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
  const months = useMemo(() => [...new Set(documents.map((d) => d.issued_on.slice(0, 7)))], [documents]);
  const q = query.trim().toLowerCase();
  const rows = documents.filter((d) => (kind === "all" || d.kind === kind) && (!month || d.issued_on.startsWith(month))
    && (!status || d.status === status)
    && (!q || [d.number, d.party, d.summary, d.created_by].some((x) => x && x.toLowerCase().includes(q))));
  const count = (k) => documents.filter((d) => k === "all" || d.kind === k).length;

  const pager = usePager(rows);
  return (
    <>
      <p className="page-intro">
        Every {biz.name} invoice, receipt and proforma, kept exactly as it was issued, with the prices, customer and company
        details of that day. Voided documents stay here marked void, so no number is ever missing.
      </p>
      <section className="card flush">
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
            <SearchInput value={query} onChange={setQuery} placeholder="Number, customer, description" />
          </div>
        </div>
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
                          <span>{KIND_LABEL[d.kind]}</span>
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
