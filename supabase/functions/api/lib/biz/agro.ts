// FEL Agro: farming and selling produce.
//
// Fields, poultry houses and ponds hold batches (a crop season, a flock, a pond stocking). Costs are recorded as
// expenses tied to a batch; harvests put produce into stock; produce is sold by the bag, crate, bird or kilogram.

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { log, naira } from "../core.ts";
import { Routes } from "../routes.ts";
import { link, short } from "../dashboard.ts";
import { addDays, day, dayField, daysBetween, g, get, money, Now, pyRound, qtyText, quantity, sum, T, text, ts } from "../util.ts";

type R = Record<string, any>;

const ITEM = { one: "produce line", many: "produce", a: "produce from stock" };
const LINK = { one: "farm batch", many: "farm batches", ref: "batch" };
const PLOT_KINDS: Record<string, string> = {
  field: "Field", poultry: "Poultry house", pond: "Fish pond", pen: "Livestock pen", greenhouse: "Greenhouse",
};
const BATCH_KINDS: Record<string, string> = { crop: "Crop", poultry: "Poultry", fish: "Fish", livestock: "Livestock" };
const UNITS = ["bag", "crate", "bird", "kg", "tonne", "basket", "head", "litre"];
const DECIMAL_UNITS = new Set(["kg", "tonne", "litre"]);

const has = (o: Record<string, string>, k: any) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
const toInt = (v: any) => {
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return NaN;
};

export const decimals = (unit: string) => (DECIMAL_UNITS.has(unit) ? 2 : 0);

/** 12 bags, 1 crate, 250.5 kg */
function unitText(qty: number, unit: string) {
  if (DECIMAL_UNITS.has(unit)) return `${qtyText(qty)} ${unit}`;
  return `${qtyText(qty)} ${unit}${qty === 1 ? "" : "s"}`;
}

async function produce(con: Db, id: number) {
  const p = await con.one("SELECT * FROM produce WHERE id = ?", id);
  if (!p) throw new AppError("That produce isn't on record.", 404);
  return p;
}

async function batch(con: Db, id: number) {
  const b = await con.one("SELECT * FROM batches WHERE id = ?", id);
  if (!b) throw new AppError("That batch isn't on record.", 404);
  return b;
}

async function move(con: Db, now: Now, produceId: number, kind: string, qty: number, batchId: number | null = null,
  ref: [string | null, number | null] = [null, null], note: string | null = null, onDay: string | null = null) {
  await con.run("UPDATE produce SET qty = round(CAST(qty + ? AS NUMERIC), 2), updated_at = ? WHERE id = ?", qty, ts(now), produceId);
  await con.run("INSERT INTO produce_moves (produce_id, on_day, kind, qty, batch_id, ref_type, ref_id, note, created_by, " +
    "created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    produceId, onDay || day(now), kind, qty, batchId, ref[0], ref[1], note, con.actor, ts(now));
}

// ---------------------------------------------------------------- what the sales engine needs

async function lineFor(con: Db, itemId: number, line: any, forSale: boolean, _saleId: number | null) {
  const p = await con.one("SELECT * FROM produce WHERE id = ?", itemId);
  if (!p) throw new AppError("Produce on this document is no longer on record.", 404);
  const qty = quantity(get(line, "qty", 1), `Quantity of ${p.name}`, decimals(p.unit))!;
  if (forSale && qty > p.qty + 1e-9) {
    throw new AppError(p.qty > 0 ? `Only ${unitText(p.qty, p.unit)} of ${p.name} in store.` : `No ${p.name} in store.`);
  }
  const price = money(get(line, "unit_price", p.price), `Price of ${p.name}`);
  return { description: p.name, details: `Per ${p.unit}`, qty, unit: p.unit, unit_price: price };
}

async function canSell(con: Db, itemId: number, qty: number) {
  const left = await con.scalar("SELECT qty FROM produce WHERE id = ?", itemId);
  return left !== null && left + 1e-9 >= qty;
}

async function onSold(con: Db, now: Now, saleId: number, items: Line[], customerName: string, invoiceNo: string) {
  for (const x of items) {
    if (x.item_id) await move(con, now, x.item_id, "sale", -x.qty, null, ["sale", saleId], `${invoiceNo} to ${customerName}`);
  }
}

async function onVoid(con: Db, now: Now, sale: R, items: Line[]) {
  for (const x of items) {
    if (x.item_id && (await con.one("SELECT 1 FROM produce WHERE id = ?", x.item_id))) {
      await move(con, now, x.item_id, "return", x.qty, null, ["sale", sale.id], `${sale.invoice_no} voided`);
    }
  }
}

async function onRelease(con: Db, now: Now, sale: R, items: Line[]) {
  for (const x of items) {
    if (x.item_id && (await con.one("SELECT 1 FROM produce WHERE id = ?", x.item_id))) {
      await move(con, now, x.item_id, "return", x.qty, null, ["sale", sale.id], `${sale.invoice_no} edited`);
    }
  }
}

async function stockForForms(con: Db) {
  return (await con.rows("SELECT * FROM produce ORDER BY name")).map((p) => ({
    id: p.id, title: p.name, label: `${p.name} (per ${p.unit})`, price: p.price,
    available: p.qty, unit: p.unit, decimals: decimals(p.unit),
    status: p.qty <= 0 ? "out" : "ok",
    hint: p.qty > 0 ? `${unitText(p.qty, p.unit)} in store` : "None in store",
  }));
}

async function linkExists(con: Db, id: number) {
  return !!(await con.one("SELECT 1 FROM batches WHERE id = ?", id));
}

async function linkOptions(con: Db) {
  return (await con.rows("SELECT * FROM batches ORDER BY status = 'closed', started_on DESC"))
    .map((b) => ({ id: b.id, label: `${b.name} (${b.batch_no})`, status: b.status === "closed" ? "closed" : "active" }));
}

async function counts(con: Db, now: Now) {
  const soon = addDays(day(now), 7);
  return {
    due: (await con.scalar("SELECT COUNT(*) FROM batches WHERE status = 'growing' AND expected_on IS NOT NULL " +
      "AND expected_on <= ?", soon)) || 0,
  };
}

// ---------------------------------------------------------------- the Farm page: plots and batches

// ---------------------------------------------------------------- deleting what was added by mistake

async function removePlot(con: Db, now: Now, id: number) {
  const p = await con.one("SELECT name FROM plots WHERE id = ?", id);
  if (!p) throw new AppError("That field, house or pond isn't on record.", 404);
  if (await con.one("SELECT 1 FROM batches WHERE plot_id = ?", id)) {
    throw new AppError(`${p.name} has batches on record, so it can't be deleted.`);
  }
  await con.run("DELETE FROM plots WHERE id = ?", id);
  await log(con, now, "plot.deleted", `Deleted ${p.name}`, "plot", id);
  return { ok: true };
}

async function removeBatch(con: Db, now: Now, id: number) {
  const b = await con.one("SELECT batch_no, name FROM batches WHERE id = ?", id);
  if (!b) throw new AppError("That batch isn't on record.", 404);
  if (await con.one("SELECT 1 FROM produce_moves WHERE batch_id = ?", id)) {
    throw new AppError(`${b.batch_no} has harvests on record, so it can't be deleted. Close it instead.`);
  }
  if (await con.one("SELECT 1 FROM expenses WHERE link_id = ?", id)) {
    throw new AppError(`${b.batch_no} has costs recorded against it, so it can't be deleted. Close it instead.`);
  }
  await con.run("DELETE FROM batches WHERE id = ?", id);
  await log(con, now, "batch.deleted", `Deleted batch ${b.batch_no} (${b.name})`, "batch", id);
  return { ok: true };
}

async function removeProduce(con: Db, now: Now, id: number) {
  const p = await con.one("SELECT name FROM produce WHERE id = ?", id);
  if (!p) throw new AppError("That produce isn't on record.", 404);
  const used = await con.one("SELECT 1 FROM produce_moves WHERE produce_id = ? UNION ALL SELECT 1 FROM sale_items WHERE item_id = ? " +
    "UNION ALL SELECT 1 FROM proforma_items WHERE item_id = ? LIMIT 1", id, id, id);
  if (used) throw new AppError(`${p.name} has been harvested, sold or quoted, so it stays on record.`);
  await con.run("DELETE FROM produce WHERE id = ?", id);
  await log(con, now, "produce.deleted", `Deleted produce ${p.name}`, "produce", id);
  return { ok: true };
}

async function savePlot(con: Db, now: Now, id: number | null, body: any) {
  const kind = get(body, "kind") || "";
  if (!has(PLOT_KINDS, kind)) throw new AppError("Choose what kind of place this is.");
  const name = text(body, "name", 80, "Give it a name, e.g. Field A or Poultry house 2.");
  if (await con.one("SELECT 1 FROM plots WHERE lower(name) = lower(?) AND id != ?", name, id || 0)) {
    throw new AppError("Another place already has that name.");
  }
  const vals = [name, kind, text(body, "size", 60), text(body, "location", 120), text(body, "notes", 400)];
  if (id) {
    await con.run("UPDATE plots SET name = ?, kind = ?, size = ?, location = ?, notes = ? WHERE id = ?", ...vals, id);
  } else {
    id = await con.insert("INSERT INTO plots (name, kind, size, location, notes, created_at) VALUES (?,?,?,?,?,?)", ...vals, ts(now));
  }
  await log(con, now, "plot.saved", `Saved ${PLOT_KINDS[kind].toLowerCase()} ${name}`, "plot", id);
  return { ok: true, id };
}

async function saveBatch(con: Db, now: Now, id: number | null, body: any) {
  const kind = get(body, "kind") || "";
  if (!has(BATCH_KINDS, kind)) throw new AppError("Choose crop, poultry, fish or livestock.");
  let plotId: any = get(body, "plot_id") || null;
  if (T(plotId)) {
    plotId = toInt(plotId);
    if (Number.isNaN(plotId) || !(await con.one("SELECT 1 FROM plots WHERE id = ?", plotId))) {
      throw new AppError("That field, house or pond isn't on record.");
    }
  }
  const started = dayField(body, "started_on", "start date", now)!;
  const expected = dayField(body, "expected_on", "expected harvest date", now, false);
  if (expected && expected < started) throw new AppError("The expected harvest is before the start date.");
  const name = text(body, "name", 100, "Name the batch, e.g. Maize, wet season 2026.");
  const startCount = text(body, "start_count", 80);
  const f = [plotId, kind, name, started, expected, startCount, text(body, "notes", 600)];
  if (id) {
    await batch(con, id);
    await con.run("UPDATE batches SET plot_id = ?, kind = ?, name = ?, started_on = ?, expected_on = ?, start_count = ?, " +
      "notes = ?, updated_at = ? WHERE id = ?", ...f, ts(now), id);
    await log(con, now, "batch.edited", `Edited batch ${name}`, "batch", id);
  } else {
    const num = await nextNumber(con, "batch", "BCH");
    id = await con.insert("INSERT INTO batches (batch_no, plot_id, kind, name, started_on, expected_on, start_count, " +
      "notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", num, ...f, ts(now), ts(now));
    await log(con, now, "batch.started", `Started ${name} (${num})` + (startCount ? `: ${startCount}` : ""), "batch", id);
  }
  return { ok: true, id };
}

async function harvest(con: Db, now: Now, id: number, body: any) {
  const b = await batch(con, id);
  if (b.status === "closed") throw new AppError("This batch is closed. Reopen it, or record the harvest against another batch.");
  const produceId = toInt(get(body, "produce_id"));
  if (Number.isNaN(produceId)) throw new AppError("Choose what was harvested.");
  const p = await produce(con, produceId);
  const qty = quantity(get(body, "qty"), "Quantity harvested", decimals(p.unit))!;
  const on = dayField(body, "harvested_on", "harvest date", now)!;
  if (on < b.started_on) throw new AppError("The harvest date is before the batch started.");
  await move(con, now, produceId, "harvest", qty, id, [null, null], text(body, "note", 200) || b.name, on);
  await log(con, now, "batch.harvest", `Harvested ${unitText(qty, p.unit)} of ${p.name} from ${b.name}`, "batch", id);
  if (T(get(body, "close"))) await closeBatch(con, now, id, { closed_on: on });
  return { ok: true };
}

async function closeBatch(con: Db, now: Now, id: number, body: any) {
  const b = await batch(con, id);
  if (b.status === "closed") {
    await con.run("UPDATE batches SET status = 'growing', closed_on = NULL, updated_at = ? WHERE id = ?", ts(now), id);
    await log(con, now, "batch.reopened", `Reopened ${b.name}`, "batch", id);
    return { ok: true };
  }
  const on = dayField(body, "closed_on", "closing date", now);
  await con.run("UPDATE batches SET status = 'closed', closed_on = ?, updated_at = ? WHERE id = ?", on, ts(now), id);
  await log(con, now, "batch.closed", `Closed ${b.name}: season or flock finished`, "batch", id);
  return { ok: true };
}

async function farm(con: Db, now: Now) {
  const today = day(now);
  const costs = new Map<number, number>();
  for (const r of await con.rows("SELECT link_id, SUM(amount) AS total FROM expenses WHERE link_id IS NOT NULL GROUP BY link_id")) {
    costs.set(r.link_id, r.total);
  }
  const harvests = new Map<number, R[]>();
  for (const r of await con.rows("SELECT m.batch_id, m.produce_id, p.name, p.unit, p.price, SUM(m.qty) AS qty, MAX(m.on_day) AS last " +
    "FROM produce_moves m JOIN produce p ON p.id = m.produce_id WHERE m.kind = 'harvest' " +
    "GROUP BY m.batch_id, m.produce_id, p.name, p.unit, p.price")) {
    if (!harvests.has(r.batch_id)) harvests.set(r.batch_id, []);
    harvests.get(r.batch_id)!.push(r);
  }
  const plots = new Map<number, R>();
  for (const p of await con.rows("SELECT * FROM plots ORDER BY name")) plots.set(p.id, p);
  const batches: R[] = [];
  for (const b of await con.rows("SELECT * FROM batches ORDER BY status = 'closed', started_on DESC")) {
    const h = harvests.get(b.id) || [];
    b.plot = plots.get(b.plot_id)?.name ?? null;
    b.cost = costs.get(b.id) ?? 0;
    b.harvests = h.map((x) => ({
      name: x.name, unit: x.unit, qty: pyRound(x.qty, 2), value: Math.trunc(x.qty * x.price),
      text: unitText(pyRound(x.qty, 2), x.unit), last: x.last,
    }));
    b.harvest_value = sum(b.harvests.map((x: R) => x.value));
    b.days = daysBetween(b.started_on, b.closed_on || today);
    b.due_in = b.expected_on && b.status === "growing" ? daysBetween(today, b.expected_on) : null;
    batches.push(b);
  }
  for (const p of plots.values()) {
    p.kind_label = PLOT_KINDS[p.kind] ?? p.kind;
    p.current = batches.filter((b) => b.plot_id === p.id && b.status === "growing").map((b) => b.name);
  }
  const growing = batches.filter((b) => b.status === "growing");
  const seasonStart = addDays(today, -365);
  const thisYear = batches.filter((b) => b.started_on >= seasonStart);
  return {
    plots: [...plots.values()],
    batches,
    produce: (await con.rows("SELECT * FROM produce ORDER BY name"))
      .map((p) => ({ id: p.id, name: p.name, unit: p.unit, decimals: decimals(p.unit) })),
    plot_kinds: PLOT_KINDS, batch_kinds: BATCH_KINDS,
    summary: {
      growing: growing.length,
      due: growing.filter((b) => b.due_in !== null && b.due_in <= 7).length,
      cost_growing: sum(growing.map((b) => b.cost)),
      harvest_year: sum(thisYear.map((b) => b.harvest_value)),
      cost_year: sum(thisYear.map((b) => b.cost)),
    },
  };
}

async function batchDetail(con: Db, _now: Now, id: number) {
  const b: R = { ...(await batch(con, id)) };
  b.plot = b.plot_id ? await con.scalar("SELECT name FROM plots WHERE id = ?", b.plot_id) : null;
  b.expenses = await con.rows("SELECT id, spent_on, category, description, amount FROM expenses WHERE link_id = ? " +
    "ORDER BY spent_on DESC, id DESC", id);
  b.harvest_list = await con.rows("SELECT m.on_day, m.qty, m.note, p.name, p.unit FROM produce_moves m JOIN produce p " +
    "ON p.id = m.produce_id WHERE m.batch_id = ? AND m.kind = 'harvest' ORDER BY m.on_day DESC, m.id DESC", id);
  for (const h of b.harvest_list) h.text = unitText(h.qty, h.unit);
  b.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'batch' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 20", id);
  return b;
}

// ---------------------------------------------------------------- the Produce page

async function saveProduce(con: Db, now: Now, id: number | null, body: any) {
  const unit = String(get(body, "unit") || "").trim().toLowerCase();
  if (!UNITS.includes(unit)) throw new AppError("Choose the unit it's sold in.");
  const name = text(body, "name", 80, "Name the produce, e.g. Maize (100 kg bag).");
  if (await con.one("SELECT 1 FROM produce WHERE lower(name) = lower(?) AND id != ?", name, id || 0)) {
    throw new AppError("Produce with that name is already on record.");
  }
  const price = money(get(body, "price"), "Price per unit");
  if (id) {
    const old = await produce(con, id);
    await con.run("UPDATE produce SET name = ?, unit = ?, price = ?, notes = ?, updated_at = ? WHERE id = ?",
      name, unit, price, text(body, "notes", 400), ts(now), id);
    const note = price !== old.price ? `: price ${naira(old.price)} → ${naira(price)} per ${unit}` : "";
    await log(con, now, "produce.edited", `Edited ${name}${note}`, "produce", id);
  } else {
    id = await con.insert("INSERT INTO produce (name, unit, price, notes, created_at, updated_at) VALUES (?,?,?,?,?,?)",
      name, unit, price, text(body, "notes", 400), ts(now), ts(now));
    await log(con, now, "produce.added", `Added ${name} at ${naira(price)} per ${unit}`, "produce", id);
  }
  return { ok: true, id };
}

/** Losses (spoilt, died, eaten by pests) and corrections after counting what's in store. */
async function adjustProduce(con: Db, now: Now, id: number, body: any) {
  const p = await produce(con, id);
  const c = get(body, "counted");
  const raw = c === null || c === undefined ? "" : String(c === true ? "True" : c === false ? "False" : c).trim().replace(/,/g, "");
  const counted = ["0", "0.0", "0.00"].includes(raw) ? 0 : quantity(raw, "Quantity counted", decimals(p.unit))!;
  const reason = text(body, "reason", 200, "Say why, e.g. spoilt in store, birds died, or after a stock count.");
  const change = pyRound(counted - p.qty, 2);
  if (change === 0) throw new AppError("That's the amount already recorded, so nothing changes.");
  await move(con, now, id, change < 0 ? "loss" : "count", change, null, [null, null], reason);
  await log(con, now, "produce.adjusted", `${p.name}: ${unitText(p.qty, p.unit)} → ${unitText(counted, p.unit)} (${reason})`,
    "produce", id);
  return { ok: true };
}

async function produceList(con: Db, now: Now) {
  const since = addDays(day(now), -30);
  const flows = new Map<number, R>();
  for (const r of await con.rows("SELECT produce_id, kind, SUM(qty) AS q FROM produce_moves WHERE on_day >= ? GROUP BY produce_id, kind",
    since)) {
    if (!flows.has(r.produce_id)) flows.set(r.produce_id, {});
    flows.get(r.produce_id)![r.kind] = r.q;
  }
  const out: R[] = [];
  for (const p of await con.rows("SELECT * FROM produce ORDER BY name")) {
    const f = flows.get(p.id) || {};
    p.qty = pyRound(p.qty, 2);
    p.decimals = decimals(p.unit);
    p.value = Math.trunc(p.qty * p.price);
    p.in_store = unitText(p.qty, p.unit);
    p.harvested_30 = pyRound(f.harvest ?? 0, 2);
    p.sold_30 = pyRound(-((f.sale ?? 0) + (f.return ?? 0)), 2);
    p.lost_30 = pyRound(-(f.loss ?? 0), 2);
    out.push(p);
  }
  return {
    produce: out, units: UNITS,
    summary: { lines: out.length, value: sum(out.map((p) => p.value)), empty: out.filter((p) => p.qty <= 0).length },
  };
}

async function produceDetail(con: Db, _now: Now, id: number) {
  const p: R = { ...(await produce(con, id)) };
  p.decimals = decimals(p.unit);
  p.moves = await con.rows("SELECT m.on_day, m.kind, m.qty, m.note, m.created_by, b.name AS batch FROM produce_moves m " +
    "LEFT JOIN batches b ON b.id = m.batch_id WHERE m.produce_id = ? ORDER BY m.on_day DESC, m.id DESC LIMIT 60", id);
  return p;
}

// ---------------------------------------------------------------- the Dashboard page: FEL Agro's own part

async function dashboard(con: Db, now: Now) {
  const today = day(now);
  const plots = await con.rows("SELECT * FROM plots ORDER BY kind, name");
  const growing = await con.rows("SELECT * FROM batches WHERE status = 'growing' ORDER BY expected_on NULLS FIRST, id");
  const onPlot = new Map<number, R[]>();
  for (const b of growing) {
    if (!onPlot.has(b.plot_id)) onPlot.set(b.plot_id, []);
    onPlot.get(b.plot_id)!.push(b);
  }
  const in14 = addDays(today, 14);
  const late = growing.filter((b) => b.expected_on && b.expected_on < today);
  const soon = growing.filter((b) => b.expected_on && today <= b.expected_on && b.expected_on <= in14);
  const produceRows = await con.rows("SELECT * FROM produce ORDER BY name");
  const store = sum(produceRows.map((p) => Math.max(p.qty, 0) * p.price));
  const sold = await con.rows("SELECT p.name AS label, p.unit, SUM(i.qty) AS n, SUM(i.amount) AS amount FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id JOIN produce p ON p.id = i.item_id WHERE s.status = 'active' " +
    "AND substr(s.sold_on, 1, 7) = ? GROUP BY p.id ORDER BY amount DESC LIMIT 5", today.slice(0, 7));
  const used = plots.filter((p) => (onPlot.get(p.id) || []).length).length;
  const s = (n: number, many = "s") => (n !== 1 ? many : "");

  const dot = (p: R) => {
    const batches = onPlot.get(p.id) || [];
    const due = batches.some((b) => b.expected_on && b.expected_on <= in14);
    const what = batches.map((b) => `${b.name} (harvest ${b.expected_on || "date not set"})`).join("; ") || "nothing growing";
    const words = p.name.split(/\s+/).filter((w: string) => w);   // "Poultry house 2" → PH2, "Field A" → FA, "Pond 1" → P1
    const label = words.map((w: string) => (/^\d+$/.test(w) ? w : w[0])).join("").toUpperCase().slice(0, 4);
    return {
      id: p.id, label, state: due ? "due" : batches.length ? "growing" : "idle", title: `${p.name} · ${what}`,
      link: batches.length ? link("farm", `batch=${batches[0].id}`) : link("farm"),
    };
  };
  const attention: R[] = [];
  if (late.length) {
    attention.push({ tone: "bad", title: `${late.length} harvest${s(late.length)} past the expected date`,
      detail: late.slice(0, 3).map((b) => b.name).join(", "), link: link("farm", `batch=${late[0].id}`) });
  }
  if (soon.length) {
    attention.push({ tone: "warn", title: `${soon.length} harvest${s(soon.length)} due in the next 2 weeks`,
      detail: soon.slice(0, 3).map((b) => b.name).join(", "), link: link("farm", `batch=${soon[0].id}`) });
  }
  return {
    tiles: [
      { key: "growing", label: "Growing now", icon: "sprout", value: growing.length, format: "count",
        sub: `${soon.length} harvest${s(soon.length)} due in 2 weeks` + (late.length ? ` · ${late.length} late` : ""),
        tone: late.length ? "warn" : "", link: link("farm") },
      { key: "store", label: "Produce in store", icon: "basket", value: store, format: "money",
        sub: `${produceRows.filter((p) => p.qty > 0).length} kinds of produce at selling price`, link: link("produce") },
    ],
    feature: {
      title: "The farm", page: "farm",
      dots: plots.map(dot),
      legend: [["growing", "Growing"], ["due", "Harvest soon"], ["idle", "Free"]],
      gauge: { value: plots.length ? pyRound((100 * used) / plots.length) : 0, label: "Fields, houses and ponds in use" },
      headline: `${growing.length} batch${s(growing.length, "es")} growing`,
      sub: `${used} of ${plots.length} places in use · ${short(store)} of produce in store`,
    },
    attention,
    top: {
      title: "Produce sold", period: "This month",
      rows: sold.map((r) => ({
        label: r.label, value: r.amount,
        sub: `${g(r.n)} ${r.unit}${r.n !== 1 && !(r.unit.endsWith("kg") || r.unit.endsWith("s")) ? "s" : ""}`,
      })),
      link: link("produce"),
    },
  };
}

const routes = new Routes();
routes.get("/farm", (c) => farm(c.con, c.now));
routes.get("/batches/(\\d+)", (c) => batchDetail(c.con, c.now, c.arg(1)));
routes.post("/plots", (c) => savePlot(c.con, c.now, null, c.body));
routes.post("/plots/(\\d+)", (c) => savePlot(c.con, c.now, c.arg(1), c.body));
routes.post("/batches", (c) => saveBatch(c.con, c.now, null, c.body));
routes.post("/batches/(\\d+)", (c) => saveBatch(c.con, c.now, c.arg(1), c.body));
routes.post("/batches/(\\d+)/harvest", (c) => harvest(c.con, c.now, c.arg(1), c.body));
routes.post("/batches/(\\d+)/close", (c) => closeBatch(c.con, c.now, c.arg(1), c.body));
routes.get("/produce", (c) => produceList(c.con, c.now));
routes.get("/produce/(\\d+)", (c) => produceDetail(c.con, c.now, c.arg(1)));
routes.post("/produce", (c) => saveProduce(c.con, c.now, null, c.body));
routes.post("/produce/(\\d+)", (c) => saveProduce(c.con, c.now, c.arg(1), c.body));
routes.post("/plots/(\\d+)/delete", (c) => removePlot(c.con, c.now, c.arg(1)));
routes.post("/batches/(\\d+)/delete", (c) => removeBatch(c.con, c.now, c.arg(1)));
routes.post("/produce/(\\d+)/delete", (c) => removeProduce(c.con, c.now, c.arg(1)));
routes.post("/produce/(\\d+)/adjust", (c) => adjustProduce(c.con, c.now, c.arg(1), c.body));

export const agro: Business = {
  key: "agro", ITEM, REQUIRES_ITEM: false, PLANS: false, LINK, TABLES: ["produce_moves", "produce", "batches", "plots"],
  lineFor, canSell, onSold, onVoid, onRelease, stockForForms, linkExists, linkOptions, counts, dashboard, routes,
};
