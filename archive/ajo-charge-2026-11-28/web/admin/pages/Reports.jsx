import { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Chip, EmptyState, ErrorState, PageLoader } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { naira } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { PageHeader, Panel, SearchInput, Segmented } from "../components/common.jsx";
import { BayBars, DayBars, HeatMap, TypeBars } from "../components/ReportCharts.jsx";
import ExportDialog from "../components/ExportDialog.jsx";
import { TABLES } from "../reports/tables.js";

const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
function presetRange(preset) {
  const today = new Date();
  const back = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
  if (preset === "today") return [iso(today), iso(today)];
  if (preset === "7d") return [iso(back(6)), iso(today)];
  if (preset === "30d") return [iso(back(29)), iso(today)];
  if (preset === "month") return [iso(new Date(today.getFullYear(), today.getMonth(), 1)), iso(today)];
  return null;
}

export default function Reports() {
  usePageTitle("Reports", "Ajo Charge Admin");
  const [preset, setPreset] = useState("7d");
  const [[from, to], setRange] = useState(presetRange("7d"));
  const [filters, setFilters] = useState({ crew: "", type: "", bay: "" });
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    const q = new URLSearchParams({ from, to, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
    try {
      setState({ data: await api.get(`/api/admin/reports?${q}`), error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
  }, [from, to, filters]);
  useEffect(() => { load(); }, [load]);

  const choose = (p) => { setPreset(p); const r = presetRange(p); if (r) setRange(r); };
  const d = state.data;

  return (
    <>
      <PageHeader title="Reports">
        <button type="button" className="btn btn-primary" onClick={() => setExporting(true)} disabled={!d}>
          <Icon name="download" size={18} />Export report
        </button>
      </PageHeader>

      <section className="card report-filters" aria-label="Report period and filters">
        <Segmented label="Period" value={preset} onChange={choose} options={[
          { value: "today", label: "Today" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" },
          { value: "month", label: "This month" }, { value: "custom", label: "Custom" },
        ]} />
        <div className="report-dates">
          <label className="field"><span className="field-hint">From</span>
            <input className="input sm" type="date" value={from} max={to} onChange={(e) => { setPreset("custom"); setRange([e.target.value, to]); }} /></label>
          <label className="field"><span className="field-hint">To</span>
            <input className="input sm" type="date" value={to} min={from} onChange={(e) => { setPreset("custom"); setRange([from, e.target.value]); }} /></label>
        </div>
        <div className="report-selects">
          <select className="select sm" value={filters.crew} onChange={(e) => setFilters({ ...filters, crew: e.target.value })} aria-label="Crew">
            <option value="">All crews</option>
            {d?.options.crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="select sm" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })} aria-label="Type">
            <option value="">All charge types</option>
            {d ? Object.entries(d.type_labels).map(([k, l]) => <option key={k} value={k}>{l}</option>) : null}
          </select>
          <select className="select sm" value={filters.bay} onChange={(e) => setFilters({ ...filters, bay: e.target.value })} aria-label="Bay">
            <option value="">All bays</option>
            {d?.options.bays.map((b) => <option key={b} value={b}>Bay {b}</option>)}
          </select>
        </div>
      </section>

      {state.error ? <ErrorState error={state.error} onRetry={load} />
        : !d ? <PageLoader blocks={[110, 320, 320]} />
          : <ReportBody d={d} loading={state.loading} />}

      {exporting && d ? <ExportDialog report={d} onClose={() => setExporting(false)} /> : null}
    </>
  );
}

function ReportBody({ d, loading }) {
  const s = d.summary;
  const tiles = [
    ["Charges", s.charges.toLocaleString(), `${s.per_day} a day`],
    ["Money collected", naira(s.collected), "Paid charges + tabs repaid"],
    ["Credit still owed", naira(s.credit_outstanding), `${naira(s.credit_given)} given on Crew Tab`],
    ["Free charges given", s.free_given.toLocaleString(), `worth ${naira(s.free_value)}`],
    ["Drivers charging", s.drivers_active, `${s.free_days_granted} Free Days given`],
    ["Customers", s.customers_active, `${s.new_customers} new · ${s.anonymous_walkins} anonymous`],
    ["Battery charged", `${s.battery_added.toLocaleString()}%`, s.avg_gain ? `+${s.avg_gain}% a charge on average · ${s.hours_charging.toLocaleString()} h` : "No charges"],
    ["Customer rewards", s.rewards_earned, `${s.rewards_used} used`],
  ];
  return (
    <div className={`report-body${loading ? " loading" : ""}`}>
      <p className="report-range">
        <Icon name="calendar" size={16} />{d.range.label}
        {d.filters.crew ? <Chip tone="neutral">{d.filters.crew}</Chip> : null}
        {d.filters.type ? <Chip tone="neutral">{d.filters.type}</Chip> : null}
        {d.filters.bay ? <Chip tone="neutral">Bay {d.filters.bay}</Chip> : null}
      </p>
      <div className="report-tiles">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="tile">
            <span>{label}</span><b className="num">{value}</b><small className="muted xsmall">{sub}</small>
          </div>
        ))}
      </div>

      <div className="report-grid">
        <Panel title="Money collected per day" id="r-money"><DayBars days={d.daily} value={(x) => x.collected} label="Money collected per day" money /></Panel>
        <Panel title="Charges by type" id="r-types"><TypeBars byType={d.by_type} labels={d.type_labels} /></Panel>
        <Panel title="Busiest times" id="r-heat"><HeatMap heat={d.heat} /></Panel>
        <Panel title="Charges per bay" id="r-bays"><BayBars bays={d.bays} /></Panel>
      </div>

      <div className="report-grid three">
        <RankTable title="Crews" rows={d.crews} cols={[["crew", "Crew"], ["paid", "Paid"], ["free", "Free"], ["tabs", "Tabs"], ["overdue", "Late"]]} />
        <RankTable title="Top drivers" rows={d.top_drivers} cols={[["name", "Driver"], ["crew", "Crew"], ["charges", "Charges"]]} />
        <RankTable title="Top customers" rows={d.top_customers} cols={[["name", "Customer"], ["visits", "Visits"], ["spent", "Spent", "money"]]} />
      </div>

      <RecordTables tables={d.tables} />
    </div>
  );
}

function cell(row, [key, , kind]) {
  const v = row[key];
  if (v === "" || v == null) return "–";
  return kind === "money" ? naira(v) : v;
}

function RankTable({ title, rows, cols }) {
  return (
    <Panel title={title} id={`rank-${title}`} flush>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{cols.map(([k, h]) => <th key={k}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c[0]} className={c[0] === cols[0][0] ? "strong nowrap" : "num"}>{cell(r, c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <EmptyState icon="chart" title="Nothing in this period" />}
    </Panel>
  );
}

function RecordTables({ tables }) {
  const [tab, setTab] = useState("charges");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const spec = TABLES[tab];
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = tables[tab];
    return q ? all.filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(q))) : all;
  }, [tables, tab, query]);
  useEffect(() => setLimit(50), [tab, query]);

  return (
    <section className="card flush" aria-label="Detailed records">
      <div className="toolbar">
        <Segmented label="Records" value={tab} onChange={setTab}
          options={Object.entries(TABLES).map(([k, t]) => ({ value: k, label: t.label, count: tables[k].length }))} />
        <SearchInput value={query} onChange={setQuery} placeholder="Search these records" />
      </div>
      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 760 }}>
              <thead><tr>{spec.cols.map(([k, h, kind]) => <th key={k} className={kind === "money" ? "right" : ""}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.slice(0, limit).map((r, i) => (
                  <tr key={i}>{spec.cols.map((c) => <td key={c[0]} className={c[2] === "money" ? "right num" : c[0] === "summary" ? "" : "nowrap"}>{cell(r, c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-foot between">
            <span className="muted small">Showing {Math.min(limit, rows.length).toLocaleString()} of {rows.length.toLocaleString()}</span>
            {rows.length > limit ? <button type="button" className="btn btn-sm" onClick={() => setLimit(limit + 100)}>Show more</button> : null}
          </div>
        </>
      ) : <EmptyState icon="file" title="No records" >{query ? "Nothing matches your search." : "Nothing happened in this period."}</EmptyState>}
    </section>
  );
}
