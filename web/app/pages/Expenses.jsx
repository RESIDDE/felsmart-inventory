// Company expenses. Staff record them as entries: one expense, or several entered together (e.g. a trip's fuel, tolls
// and clearing) under one optional title with one date and payment method. The list shows each entry as one row
// that opens to show its expenses; totals and categories count every expense.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, monthLabel, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../business.jsx";
import { ActionButton, Choices, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, Tile, rowProps, useSave, Pager, usePager, Panel } from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";

function periods() {
  const now = today();
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  const last = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return [
    ["month", "This month", (e) => e.spent_on.startsWith(now.slice(0, 7)), monthLabel(now.slice(0, 7))],
    ["last", "Last month", (e) => e.spent_on.startsWith(last), monthLabel(last)],
    ["year", "This year", (e) => e.spent_on.startsWith(now.slice(0, 4)), now.slice(0, 4)],
    ["all", "All time", () => true, "all time"],
  ];
}

export default function Expenses() {
  const biz = useBiz();
  usePageTitle(`Company expenses · ${biz.name}`);
  const state = usePolling(biz.api("/expenses"), 30000);
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(null); // {} for a new entry, { link_id } to start one for a vehicle etc., or the entry being edited

  // ?link=12 records an expense against record 12 (a vehicle, a farm batch, a property: whatever this business ties costs to)
  // ?new=1 opens a blank entry (from the dashboard)
  useEffect(() => {
    const link = params.get("link");
    if (link || params.get("new")) {
      setForm(link ? { link_id: Number(link) } : {});
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  return (
    <>
      <PageHeader title="Company expenses">
        <Can page="expenses" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Record expenses</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <ExpenseBook data={data} onEdit={setForm} />}
      </Loaded>
      {form && state.data ? (
        <EntryForm entry={form.key ? form : null} start={form} data={state.data} onClose={() => setForm(null)}
          onSaved={() => { state.reload(); setForm(null); }} />
      ) : null}
    </>
  );
}

/** Expenses as entries, newest first: those recorded together share an entry ("g" + group id), others stand alone. */
function entriesOf(expenses, groups) {
  const out = [];
  const byGroup = {};
  for (const e of expenses) {
    if (!e.group_id) { out.push({ key: `e${e.id}`, title: "", lines: [e] }); continue; }
    if (!byGroup[e.group_id]) {
      byGroup[e.group_id] = { key: `g${e.group_id}`, title: groups[e.group_id] || "", lines: [] };
      out.push(byGroup[e.group_id]);
    }
    byGroup[e.group_id].lines.push(e);
  }
  for (const entry of out) entry.lines.sort((a, b) => a.id - b.id);   // in the order they were entered
  return out;
}

const unique = (xs) => [...new Set(xs)];

function ExpenseBook({ data, onEdit }) {
  const biz = useBiz();
  const PERIODS = useMemo(periods, []);
  const [period, setPeriod] = useState("month");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(() => new Set());
  const [, , inPeriod, periodName] = PERIODS.find((p) => p[0] === period);
  const entries = useMemo(() => entriesOf(data.expenses, data.groups || {}), [data]);
  const toggle = (key) => setExpanded((was) => { const next = new Set(was); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const q = query.trim().toLowerCase();

  const scoped = data.expenses.filter(inPeriod);
  const matches = (e) => inPeriod(e) && (!category || e.category === category)
    && (!q || [e.description, e.paid_to, e.category, e.link, e.reference].some((x) => x && x.toLowerCase().includes(q)));
  const rows = scoped.filter(matches);
  const titleMatch = (entry) => q && entry.title.toLowerCase().includes(q);
  // each entry with the expenses that fit the period, category and search (all of them when its title matches)
  const shownEntries = entries
    .map((entry) => ({ entry, lines: entry.lines.filter((e) => (titleMatch(entry) ? inPeriod(e) && (!category || e.category === category) : matches(e))) }))
    .filter((x) => x.lines.length);
  const total = scoped.reduce((s, e) => s + e.amount, 0);
  const shown = rows.reduce((s, e) => s + e.amount, 0);
  const linked = scoped.filter((e) => e.link_id).reduce((s, e) => s + e.amount, 0);
  const byCategory = Object.entries(scoped.reduce((m, e) => ({ ...m, [e.category]: (m[e.category] || 0) + e.amount }), {}))
    .sort((a, b) => b[1] - a[1]);
  const top = byCategory[0];

  const pager = usePager(shownEntries);
  return (
    <>
      <div className="toolbar bare">
        <Segmented value={period} onChange={setPeriod} label="Period"
          options={PERIODS.map(([value, label, test]) => ({ value, label, count: data.expenses.filter(test).length }))} />
      </div>
      <div className="tiles">
        <Tile label={`Spent · ${periodName}`} value={nairaShort(total)} title={naira(total)} hint={plural(scoped.length, "expense")} />
        <Tile label="Biggest category" value={top ? nairaShort(top[1]) : "—"} hint={top ? top[0] : "nothing yet"} />
        {data.link ? (
          <Tile label={`On ${data.link.many}`} value={nairaShort(linked)} title={naira(linked)} hint={`costs tied to a ${data.link.one}`} />
        ) : <Tile label="Average expense" value={nairaShort(scoped.length ? total / scoped.length : 0)} hint={periodName} />}
        <Tile label="Running costs" value={nairaShort(total - linked)} title={naira(total - linked)} hint="rent, salaries, power…" />
      </div>

      <div className="split">
        <section className="card flush">
          <div className="toolbar">
            <div className="toolbar-filters start">
              <select className="select sm" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                <option value="">All categories</option>
                {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <SearchInput value={query} onChange={setQuery} placeholder={data.link ? `Description, paid to, ${data.link.one}` : "Description, paid to"} />
            </div>
          </div>
          {shownEntries.length ? (
            <><div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Date</th><th>Expense</th><th className="hide-sm">Category</th><th className="hide-md">Paid by</th><th className="right">Amount</th></tr>
                </thead>
                <tbody>
                  {pager.rows.map(({ entry, lines }) => {
                    const many = entry.lines.length > 1;
                    const first = lines[0];
                    const open = expanded.has(entry.key);
                    const cats = unique(lines.map((e) => e.category));
                    return (
                      <Fragment key={entry.key}>
                        <tr {...rowProps(() => onEdit(entry))}>
                          <td className="nowrap small">{date(first.spent_on)}</td>
                          <td>
                            <div className="entry-cell">
                              {many ? (
                                <button type="button" className={`entry-toggle${open ? " open" : ""}`} aria-expanded={open}
                                  aria-label={`${open ? "Hide" : "Show"} the ${entry.lines.length} expenses`} onClick={() => toggle(entry.key)}>
                                  <Icon name="chevronRight" size={16} />
                                </button>
                              ) : null}
                              <button type="button" className="cell-btn" onClick={() => onEdit(entry)}>
                                <b className="normal">{entry.title || (many ? `${entry.lines.length} expenses` : first.description)}</b>
                                <span>
                                  {many ? `${plural(entry.lines.length, "expense")}${lines.length < entry.lines.length ? ` (${lines.length} shown)` : ""} · `
                                    + unique(lines.map((e) => e.description)).slice(0, 3).join(", ") + (lines.length > 3 ? "…" : "")
                                    : [entry.title ? first.description : null, first.paid_to, first.link].filter(Boolean).join(" · ") || "—"}
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="hide-sm"><span className="chip chip-neutral">{cats.length === 1 ? cats[0] : `${cats.length} categories`}</span></td>
                          <td className="hide-md small ink-2">{first.method || "—"}</td>
                          <td className="right num">{naira(lines.reduce((sum, e) => sum + e.amount, 0))}</td>
                        </tr>
                        {many && open ? lines.map((e) => (
                          <tr key={e.id} {...rowProps(() => onEdit(entry))} className="clickable entry-line">
                            <td />
                            <td>
                              <span className="cell-btn static">
                                <span className="normal">{e.description}</span>
                                {e.paid_to || e.link ? <span>{[e.paid_to, e.link].filter(Boolean).join(" · ")}</span> : null}
                              </span>
                            </td>
                            <td className="hide-sm"><span className="chip chip-outline">{e.category}</span></td>
                            <td className="hide-md" />
                            <td className="right num small">{naira(e.amount)}</td>
                          </tr>
                        )) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr><td colSpan={2} className="small muted">{plural(rows.length, "expense")}{category || q ? " shown" : ""}
                    {shownEntries.length !== rows.length ? ` in ${plural(shownEntries.length, "entry", "entries")}` : ""}</td>
                    <td className="hide-sm" /><td className="hide-md" /><td className="right num strong">{naira(shown)}</td></tr>
                </tfoot>
              </table>
            </div>
            <Pager pager={pager} label="entries" /></>
          ) : (
            <EmptyState icon="wallet" title={data.expenses.length ? "No expenses here" : "No expenses yet"}>
              {data.expenses.length ? `Nothing recorded for ${periodName}${category ? ` under ${category}` : ""}.` : "Record rent, salaries, diesel, repairs and anything else the company pays for."}
            </EmptyState>
          )}
        </section>

        <Panel title="By category" id="exp-cats" collapsible className="sticky-panel" aside={<span className="period">{periodName}</span>}>
          {byCategory.length ? (
            <ul className="cat-bars">
              {byCategory.map(([name, amount]) => (
                <li key={name}>
                  <button type="button" className={`cat-bar${category === name ? " on" : ""}`} aria-pressed={category === name}
                    onClick={() => setCategory(category === name ? "" : name)}>
                    <span className="between"><span className="small">{name}</span><b className="num small">{naira(amount)}</b></span>
                    <span className="cat-track"><span style={{ width: `${Math.max(2, (100 * amount) / byCategory[0][1])}%` }} /></span>
                    <span className="xsmall muted">{(100 * amount) / total < 1 ? "under 1%" : `${Math.round((100 * amount) / total)}%`} of spending</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <span className="muted small">Nothing recorded for {periodName}.</span>}
          <p className="muted xsmall" style={{ marginTop: 16 }}>Change the list of categories in <Link to={biz.to("/settings")}>Settings</Link>.</p>
        </Panel>
      </div>
    </>
  );
}

let lastKey = 0;
const blankLine = (extra = {}) => ({ key: ++lastKey, id: null, description: "", category: "", amount: "", paid_to: "", link_id: "", ...extra });
const isBlank = (l) => !l.description.trim() && !l.amount && !l.category && !l.paid_to.trim() && !l.link_id;

/** Record (or edit) an entry: one expense or several, with one date, payment method, reference and optional title. */
function EntryForm({ entry, start, data, onClose, onSaved }) {
  const biz = useBiz();
  const first = entry?.lines[0];
  const [head, setHead] = useState(() => ({
    title: entry?.title || "",
    spent_on: first?.spent_on || today(),
    method: first?.method || data.methods[0],
    reference: first?.reference || "",
  }));
  const [lines, setLines] = useState(() => (entry
    ? entry.lines.map((e) => blankLine({ id: e.id, description: e.description, category: e.category, amount: String(e.amount),
      paid_to: e.paid_to || "", link_id: e.link_id ? String(e.link_id) : "" }))
    : [blankLine({ link_id: start.link_id ? String(start.link_id) : "" })]));
  const [focusKey, setFocusKey] = useState(null);
  const listRef = useRef(null);
  const { busy, error, save } = useSave();
  const used = lines.filter((l) => !isBlank(l));
  const total = used.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
  const categories = unique([...data.categories, ...(entry ? entry.lines.map((e) => e.category) : [])]);
  const linkLabel = data.link ? data.link.one[0].toUpperCase() + data.link.one.slice(1) : "";

  useEffect(() => {   // a new line: put the cursor in it
    if (focusKey) listRef.current?.querySelector(`[data-key="${focusKey}"] input`)?.focus();
  }, [focusKey]);

  const setLine = (key, patch) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  function addLine() {
    const line = blankLine();
    setLines([...lines, line]);
    setFocusKey(line.key);
  }

  async function submit(e) {
    e.preventDefault();
    const body = { ...head, lines: used.map(({ key, ...l }) => l) };
    const n = used.length;
    const r = await save(biz.api(entry ? `/expense-entries/${entry.key}` : "/expense-entries"), body,
      entry ? "Expenses saved." : n === 1 ? "Expense recorded." : `${n} expenses recorded · ${naira(total)}.`);
    if (r) onSaved();
  }

  const n = used.length;
  return (
    <Dialog title={entry ? (entry.lines.length > 1 || entry.title ? "Edit expenses" : "Edit expense") : "Record expenses"}
      onClose={onClose} width={820} closeOnOutside={false}>
      <form className="form doc-form" onSubmit={submit}>
        <section className="form-section first">
          <label className="field"><span className="field-label">Title <span className="field-hint">(optional: names several expenses
            recorded together, e.g. Trip to Apapa port, Week 48 petty cash)</span></span>
            <input className="input sm" value={head.title} onChange={(e) => setHead({ ...head, title: e.target.value })} maxLength={120} /></label>
          <div className="form-grid">
            <label className="field"><span className="field-label">Date</span>
              <input className="input sm" type="date" value={head.spent_on} max={today()} required
                onChange={(e) => setHead({ ...head, spent_on: e.target.value })} /></label>
            <label className="field"><span className="field-label">Reference <span className="field-hint">(optional)</span></span>
              <input className="input sm" value={head.reference} onChange={(e) => setHead({ ...head, reference: e.target.value })} maxLength={80}
                placeholder="Receipt or transfer number" /></label>
          </div>
          <div className="field">
            <span className="field-label">Paid by</span>
            <Choices value={head.method} onChange={(method) => setHead({ ...head, method })} options={data.methods.map((m) => [m, m])} label="Payment method" />
          </div>
        </section>

        <section className="form-section">
          <h3>{lines.length === 1 ? "Expense" : `Expenses (${lines.length})`}</h3>
          <ol className="exp-lines" ref={listRef}>
            {lines.map((l, i) => (
              <li key={l.key} className="exp-line" data-key={l.key}>
                <span className="exp-n" aria-hidden="true">{i + 1}</span>
                <div className="exp-fields">
                  <div className="exp-top">
                    <label className="field"><span className="field-label">What was it for?</span>
                      <input className="input sm" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} maxLength={200}
                        required={!isBlank(l) || lines.length === 1} autoFocus={i === 0 && !entry}
                        placeholder={i === 0 ? "e.g. Diesel for showroom generator" : "e.g. Port charges"} aria-label={`Expense ${i + 1}: what was it for?`} /></label>
                    <div className="field exp-amount">
                      <label className="field-label" htmlFor={`exp-amount-${l.key}`}>Amount</label>
                      <MoneyInput id={`exp-amount-${l.key}`} className="sm" value={l.amount} onChange={(amount) => setLine(l.key, { amount })}
                        required={!isBlank(l) || lines.length === 1} />
                    </div>
                  </div>
                  <div className="exp-more">
                    <label className="field"><span className="field-label">Category</span>
                      <select className="select sm" value={l.category} onChange={(e) => setLine(l.key, { category: e.target.value })}
                        required={!isBlank(l) || lines.length === 1} aria-label={`Expense ${i + 1}: category`}>
                        <option value="">Choose…</option>
                        {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select></label>
                    <label className="field"><span className="field-label">Paid to <span className="field-hint">(optional)</span></span>
                      <input className="input sm" value={l.paid_to} onChange={(e) => setLine(l.key, { paid_to: e.target.value })} maxLength={120}
                        placeholder="Person or company" /></label>
                    {data.link ? (
                      <label className="field"><span className="field-label">{linkLabel} <span className="field-hint">(optional)</span></span>
                        <select className="select sm" value={l.link_id} onChange={(e) => setLine(l.key, { link_id: e.target.value })}
                          aria-label={`Expense ${i + 1}: ${data.link.one}`}>
                          <option value="">No particular {data.link.one}</option>
                          {data.links.map((v) => <option key={v.id} value={v.id}>{v.label}{v.status === "sold" || v.status === "closed" ? ` · ${v.status}` : ""}</option>)}
                        </select></label>
                    ) : null}
                  </div>
                </div>
                {lines.length > 1 ? (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm exp-remove" aria-label={`Remove expense ${i + 1}`}
                    onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><Icon name="x" size={16} /></button>
                ) : null}
              </li>
            ))}
          </ol>
          <div className="row wrap">
            <button type="button" className="btn btn-sm" onClick={addLine} disabled={lines.length >= 50}>
              <Icon name="plus" size={16} />Add another expense
            </button>
            {data.link ? <span className="muted xsmall">An expense for one {data.link.one} counts against it.</span> : null}
          </div>
        </section>

        <div className="doc-form-foot">
          <FormError>{error}</FormError>
          <div className="between wrap">
            <span className="small ink-2">
              {n ? <>{plural(n, "expense")} · total <b className="num accent">{naira(total)}</b></> : "Nothing entered yet"}
            </span>
            <div className="row wrap">
              {entry ? (
                <Can page="expenses" action="delete"><ActionButton post={biz.api(`/expense-entries/${entry.key}/delete`)} className="btn btn-sm btn-danger-outline"
                  confirm={entry.lines.length > 1 ? `Yes, delete all ${entry.lines.length}` : "Yes, delete it"} success="Deleted." onDone={onSaved}>
                  <Icon name="trash" size={16} />Delete
                </ActionButton></Can>
              ) : null}
              <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn btn-primary" type="submit" disabled={busy || !n}>
                {busy ? <Spinner /> : null}{entry ? "Save changes" : n > 1 ? `Record ${n} expenses` : "Record expense"}
              </button>
            </div>
          </div>
          {entry ? <p className="muted xsmall">Recorded by {first.created_by} on {date(first.created_at)}.</p> : null}
        </div>
      </form>
    </Dialog>
  );
}
