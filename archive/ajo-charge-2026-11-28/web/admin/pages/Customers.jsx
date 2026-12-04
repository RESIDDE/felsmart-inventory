import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, Chip, EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { naira, perPct, phone, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { Loaded, PageHeader, SearchInput } from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";
import { StampDots } from "../components/ScanParts.jsx";

function initials(name) {
  return (name || "C").split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

export default function Customers() {
  usePageTitle("Customers", "Ajo Charge Admin");
  const state = usePolling("/api/admin/customers");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null);

  return (
    <>
      <PageHeader title="Customers">
        <Link className="btn btn-primary" to="/scan"><Icon name="scan" size={18} />Charge a customer</Link>
      </PageHeader>
      <Loaded state={state} blocks={[100, 420]}>
        {(data) => <CustomerTable data={data} query={query} setQuery={setQuery} onEdit={setEditing} />}
      </Loaded>
      {editing ? <RenameDialog customer={editing} onClose={() => setEditing(null)} onDone={state.reload} /> : null}
    </>
  );
}

function CustomerTable({ data, query, setQuery, onEdit }) {
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s/g, "");
    if (!q) return data.customers;
    return data.customers.filter((c) => (c.name || "").toLowerCase().replace(/\s/g, "").includes(q) || c.phone.includes(q));
  }, [data.customers, query]);
  const totals = data.customers.reduce((t, c) => ({
    visits: t.visits + c.visits, used: t.used + c.rewards.used, ready: t.ready + c.rewards.ready,
  }), { visits: 0, used: 0, ready: 0 });

  return (
    <>
      <div className="tiles">
        <div className="tile"><span>Customers</span><b className="num">{data.customers.length}</b></div>
        <div className="tile"><span>Visits</span><b className="num">{totals.visits}</b></div>
        <div className="tile"><span>Free charges used</span><b className="num">{totals.used}</b></div>
        <div className="tile"><span>Rewards waiting</span><b className="num">{totals.ready}</b></div>
      </div>

      <section className="card flush" aria-label="Customers">
        <div className="toolbar">
          <span className="small ink-2">
            <b>{perPct(data.price)}</b> · 1 free charge every <b>{data.every}</b> paid · {data.expiry_days ? `rewards expire after ${plural(data.expiry_days, "day")}` : "rewards never expire"}
            {" · "}<Link to="/settings">Change</Link>
          </span>
          <SearchInput value={query} onChange={setQuery} placeholder="Search name or phone" />
        </div>
        {rows.length ? (
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 900 }}>
              <thead>
                <tr><th>Customer</th><th>Stamp card</th><th>Rewards</th><th className="right">Visits</th>
                  <th className="right">Spent</th><th>Last visit</th><th className="right">Actions</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        <Avatar initials={initials(c.name)} size={34} tone={c.rewards.ready ? "mint" : ""} />
                        <div className="stack-sm nowrap">
                          <span className="strong">{c.name || <span className="muted">No name</span>}</span>
                          <span className="muted xsmall num">{phone(c.phone)}</span>
                        </div>
                      </div>
                    </td>
                    <td><div className="mini-stamps"><StampDots stamps={c.stamps} every={data.every} /></div></td>
                    <td>
                      <div className="row wrap" style={{ gap: 6 }}>
                        {c.rewards.ready ? <Chip tone="good">{c.rewards.ready} ready</Chip> : null}
                        {c.rewards.used ? <Chip tone="neutral">{c.rewards.used} used</Chip> : null}
                        {c.rewards.expired ? <Chip tone="warn">{c.rewards.expired} expired</Chip> : null}
                        {!c.rewards.earned ? <span className="muted xsmall">None yet</span> : null}
                      </div>
                    </td>
                    <td className="right num">{c.visits}</td>
                    <td className="right num">{naira(c.spent)}</td>
                    <td className="nowrap small">{c.last_visit || "–"}</td>
                    <td className="right">
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => onEdit(c)} aria-label={`Edit ${c.name || c.phone}`}>
                        <Icon name="sliders" size={16} />Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="star" title={query ? "No customers match" : "No customers yet"}>
            {query ? "Try a different name or phone number." : "Customers appear here after their first charge with a phone number."}
          </EmptyState>
        )}
      </section>
    </>
  );
}

function RenameDialog({ customer, onClose, onDone }) {
  const toast = useToast();
  const [name, setName] = useState(customer.name || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/admin/customers/${customer.id}`, { name });
      toast.success("Customer updated.");
      await onDone();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Edit customer" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <FormError>{error}</FormError>
        <p className="small ink-2">Phone {phone(customer.phone)} · {plural(customer.visits, "visit")} since {customer.since}</p>
        <label className="field">
          <span className="field-label">Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
        </label>
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save</button>
      </form>
    </Dialog>
  );
}
