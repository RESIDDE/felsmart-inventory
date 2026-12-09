// FEL Sunny: the product list, stock levels, and each product's movements.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, digits, naira, nairaShort, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { Filters,
  ActionButton, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

const FILTERS = [
  ["live", "On sale", (p) => p.active],
  ["low", "Low or out", (p) => p.active && (p.state === "low" || p.state === "out")],
  ["retired", "Not sold", (p) => !p.active],
  ["all", "All", () => true],
];
const MOVE_LABEL = { opening: "Opening stock", purchase: "Bought", sale: "Sold", return: "Returned", adjust: "Count correction", purchase_void: "Purchase voided" };

export default function Products() {
  const biz = useBiz();
  usePageTitle(`Products · ${biz.name}`);
  const state = usePolling(biz.api("/products"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // {} to add, or the product being edited

  useEffect(() => {
    const id = params.get("product");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };

  return (
    <>
      <PageHeader title="Products">
        <Can page="products" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Add product</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>{(data) => <ProductList data={data} onOpen={setOpenId} />}</Loaded>
      {form && state.data ? (
        <ProductForm product={form.id ? form : null} data={state.data} onClose={() => setForm(null)}
          onSaved={(p) => { changed(); setForm(null); setOpenId(p.id); }} onDeleted={() => { changed(); setForm(null); setOpenId(null); }} />
      ) : null}
      {openId ? <ProductDetail id={openId} onClose={() => setOpenId(null)} onChanged={changed} onEdit={(p) => { setOpenId(null); setForm(p); }} /> : null}
    </>
  );
}

function ProductList({ data, onOpen }) {
  const [filter, setFilter] = useState("live");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const { products, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => products.filter((p) => FILTERS.find((f) => f[0] === filter)[2](p) && (!category || p.category === category)
    && (!q || [p.name, p.brand, p.sku, p.model_no, p.category].some((x) => x && x.toLowerCase().includes(q)))), [products, filter, category, q]);

  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="Products on sale" value={summary.lines} hint={`${plural(summary.units, "unit")} in stock`} />
        <Tile label="Stock value" value={nairaShort(summary.stock_value)} title={naira(summary.stock_value)} hint={`${nairaShort(summary.retail_value)} at selling prices`} />
        <Tile label="Low or out of stock" value={summary.low} tone={summary.out ? "warn" : ""} hint={summary.out ? `${summary.out} out of stock` : "time to reorder"} />
        <Tile label="Units sold" value={summary.sold_30} hint="in the last 30 days" />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[
            { key: "show", label: "Show", value: filter, onChange: setFilter, initial: "live",
              options: FILTERS.map(([value, label, test]) => ({ value, label, count: products.filter(test).length })) },
            { key: "category", label: "Category", type: "select", value: category, onChange: setCategory, initial: "",
              options: [{ value: "", label: "All categories" }, ...data.categories.map((c) => ({ value: c, label: c }))] },
          ]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder="Name, brand, model, SKU" />
          </div>
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th><th className="hide-md">Category</th><th className="right">In stock</th>
                  <th className="right hide-sm">Cost</th><th className="right">Price</th><th className="right hide-md">Margin</th>
                  <th className="right hide-lg">Sold (30 days)</th>
                </tr>
              </thead>
              <tbody>
                {pager.rows.map((p) => (
                  <tr key={p.id} {...rowProps(() => onOpen(p.id))} className={`clickable${p.active ? "" : " row-void"}`}>
                    <td>
                      <button type="button" className="cell-btn" onClick={() => onOpen(p.id)}>
                        <b>{p.name}</b><span>{[p.brand, p.model_no, p.sku].filter(Boolean).join(" · ")}</span>
                      </button>
                    </td>
                    <td className="hide-md small ink-2">{p.category}</td>
                    <td className="right">
                      <span className="num">{p.qty}</span>
                      {p.state === "low" || p.state === "out" ? <span className="cell-sub"><StatusChip state={p.state} /></span>
                        : <span className="cell-sub">reorder at {p.reorder_level}</span>}
                    </td>
                    <td className="right num hide-sm ink-2">{naira(p.cost)}</td>
                    <td className="right num">{naira(p.price)}</td>
                    <td className={`right num hide-md ${p.margin < 0 ? "bad-text" : ""}`}>{naira(p.margin)}</td>
                    <td className="right num hide-lg">{p.sold_30 || <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="products" /></>
        ) : <EmptyState icon="box" title={products.length ? "No products here" : "No products yet"}>
          {products.length ? "Try another filter or search." : "Add each product you sell. Stock comes in through Purchases."}
        </EmptyState>}
      </section>
    </>
  );
}

function ProductDetail({ id, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const state = usePolling(biz.api(`/products/${id}`), 60000);
  const [counting, setCounting] = useState(false);
  const changed = () => { state.reload(); onChanged(); };

  return (
    <Dialog title={state.data?.name || "Product"} onClose={onClose} width={780} closeOnOutside={!counting}>
      <Loaded state={state} blocks={[60, 160, 200]}>
        {(p) => (
          <>
            <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
              <StatusChip state={p.state} />
              <span className="muted small">{[p.brand, p.model_no && `Model ${p.model_no}`, p.sku, p.category].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="row wrap">
              {p.active ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/sales?sell=${p.id}`))} disabled={!p.qty}>
                    <Icon name="tag" size={16} />Sell
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/proformas?quote=${p.id}`))}>
                    <Icon name="clipboard" size={16} />Proforma
                  </button>
                  <Link className="btn btn-sm" to={biz.to(`/purchases?buy=1&product=${p.id}`)}><Icon name="truck" size={16} />Restock</Link>
                </>
              ) : null}
              <Can page="products" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(p)}><Icon name="edit" size={16} />Edit</button></Can>
              <button type="button" className="btn btn-sm" onClick={() => setCounting(true)} disabled={counting}><Icon name="refresh" size={16} />Count stock</button>
            </div>

            <div className="money-grid">
              <div><span>In stock</span><b className="num">{p.qty}</b></div>
              <div><span>Cost each</span><b className="num">{naira(p.cost)}</b></div>
              <div><span>Selling price</span><b className="num">{naira(p.price)}</b></div>
              <div className={p.margin < 0 ? "bad" : "good"}><span>Margin each</span><b className="num">{naira(p.margin)}</b></div>
            </div>
            {counting ? <CountForm product={p} onCancel={() => setCounting(false)} onDone={() => { setCounting(false); changed(); }} /> : null}

            <Section label="Stock movements">
              {p.moves.length ? (
                <ul className="mini-list">
                  {p.moves.map((m, i) => (
                    <li key={i}>
                      <span className="muted small nowrap">{date(m.on_day)}</span>
                      <span className="grow small">{MOVE_LABEL[m.kind] || m.kind}{m.note ? ` · ${m.note}` : ""}</span>
                      <b className={`num small ${m.qty < 0 ? "bad-text" : "good-text"}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</b>
                    </li>
                  ))}
                </ul>
              ) : <span className="muted small">No stock has moved yet.</span>}
            </Section>

            {p.sales.length ? (
              <Section label="Recent sales">
                <ul className="mini-list">
                  {p.sales.map((s) => (
                    <li key={s.id} className={s.status === "void" ? "is-void" : ""}>
                      <Link className="small nowrap" to={biz.to(`/sales?sale=${s.id}`)}>{s.invoice_no}</Link>
                      <span className="grow small">{s.customer_name} · {date(s.sold_on)}</span>
                      <span className="small muted">{s.qty} × {naira(s.unit_price)}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <div className="dialog-section">
              <Can page="products" action="edit"><ActionButton post={biz.api(`/products/${p.id}/active`)} body={{ active: !p.active }} className={`btn btn-sm${p.active ? " btn-danger-outline" : ""}`}
                confirm={p.active ? "Yes, stop selling it" : undefined} success={p.active ? "Product taken off sale." : "Product back on sale."} onDone={changed}>
                {p.active ? <><Icon name="ban" size={16} />Stop selling</> : <><Icon name="refresh" size={16} />Sell again</>}
              </ActionButton></Can>
              <span className="muted xsmall">Products that have been sold stay on record. Stopping hides it from new sales.</span>
            </div>
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

function CountForm({ product, onCancel, onDone }) {
  const biz = useBiz();
  const [counted, setCounted] = useState(String(product.qty));
  const [reason, setReason] = useState("");
  const { busy, error, save } = useSave(onDone);
  const change = (Number(counted) || 0) - product.qty;
  return (
    <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/products/${product.id}/adjust`), { counted, reason }, "Stock corrected."); }}>
      <b>Count the stock</b>
      <p className="muted small">After a stock count, or to write off damaged or missing units. Sales and purchases update stock by themselves.</p>
      <div className="form-grid">
        <label className="field"><span className="field-label">Units actually there</span>
          <input className="input sm num" inputMode="numeric" value={counted} onChange={(e) => setCounted(digits(e.target.value))} autoFocus />
          <span className={`field-hint${change < 0 ? " bad" : ""}`}>{change ? `${change > 0 ? "+" : ""}${change} from the ${product.qty} on record` : "Matches the record"}</span></label>
        <label className="field"><span className="field-label">Why</span>
          <input className="input sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Damaged in store" /></label>
      </div>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !change || !reason.trim()}>{busy ? <Spinner /> : null}Save count</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

const BLANK = { name: "", brand: "", category: "", model_no: "", cost: "", price: "", reorder_level: "3", warranty_months: "12", notes: "", opening_qty: "" };

function ProductForm({ product, data, onClose, onSaved, onDeleted }) {
  const biz = useBiz();
  const [f, setF] = useState(() => (product ? Object.fromEntries(Object.keys(BLANK).map((k) => [k, product[k] == null ? "" : String(product[k])])) : BLANK));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const margin = (Number(f.price) || 0) - (Number(f.cost) || 0);

  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(product ? `/products/${product.id}` : "/products"), f, product ? "Product saved." : (res) => `Added ${res.product.name} as ${res.product.sku}.`);
    if (r) onSaved(r.product);
  }

  return (
    <Dialog title={product ? `Edit ${product.sku}` : "Add product"} onClose={onClose} width={720} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="field-label">Product name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required autoFocus placeholder='e.g. Sony Bravia 7 55" 4K TV' /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Brand</span>
            <input className="input sm" list="brands" value={f.brand} onChange={set("brand")} maxLength={40} />
            <datalist id="brands">{data.brands.map((b) => <option key={b} value={b} />)}</datalist></label>
          <label className="field"><span className="field-label">Category</span>
            <select className="select sm" value={f.category} onChange={set("category")} required>
              <option value="">Choose…</option>
              {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></label>
          <label className="field"><span className="field-label">Model number</span>
            <input className="input sm mono" value={f.model_no} onChange={set("model_no")} maxLength={40} /></label>
        </div>
        <div className="form-grid">
          <div className="field"><label className="field-label" htmlFor="p-cost">Cost each</label>
            <MoneyInput id="p-cost" className="sm" value={f.cost} onChange={(cost) => setF({ ...f, cost })} /></div>
          <div className="field"><label className="field-label" htmlFor="p-price">Selling price</label>
            <MoneyInput id="p-price" className="sm" value={f.price} onChange={(price) => setF({ ...f, price })} required />
            {f.price && f.cost ? <span className={`field-hint${margin < 0 ? " bad" : ""}`}>Margin each: {naira(margin)}</span> : null}</div>
          <label className="field"><span className="field-label">Reorder when down to</span>
            <input className="input sm num" inputMode="numeric" value={f.reorder_level} onChange={(e) => setF({ ...f, reorder_level: digits(e.target.value) })} /></label>
          <label className="field"><span className="field-label">Warranty (months)</span>
            <input className="input sm num" inputMode="numeric" value={f.warranty_months} onChange={(e) => setF({ ...f, warranty_months: digits(e.target.value) })} /></label>
        </div>
        {!product ? (
          <label className="field"><span className="field-label">Opening stock <span className="field-hint">(units already in the shop; new stock comes in through Purchases)</span></span>
            <input className="input sm num" inputMode="numeric" value={f.opening_qty} onChange={(e) => setF({ ...f, opening_qty: digits(e.target.value) })} placeholder="0" /></label>
        ) : null}
        <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={600} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{product ? "Save changes" : "Add product"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {product ? (
            <Can page="products" action="delete">
              <ActionButton post={biz.api(`/products/${product?.id}/delete`)} confirm="Delete for good?" success="Product deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDeleted}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
