// Felsmart: the vehicle inventory. Smart search, search by brand, advanced search, and everything about each vehicle.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, dateTime, digits, naira, nairaShort, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import {
  ActionButton, Choices, Loaded, MoneyInput, PageHeader, Segmented, StatusChip, Tile, rowProps, useDismiss, useSave, Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { VIN_MAX, cleanVin, readVin } from "./vin.js";
import VinScan from "./VinScan.jsx";
import { PhotoPicker, PhotoStrip, savePhotos } from "./VehiclePhotos.jsx";
import { useToast } from "../../shared/components/Toast.jsx";

const STATUSES = [["stock", "In stock"], ["available", "Available"], ["reserved", "Reserved"], ["sold", "Sold"], ["all", "All"]];
const SORTS = [["newest", "Newest first"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"],
  ["year_desc", "Year: newest"], ["year_asc", "Year: oldest"], ["mileage_asc", "Lowest mileage"], ["make", "Make A–Z"]];
const NO_FILTERS = { make: "", model: "", body_type: "", fuel: "", transmission: "", drivetrain: "", condition: "", color: "",
  source_id: "", origin: "", location: "", customs: "", year_from: "", year_to: "", price_min: "", price_max: "", mileage_max: "" };

export default function Vehicles() {
  const biz = useBiz();
  usePageTitle(`Vehicles · ${biz.name}`);
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [status, setStatus] = useState("stock");
  const [sort, setSort] = useState("newest");
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // {} to add, { source_id } to add from a source, or the vehicle being edited

  // search as you type, a moment after the typing stops
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const query = new URLSearchParams({ q, status, sort, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "")) });
  const state = usePolling(biz.api(`/vehicles?${query}`), 30000);

  // ?vehicle=12 opens a vehicle (links from sales, sources, expenses); ?add=1&source=3 adds one from a source;
  // ?add=1&make=Toyota&model=… adds one with details already typed in on a proforma
  useEffect(() => {
    const id = params.get("vehicle");
    if (id) setOpenId(Number(id));
    if (params.get("add")) {
      const start = Object.fromEntries(PREFILL.filter((k) => params.get(k)).map((k) => [k, params.get(k)]));
      setForm(params.get("source") ? { ...start, source_id: Number(params.get("source")) } : start);
    }
    if (id || params.get("add")) setParams({}, { replace: true });
  }, [params, setParams]);

  const active = Object.values(filters).filter((v) => v !== "").length + (status !== "stock" ? 1 : 0);
  const clearAll = () => { setTyped(""); setQ(""); setFilters(NO_FILTERS); setStatus("stock"); };
  const filterBox = useRef(null);
  useDismiss(filterBox, showAdvanced, () => setShowAdvanced(false));

  return (
    <>
      <PageHeader title="Vehicles">
        <Can page="vehicles" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Add vehicle</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 90, 460]}>
        {(data) => (
          <>
            <div className="tiles">
              <Tile label="In stock" value={data.summary.in_stock} hint={`${data.summary.available} available · ${data.summary.reserved} reserved`} />
              <Tile label="Stock value" value={nairaShort(data.summary.stock_value)} title={naira(data.summary.stock_value)} hint="at asking prices" />
              <Tile label="Expected margin" value={nairaShort(data.summary.expected_margin)} title={naira(data.summary.expected_margin)}
                hint={`after ${nairaShort(data.summary.stock_cost)} cost and expenses`} />
              <Tile label="Sold this month" value={data.summary.sold_month} hint={data.summary.sold_month ? `for ${nairaShort(data.summary.sold_month_value)}` : "none yet"} />
            </div>

            <section className="card search-card">
              <div className="smart-search">
                <label className="smart-input">
                  <Icon name="search" size={20} />
                  <span className="sr-only">Search vehicles</span>
                  <input className="input" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off"
                    placeholder="Search anything: make, model, VIN, stock no, colour, feature, source or buyer…" />
                  {state.loading && typed !== q ? <Spinner /> : null}
                </label>
                <div className="filters" ref={filterBox}>
                  <button type="button" className={`btn filters-btn${showAdvanced || active ? " on" : ""}`} onClick={() => setShowAdvanced(!showAdvanced)}
                    aria-expanded={showAdvanced}>
                    <Icon name="sliders" size={18} />Filters{active ? <span className="count-badge">{active}</span> : null}
                  </button>
                  {showAdvanced ? (
                    <div className="filters-panel wide" role="dialog" aria-label="Filters">
                      <div className="filters-group">
                        <span className="field-label">Show</span>
                        <div className="filter-pills" role="group" aria-label="Show">
                          {STATUSES.map(([value, label]) => (
                            <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
                              {label}<span className="count">{data.search.by_status[value]}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="filters-group">
                        <span className="field-label">Brand</span>
                        <div className="filter-pills" role="group" aria-label="Brand">
                          <button type="button" aria-pressed={!filters.make} onClick={() => setFilters({ ...filters, make: "", model: "" })}>All brands</button>
                          {data.facets.brands.map((b) => {
                            const n = status === "sold" || status === "all" ? b.all : b.stock;
                            return (
                              <button key={b.make} type="button" aria-pressed={filters.make === b.make} className={n ? "" : "none"}
                                onClick={() => setFilters({ ...filters, make: filters.make === b.make ? "" : b.make, model: "" })}>
                                {b.make}<span className="count">{n}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <AdvancedSearch filters={filters} setFilters={setFilters} facets={data.facets} options={data.options} />
                      <div className="filters-foot">
                        <button type="button" className="btn btn-ghost btn-sm" disabled={!active}
                          onClick={() => { setFilters(NO_FILTERS); setStatus("stock"); }}>Clear all</button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAdvanced(false)}>
                          Show {data.search.matched} {data.search.matched === 1 ? "vehicle" : "vehicles"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
                <select className="select sort-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              {data.search.reading.length || active ? (
                <div className="reading">
                  <span className="muted small">Showing</span>
                  {status !== "stock" ? (
                    <span className="filter-chip">{STATUSES.find((x) => x[0] === status)[1]}
                      <button type="button" aria-label="Back to in stock" onClick={() => setStatus("stock")}><Icon name="x" size={12} /></button>
                    </span>
                  ) : null}
                  {data.search.reading.map((r) => <span key={r} className="chip chip-outline">{r}</span>)}
                  {filterChips(filters, data).map(([keys, text]) => (
                    <span key={keys.join()} className="filter-chip">{text}
                      <button type="button" aria-label={`Clear ${text}`}
                        onClick={() => setFilters({ ...filters, ...Object.fromEntries(keys.map((k) => [k, ""])) })}><Icon name="x" size={12} /></button>
                    </span>
                  ))}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll}><Icon name="x" size={14} />Clear</button>
                </div>
              ) : null}
            </section>

            <section className="card flush">
              <div className="toolbar">
                <b className="small">{STATUSES.find((x) => x[0] === status)[1]}</b>
                <span className="muted small">{data.search.matched} {data.search.matched === 1 ? "vehicle" : "vehicles"}</span>
              </div>
              {data.vehicles.length ? <VehicleTable vehicles={data.vehicles} onOpen={setOpenId} /> : (
                <div className="stack" style={{ alignItems: "center", paddingBottom: 28 }}>
                  <EmptyState icon={q || active ? "search" : "car"} title={q || active ? "No vehicles match" : "No vehicles here"}>
                    {q || active ? "Try fewer words, another brand, or clear the advanced filters." : "Add each vehicle as it arrives. It gets a stock number automatically."}
                  </EmptyState>
                  {q || active ? <button type="button" className="btn btn-sm" onClick={clearAll}>Clear search</button> : null}
                </div>
              )}
            </section>
          </>
        )}
      </Loaded>
      {form && state.data ? (
        <VehicleForm vehicle={form.id ? form : null} start={form} facets={state.data.facets} options={state.data.options}
          onClose={() => setForm(null)} onSaved={(v) => { state.reload(); setForm(null); setOpenId(v.id); }} />
      ) : null}
      {openId ? (
        <VehicleDetail id={openId} onClose={() => setOpenId(null)} onChanged={state.reload} onEdit={(v) => { setOpenId(null); setForm(v); }} />
      ) : null}
    </>
  );
}

/** The filters in use, in words, each with the keys that clear it: [["make"], "Toyota"], [["year_from", "year_to"], "2019–2021"] */
function filterChips(f, data) {
  const out = [];
  const name = (list, v) => (Array.isArray(list) ? (list.find((x) => String(x[0]) === String(v)) || [v, v])[1] : list?.[v] || v);
  for (const k of ["make", "model", "body_type", "fuel", "transmission", "drivetrain", "color", "origin", "location"]) if (f[k]) out.push([[k], f[k]]);
  if (f.condition) out.push([["condition"], name(data.options.conditions, f.condition)]);
  if (f.customs) out.push([["customs"], `Customs: ${name(data.options.customs, f.customs)}`]);
  if (f.source_id) out.push([["source_id"], `From ${name(data.facets.sources.map((x) => [x.id, x.name]), f.source_id)}`]);
  if (f.year_from || f.year_to) out.push([["year_from", "year_to"], f.year_from && f.year_to ? `${f.year_from}–${f.year_to}` : f.year_from ? `${f.year_from} or newer` : `${f.year_to} or older`]);
  if (f.price_min || f.price_max) out.push([["price_min", "price_max"], f.price_min && f.price_max ? `${nairaShort(f.price_min)}–${nairaShort(f.price_max)}`
    : f.price_min ? `From ${nairaShort(f.price_min)}` : `Up to ${nairaShort(f.price_max)}`]);
  if (f.mileage_max) out.push([["mileage_max"], `Under ${Number(f.mileage_max).toLocaleString()} km`]);
  return out;
}

function AdvancedSearch({ filters, setFilters, facets, options }) {
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });
  const select = (k, label, list) => (
    <label className="field"><span className="field-label">{label}</span>
      <select className="select sm" value={filters[k]} onChange={set(k)}>
        <option value="">Any</option>
        {list.map((x) => (Array.isArray(x) ? <option key={x[0]} value={x[0]}>{x[1]}</option> : <option key={x} value={x}>{x}</option>))}
      </select></label>
  );
  const models = filters.make ? facets.models[filters.make] || [] : [...new Set(Object.values(facets.models).flat())].sort();
  return (
    <div className="advanced">
      <div className="advanced-grid">
        {select("model", "Model", models)}
        {select("body_type", "Body type", options.body_types)}
        {select("fuel", "Fuel", options.fuels)}
        {select("transmission", "Transmission", options.transmissions)}
        {select("drivetrain", "Drivetrain", options.drivetrains)}
        {select("condition", "Condition", Object.entries(options.conditions))}
        {select("color", "Colour", facets.colors)}
        {select("source_id", "Source", facets.sources.map((s) => [String(s.id), s.name]))}
        {select("origin", "Imported from", facets.origins)}
        {select("location", "Where it is", facets.locations)}
        {select("customs", "Customs", Object.entries(options.customs))}
        <div className="field"><span className="field-label">Year</span>
          <div className="range-pair">
            <input className="input sm num" inputMode="numeric" placeholder={facets.years[0] ? String(facets.years[0]) : "From"} value={filters.year_from}
              onChange={(e) => setFilters({ ...filters, year_from: digits(e.target.value).slice(0, 4) })} aria-label="Year from" />
            <span className="muted">to</span>
            <input className="input sm num" inputMode="numeric" placeholder={facets.years[1] ? String(facets.years[1]) : "To"} value={filters.year_to}
              onChange={(e) => setFilters({ ...filters, year_to: digits(e.target.value).slice(0, 4) })} aria-label="Year to" />
          </div></div>
        <div className="field"><span className="field-label">Price</span>
          <div className="range-pair">
            <MoneyInput className="sm" value={filters.price_min} onChange={(v) => setFilters({ ...filters, price_min: v })} placeholder="Min" aria-label="Lowest price" />
            <span className="muted">to</span>
            <MoneyInput className="sm" value={filters.price_max} onChange={(v) => setFilters({ ...filters, price_max: v })} placeholder="Max" aria-label="Highest price" />
          </div></div>
        <label className="field"><span className="field-label">Mileage up to (km)</span>
          <input className="input sm num" inputMode="numeric" value={filters.mileage_max ? Number(filters.mileage_max).toLocaleString() : ""}
            onChange={(e) => setFilters({ ...filters, mileage_max: digits(e.target.value) })} placeholder="Any" /></label>
      </div>
    </div>
  );
}

function VehicleTable({ vehicles, onOpen }) {
  const pager = usePager(vehicles);
  return (
    <><div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Vehicle</th><th className="hide-md">Chassis / VIN</th><th className="hide-lg">Source</th><th className="hide-sm">Condition</th>
            <th className="hide-lg right">Mileage</th><th className="right">Price</th><th className="right hide-sm">Margin</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          {pager.rows.map((v) => (
            <tr key={v.id} {...rowProps(() => onOpen(v.id))}>
              <td>
                <button type="button" className="cell-btn" onClick={() => onOpen(v.id)}>
                  <b>{v.title}</b>
                  <span>{[v.stock_no, v.color, v.body_type, v.fuel].filter(Boolean).join(" · ")}</span>
                </button>
              </td>
              <td className="hide-md mono small">{v.vin || <span className="muted">—</span>}</td>
              <td className="hide-lg small">{v.source ? v.source.name : <span className="muted">—</span>}</td>
              <td className="hide-sm small">{v.condition_label}</td>
              <td className="hide-lg right num small">{v.mileage_text || "—"}</td>
              <td className="right num">{v.sold || v.price ? naira(v.sold ? v.sold.amount : v.price) : <span className="tag tag-warn">Price not added</span>}{v.sold ? <span className="cell-sub">sold {date(v.sold.sold_on)}</span> : null}</td>
              <td className={`right num hide-sm ${v.margin < 0 && (v.sold || v.price) ? "bad-text" : ""}`}>{v.sold || v.price ? <>{naira(v.margin)}<span className="cell-sub">{v.sold ? "made" : "expected"}</span></> : <span className="muted">—</span>}</td>
              <td><StatusChip state={v.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
            <Pager pager={pager} label="vehicles" /></>
  );
}

// ---------------------------------------------------------------- one vehicle: everything about it

function Fact({ label, children }) {
  if (children == null || children === "" || children === false) return null;
  return <><dt>{label}</dt><dd>{children}</dd></>;
}

function VehicleDetail({ id, onClose, onEdit, onChanged }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const state = usePolling(biz.api(`/vehicles/${id}`), 60000);
  const changed = () => { state.reload(); onChanged(); };
  const v = state.data;

  return (
    <Dialog title={v ? v.title : "Vehicle"} onClose={onClose} width={860}>
      <Loaded state={state} blocks={[60, 160, 300]}>
        {(v) => (
          <>
            <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
              <StatusChip state={v.status} />
              <span className="muted small">{[v.stock_no, v.condition_label, v.location, `received ${date(v.received_on)}`].filter(Boolean).join(" · ")}</span>
            </div>
            <PhotoStrip photos={v.photos} title={v.title} />

            <div className="row wrap">
              {v.status !== "sold" ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/sales?sell=${v.id}`))}><Icon name="tag" size={16} />Sell</button>
                  <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/proformas?quote=${v.id}`))}><Icon name="clipboard" size={16} />Proforma</button>
                  <Can page="vehicles" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(v)}><Icon name="edit" size={16} />Edit</button></Can>
                  <ActionButton post={biz.api(`/vehicles/${v.id}/status`)} body={{ status: v.status === "reserved" ? "available" : "reserved" }}
                    success={v.status === "reserved" ? "Marked available." : "Marked reserved."} onDone={changed}>
                    {v.status === "reserved" ? "Mark available" : "Mark reserved"}
                  </ActionButton>
                </>
              ) : (
                <>
                  <Link className="btn btn-sm" to={biz.to(`/sales?sale=${v.sale_id}`)}><Icon name="tag" size={16} />Open sale {v.sold?.invoice_no}</Link>
                  {v.sold?.customer_id ? <Link className="btn btn-sm" to={biz.to(`/customers?customer=${v.sold.customer_id}`)}><Icon name="user" size={16} />Buyer</Link> : null}
                  <Can page="vehicles" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(v)}><Icon name="edit" size={16} />Edit details</button></Can>
                </>
              )}
            </div>

            <div className="money-grid">
              <div><span>Cost price</span><b className="num">{naira(v.cost_price)}</b></div>
              <div><span>Expenses on it</span><b className="num">{naira(v.expenses)}</b></div>
              <div><span>{v.sold ? "Sold for" : "Asking price"}</span>{v.sold || v.price ? <b className="num">{naira(v.sold ? v.sold.amount : v.price)}</b> : <b className="warn-text">Price not added</b>}</div>
              <div className={!v.sold && !v.price ? "" : v.margin < 0 ? "bad" : "good"}><span>{v.sold ? "Margin made" : "Expected margin"}</span><b className="num">{v.sold || v.price ? naira(v.margin) : "—"}</b></div>
            </div>
            {!v.sold && !v.price ? <p className="small warn-text"><Icon name="alert" size={14} /> A price has not been added to this vehicle yet. Edit it to add the asking price.</p> : null}
            {v.sold ? <p className="small ink-2">Sold to <b>{v.sold.customer_name}</b> on {date(v.sold.sold_on)}, invoice {v.sold.invoice_no}.{v.price && v.sold.amount !== v.price ? ` Asking price was ${naira(v.price)}.` : ""}</p> : null}

            <div className="detail-columns">
              <Section label="Identity">
                <dl className="kv">
                  <Fact label="Make and model">{v.make} {v.model}</Fact>
                  <Fact label="Year · trim">{[v.year, v.trim].filter(Boolean).join(" · ")}</Fact>
                  <Fact label="Body">{v.body_type}</Fact>
                  <Fact label="Colour">{[v.color, v.interior_color && `${v.interior_color} inside`].filter(Boolean).join(" · ")}</Fact>
                  <Fact label="Chassis / VIN">{v.vin ? <span className="mono">{v.vin}</span> : null}</Fact>
                  <Fact label="Engine number">{v.engine_no ? <span className="mono">{v.engine_no}</span> : null}</Fact>
                  <Fact label="Plate">{v.plate}</Fact>
                </dl>
              </Section>
              <Section label="Specs">
                <dl className="kv">
                  <Fact label="Mileage">{v.mileage_text}</Fact>
                  <Fact label="Drive">{[v.transmission, v.drivetrain].filter(Boolean).join(" · ")}</Fact>
                  <Fact label="Fuel">{v.fuel}</Fact>
                  <Fact label="Engine">{[v.engine_size, v.horsepower && `${v.horsepower} hp`].filter(Boolean).join(" · ")}</Fact>
                  <Fact label="Seats · doors">{[v.seats && `${v.seats} seats`, v.doors && `${v.doors} doors`].filter(Boolean).join(" · ")}</Fact>
                  <Fact label="Battery">{v.battery_kwh ? `${v.battery_kwh} kWh` : null}</Fact>
                  <Fact label="Range">{v.range_km ? `${v.range_km.toLocaleString()} km` : null}</Fact>
                  <Fact label="Battery health">{v.battery_health ? `${v.battery_health}%` : null}</Fact>
                </dl>
              </Section>
              <Section label="History and papers">
                <dl className="kv">
                  <Fact label="Imported from">{v.origin_country}</Fact>
                  <Fact label="Accidents">{v.labels.accident}</Fact>
                  <Fact label="Customs">{v.labels.customs}</Fact>
                  <Fact label="Keys">{v.keys != null ? String(v.keys) : null}</Fact>
                  <Fact label="Warranty">{v.warranty}</Fact>
                </dl>
                {v.service_history ? <p className="small ink-2 pre-line">Service: {v.service_history}</p> : null}
                {v.documents.length ? <div className="tag-list">{v.documents.map((d) => <span key={d} className="tag-item static"><Icon name="check" size={12} />{d}</span>)}</div> : null}
              </Section>
              <Section label="Where it came from">
                <dl className="kv">
                  <Fact label="Source">{v.source ? <Link to={biz.to(`/sources?source=${v.source.id}`)}>{v.source.name}</Link> : null}</Fact>
                  <Fact label="Their reference">{v.source_ref}</Fact>
                  <Fact label="Bought on">{v.bought_on ? date(v.bought_on) : null}</Fact>
                  <Fact label="Price paid">{v.purchase_currency !== "NGN" && v.purchase_amount
                    ? `${v.purchase_currency} ${v.purchase_amount.toLocaleString()} at ₦${v.exchange_rate?.toLocaleString()}` : null}</Fact>
                  <Fact label="Received">{date(v.received_on)}</Fact>
                </dl>
              </Section>
            </div>
            {v.features.length ? (
              <Section label="Features">
                <div className="tag-list">{v.features.map((f) => <span key={f} className="tag-item static">{f}</span>)}</div>
              </Section>
            ) : null}
            {v.notes ? <Section label="Notes"><p className="small ink-2 pre-line">{v.notes}</p></Section> : null}

            <div className="dialog-section">
              <div className="between" style={{ width: "100%" }}>
                <span className="dialog-label">Expenses on this vehicle</span>
                <Link className="card-link" to={biz.to(`/expenses?link=${v.id}`)}><Icon name="plus" size={14} />Record expense</Link>
              </div>
              {v.expense_list.length ? (
                <ul className="mini-list">{v.expense_list.map((e) => <li key={e.id}><span className="muted small nowrap">{date(e.spent_on)}</span><span className="grow small">{e.description}</span><b className="num small">{naira(e.amount)}</b></li>)}</ul>
              ) : <span className="muted small">No expenses recorded against this vehicle.</span>}
            </div>
            {v.proformas.length ? (
              <Section label="On proformas">
                <ul className="mini-list">
                  {v.proformas.map((p) => (
                    <li key={p.id}>
                      <Link className="small nowrap" to={biz.to(`/proformas?proforma=${p.id}`)}>{p.proforma_no}</Link>
                      <span className="grow small">{p.customer_name} · {date(p.issued_on)}</span>
                      <b className="num small">{naira(p.amount)}</b>
                      <StatusChip state={p.status === "open" && p.valid_until < today() ? "expired" : p.status} />
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            <Section label="History">
              <ul className="history">{v.history.map((h, i) => <li key={i}><span className="muted xsmall nowrap">{dateTime(h.at)}</span><span className="small">{h.summary}</span><span className="muted xsmall">{h.actor}</span></li>)}</ul>
            </Section>
            {v.status !== "sold" ? (
              <div className="dialog-section">
                <Can page="vehicles" action="delete"><ActionButton post={biz.api(`/vehicles/${v.id}/delete`)} className="btn btn-sm btn-danger-outline"
                  confirm="Yes, remove it from the inventory" success="Vehicle removed." onDone={() => { onChanged(); onClose(); }}>
                  <Icon name="trash" size={16} />Remove vehicle
                </ActionButton></Can>
                <span className="muted xsmall">For vehicles added by mistake. Its expenses stay on record.</span>
              </div>
            ) : null}
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

// ---------------------------------------------------------------- add or edit: every detail of the vehicle

const MAKES = ["BYD", "Toyota", "Lexus", "Tesla", "Hyundai", "Kia", "Honda", "Mercedes-Benz", "BMW", "Changan", "GAC", "Geely",
  "Nissan", "Ford", "Peugeot", "Volkswagen", "Jetour", "Chery", "Innoson", "Land Rover", "Audi", "Mazda", "Suzuki"];
const COMMON_FEATURES = ["Sunroof", "Panoramic roof", "Leather seats", "Heated seats", "Ventilated seats", "Reverse camera", "360° camera",
  "Apple CarPlay & Android Auto", "Navigation", "Keyless entry", "Push start", "Adaptive cruise control", "Lane keep assist",
  "Blind spot monitor", "Head-up display", "Premium audio", "Wireless charging", "Power tailgate", "Third-row seating", "Tow bar", "Alloy wheels"];
const PREFILL = ["make", "model", "year", "trim", "color", "vin", "condition"];   // details a proforma can pass on
const BLANK = {
  make: "", model: "", year: "", trim: "", body_type: "", color: "", interior_color: "", vin: "", engine_no: "", plate: "",
  condition: "new", transmission: "Automatic", drivetrain: "", fuel: "Electric", engine_size: "", horsepower: "", seats: "", doors: "",
  mileage: "", mileage_unit: "km", battery_kwh: "", range_km: "", battery_health: "", origin_country: "", accident_history: "none",
  service_history: "", warranty: "", customs_status: "", keys: "2", location: "Showroom", source_id: "", source_name: "", source_kind: "company",
  source_ref: "", bought_on: "", purchase_currency: "NGN", purchase_amount: "", exchange_rate: "", cost_price: "", price: "",
  received_on: "", notes: "",
};

function VehicleForm({ vehicle, start, facets, options, onClose, onSaved }) {
  const biz = useBiz();
  const [f, setF] = useState(() => {
    if (!vehicle) {
      const typed = Object.fromEntries(PREFILL.filter((k) => start?.[k]).map((k) => [k, String(start[k])]));
      return { ...BLANK, ...typed, received_on: today(), source_id: start?.source_id ? String(start.source_id) : "" };
    }
    return Object.fromEntries(Object.keys(BLANK).map((k) => [k, vehicle[k] == null ? "" : String(vehicle[k])]));
  });
  const [features, setFeatures] = useState(() => vehicle?.features || []);
  const [documents, setDocuments] = useState(() => vehicle?.documents || []);
  const [photos, setPhotos] = useState(() => vehicle?.photos || []);
  const [savingPhotos, setSavingPhotos] = useState(false);
  const toast = useToast();
  const [feature, setFeature] = useState("");
  const beforeScan = useRef(null);   // the form as it was before a VIN photo filled it, for Undo
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const num = (k, max = 9) => (e) => setF({ ...f, [k]: e.target.value.replace(/[^\d.,]/g, "").slice(0, max) });
  const abroad = f.purchase_currency !== "NGN";
  const fxCost = abroad ? Math.round((Number(digits(f.purchase_amount)) || 0) * (Number(String(f.exchange_rate).replace(/,/g, "")) || 0)) : 0;
  const cost = abroad ? fxCost : Number(f.cost_price) || 0;
  const margin = (Number(f.price) || 0) - cost;
  const vin = readVin(f.vin);
  const electric = ["Electric", "Hybrid", "Plug-in hybrid"].includes(f.fuel);
  const newSource = f.source_id === "new";

  function addFeature(name) {
    const clean = name.trim();
    if (clean && !features.some((x) => x.toLowerCase() === clean.toLowerCase())) setFeatures([...features, clean]);
    setFeature("");
  }

  async function submit(e) {
    e.preventDefault();
    const body = { ...f, features, documents, source_id: newSource ? "" : f.source_id, source_name: newSource ? f.source_name : "" };
    const r = await save(biz.api(vehicle ? `/vehicles/${vehicle.id}` : "/vehicles"), body,
      vehicle ? (f.price ? "Vehicle updated." : "Vehicle updated. A price has not been added to it yet.")
        : (res) => `Added ${res.vehicle.title} as ${res.vehicle.stock_no}.${f.price ? "" : " A price has not been added to it yet."}`);
    if (!r) return;
    setSavingPhotos(true);
    const problem = await savePhotos(biz, r.vehicle.id, vehicle?.photos || [], photos);
    setSavingPhotos(false);
    if (problem) toast.error(problem);
    onSaved(r.vehicle);
  }

  return (
    <Dialog title={vehicle ? `Edit ${vehicle.stock_no}` : "Add vehicle"} onClose={onClose} width={920} closeOnOutside={false}>
      <form className="form doc-form" onSubmit={submit}>
        <section className="form-section first">
          <h3>Identity</h3>
          <VinScan
            fill={(found) => setF((cur) => { beforeScan.current ??= cur; return { ...cur, ...found, vin: found.vin ? cleanVin(found.vin) : cur.vin }; })}
            undo={() => { if (beforeScan.current) setF(beforeScan.current); beforeScan.current = null; }} />
          <div className="form-grid">
            <label className="field"><span className="field-label">Chassis / VIN{f.vin ? <span className="field-hint"> ({f.vin.length} of {VIN_MAX})</span> : null}</span>
              <input className="input sm mono" value={f.vin} onChange={(e) => setF({ ...f, vin: cleanVin(e.target.value) })} autoFocus
                placeholder="Up to 17 characters" spellCheck={false} autoComplete="off" />
              {vin && (vin.make || vin.year) ? (
                <span className="field-hint vin-hint">
                  Looks like a {[vin.year, vin.make].filter(Boolean).join(" ")}
                  {(vin.make && vin.make !== f.make) || (vin.year && String(vin.year) !== f.year) ? (
                    <button type="button" className="link-btn small" onClick={() => setF({ ...f, make: vin.make || f.make, year: vin.year ? String(vin.year) : f.year })}>Use this</button>
                  ) : null}
                </span>
              ) : null}
              {vin?.problems.length && f.vin.length > 5 ? <span className="field-hint">Check it: {vin.problems.join("; ")}.</span> : null}
            </label>
            <label className="field"><span className="field-label">Make</span>
              <input className="input sm" list="makes" value={f.make} onChange={set("make")} maxLength={40} required placeholder="e.g. Toyota" />
              <datalist id="makes">{[...new Set([...facets.brands.map((b) => b.make), ...MAKES])].map((m) => <option key={m} value={m} />)}</datalist></label>
            <label className="field"><span className="field-label">Model</span>
              <input className="input sm" list="models" value={f.model} onChange={set("model")} maxLength={60} placeholder="e.g. Camry" />
              <datalist id="models">{(facets.models[f.make] || []).map((m) => <option key={m} value={m} />)}</datalist></label>
            <label className="field"><span className="field-label">Year</span>
              <input className="input sm num" inputMode="numeric" value={f.year} onChange={(e) => setF({ ...f, year: digits(e.target.value).slice(0, 4) })} placeholder="2025" /></label>
            <label className="field"><span className="field-label">Trim / variant</span>
              <input className="input sm" value={f.trim} onChange={set("trim")} maxLength={60} placeholder="e.g. XLE, Long Range AWD" /></label>
            <label className="field"><span className="field-label">Body type</span>
              <select className="select sm" value={f.body_type} onChange={set("body_type")}>
                <option value="">Choose…</option>{options.body_types.map((b) => <option key={b} value={b}>{b}</option>)}
              </select></label>
            <label className="field"><span className="field-label">Colour</span>
              <input className="input sm" value={f.color} onChange={set("color")} maxLength={40} placeholder="Exterior" /></label>
            <label className="field"><span className="field-label">Interior colour</span>
              <input className="input sm" value={f.interior_color} onChange={set("interior_color")} maxLength={40} /></label>
            <label className="field"><span className="field-label">Engine number</span>
              <input className="input sm mono" value={f.engine_no} onChange={set("engine_no")} maxLength={40} /></label>
            <label className="field"><span className="field-label">Plate number</span>
              <input className="input sm" value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value.toUpperCase() })} maxLength={20} placeholder="If registered" /></label>
          </div>
        </section>

        <section className="form-section">
          <h3>Photos</h3>
          <PhotoPicker photos={photos} onChange={setPhotos} />
        </section>

        <section className="form-section">
          <h3>Condition and specs</h3>
          <div className="field"><span className="field-label">Condition</span>
            <Choices value={f.condition} onChange={(condition) => setF({ ...f, condition })} label="Condition" options={Object.entries(options.conditions)} /></div>
          <div className="form-grid">
            <div className="field"><span className="field-label">Fuel</span>
              <Choices value={f.fuel} onChange={(fuel) => setF({ ...f, fuel })} label="Fuel" options={options.fuels.map((x) => [x, x])} /></div>
            <div className="field"><span className="field-label">Transmission</span>
              <Choices value={f.transmission} onChange={(transmission) => setF({ ...f, transmission })} label="Transmission" options={options.transmissions.map((x) => [x, x])} /></div>
            <div className="field"><span className="field-label">Drivetrain</span>
              <Choices value={f.drivetrain} onChange={(drivetrain) => setF({ ...f, drivetrain })} label="Drivetrain" options={options.drivetrains.map((x) => [x, x])} /></div>
          </div>
          <div className="form-grid">
            <div className="field"><span className="field-label">Mileage</span>
              <div className="range-pair">
                <input className="input sm num" inputMode="numeric" value={f.mileage ? Number(digits(f.mileage)).toLocaleString() : ""} onChange={(e) => setF({ ...f, mileage: digits(e.target.value) })} placeholder="0" aria-label="Mileage" />
                <Choices value={f.mileage_unit} onChange={(mileage_unit) => setF({ ...f, mileage_unit })} label="Unit" options={Object.entries(options.mileage_units)} />
              </div></div>
            <label className="field"><span className="field-label">Engine size</span>
              <input className="input sm" value={f.engine_size} onChange={set("engine_size")} maxLength={40} placeholder={f.fuel === "Electric" ? "Electric motor" : "e.g. 2.5 L"} /></label>
            <label className="field"><span className="field-label">Horsepower</span><input className="input sm num" inputMode="numeric" value={f.horsepower} onChange={num("horsepower", 4)} /></label>
            <label className="field"><span className="field-label">Seats</span><input className="input sm num" inputMode="numeric" value={f.seats} onChange={num("seats", 2)} /></label>
            <label className="field"><span className="field-label">Doors</span><input className="input sm num" inputMode="numeric" value={f.doors} onChange={num("doors", 1)} /></label>
          </div>
          {electric ? (
            <div className="form-grid">
              <label className="field"><span className="field-label">Battery (kWh)</span><input className="input sm num" inputMode="decimal" value={f.battery_kwh} onChange={num("battery_kwh", 7)} /></label>
              <label className="field"><span className="field-label">Range (km)</span><input className="input sm num" inputMode="numeric" value={f.range_km} onChange={num("range_km", 5)} /></label>
              <label className="field"><span className="field-label">Battery health (%)</span><input className="input sm num" inputMode="numeric" value={f.battery_health} onChange={num("battery_health", 3)} /></label>
            </div>
          ) : null}
        </section>

        <section className="form-section">
          <h3>Features</h3>
          {features.length ? (
            <ul className="tag-list">
              {features.map((x) => <li key={x} className="tag-item">{x}<button type="button" aria-label={`Remove ${x}`} onClick={() => setFeatures(features.filter((y) => y !== x))}><Icon name="x" size={14} /></button></li>)}
            </ul>
          ) : null}
          <div className="inline-pick">
            <input className="input sm" list="features" value={feature} onChange={(e) => setFeature(e.target.value)} maxLength={40} placeholder="e.g. Sunroof, then Add"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addFeature(feature); } }} aria-label="New feature" />
            <datalist id="features">{COMMON_FEATURES.filter((x) => !features.includes(x)).map((x) => <option key={x} value={x} />)}</datalist>
            <button type="button" className="btn btn-sm" onClick={() => addFeature(feature)} disabled={!feature.trim()}><Icon name="plus" size={16} />Add</button>
          </div>
        </section>

        <section className="form-section">
          <h3>History and papers</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Imported from</span>
              <input className="input sm" list="countries" value={f.origin_country} onChange={set("origin_country")} maxLength={60} placeholder="e.g. USA" />
              <datalist id="countries">{options.countries.map((c) => <option key={c} value={c} />)}</datalist></label>
            <label className="field"><span className="field-label">Customs</span>
              <select className="select sm" value={f.customs_status} onChange={set("customs_status")}>
                <option value="">Not recorded</option>{Object.entries(options.customs).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
            <label className="field"><span className="field-label">Keys</span><input className="input sm num" inputMode="numeric" value={f.keys} onChange={num("keys", 1)} /></label>
            <label className="field"><span className="field-label">Warranty</span><input className="input sm" value={f.warranty} onChange={set("warranty")} maxLength={120} placeholder="e.g. 3 years / 100,000 km" /></label>
          </div>
          <div className="field"><span className="field-label">Accident history</span>
            <Choices value={f.accident_history} onChange={(accident_history) => setF({ ...f, accident_history })} label="Accident history" options={Object.entries(options.accidents)} /></div>
          <div className="field"><span className="field-label">Papers we hold</span>
            <div className="check-grid">
              {options.documents.map((d) => (
                <label key={d} className="check"><input type="checkbox" checked={documents.includes(d)}
                  onChange={(e) => setDocuments(e.target.checked ? [...documents, d] : documents.filter((x) => x !== d))} />{d}</label>
              ))}
            </div></div>
          <label className="field"><span className="field-label">Service history <span className="field-hint">(optional)</span></span>
            <textarea className="input textarea" rows={2} value={f.service_history} onChange={set("service_history")} maxLength={600} /></label>
        </section>

        <section className="form-section">
          <h3>Source and cost</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Bought from</span>
              <select className="select sm" value={f.source_id} onChange={set("source_id")}>
                <option value="">Not recorded</option>
                {facets.sources.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.kind === "company" ? "company" : "individual"})</option>)}
                <option value="new">A new source…</option>
              </select></label>
            {newSource ? (
              <>
                <label className="field"><span className="field-label">New source's name</span>
                  <input className="input sm" value={f.source_name} onChange={set("source_name")} maxLength={120} /></label>
                <div className="field"><span className="field-label">They are</span>
                  <Choices value={f.source_kind} onChange={(source_kind) => setF({ ...f, source_kind })} label="Source kind" options={[["company", "A company"], ["individual", "An individual"]]} /></div>
              </>
            ) : null}
            <label className="field"><span className="field-label">Their reference</span>
              <input className="input sm" value={f.source_ref} onChange={set("source_ref")} maxLength={80} placeholder="Auction lot, invoice or receipt no" /></label>
            <label className="field"><span className="field-label">Date bought</span>
              <input className="input sm" type="date" value={f.bought_on} max={today()} onChange={set("bought_on")} /></label>
          </div>
          <div className="form-grid">
            <label className="field"><span className="field-label">Paid in</span>
              <select className="select sm" value={f.purchase_currency} onChange={set("purchase_currency")}>
                {options.currencies.map((c) => <option key={c} value={c}>{c === "NGN" ? "Naira (NGN)" : c}</option>)}
              </select></label>
            {abroad ? (
              <>
                <label className="field"><span className="field-label">Price paid ({f.purchase_currency})</span>
                  <input className="input sm num" inputMode="numeric" value={f.purchase_amount ? Number(digits(f.purchase_amount)).toLocaleString() : ""}
                    onChange={(e) => setF({ ...f, purchase_amount: digits(e.target.value) })} /></label>
                <label className="field"><span className="field-label">Exchange rate (₦ per {f.purchase_currency})</span>
                  <input className="input sm num" inputMode="decimal" value={f.exchange_rate} onChange={num("exchange_rate", 12)} />
                  <span className="field-hint">Cost in naira: {naira(fxCost)}</span></label>
              </>
            ) : (
              <div className="field"><label className="field-label" htmlFor="v-cost">Cost price</label>
                <MoneyInput id="v-cost" className="sm" value={f.cost_price} onChange={(cost_price) => setF({ ...f, cost_price })} /></div>
            )}
            <div className="field"><label className="field-label" htmlFor="v-price">Selling price</label>
              <MoneyInput id="v-price" className="sm" value={f.price} onChange={(price) => setF({ ...f, price })} />
              {f.price && cost ? <span className={`field-hint${margin < 0 ? " bad" : ""}`}>Margin before expenses: {naira(margin)}</span> : null}</div>
          </div>
          <div className="form-grid">
            <label className="field"><span className="field-label">Date received</span>
              <input className="input sm" type="date" value={f.received_on} max={today()} onChange={set("received_on")} /></label>
            <label className="field"><span className="field-label">Where it is</span>
              <input className="input sm" list="locations" value={f.location} onChange={set("location")} maxLength={60} />
              <datalist id="locations">{facets.locations.map((l) => <option key={l} value={l} />)}</datalist></label>
          </div>
          <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
            <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={1000} placeholder="Faults, extras, anything else" /></label>
        </section>

        <div className="doc-form-foot">
          <FormError>{error}</FormError>
          <div className="between wrap">
            <span className="small ink-2">{[f.year, f.make, f.model, f.trim].filter(Boolean).join(" ") || "New vehicle"}{f.price ? ` · ${naira(f.price)}` : ""}</span>
            <div className="row wrap">
              <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy || savingPhotos}>Cancel</button>
              <button className="btn btn-primary" type="submit" disabled={busy || savingPhotos}>{busy || savingPhotos ? <Spinner /> : null}{savingPhotos ? "Saving photos…" : vehicle ? "Save changes" : "Add to inventory"}</button>
            </div>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
