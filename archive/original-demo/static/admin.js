const { esc, naira } = Ajo;
const $ = (id) => document.getElementById(id);
let data = null;

const TAB_CHIP = {
  open: ["Open", "chip-neutral"], repaid: ["Repaid", "chip-good"], overdue: ["Overdue", "chip-bad"],
  deducted: ["Taken from pot", "chip-warn"], paid_late: ["Paid late", "chip-warn"],
};
const LEVEL = { good: "chip-good", warn: "chip-warn", neutral: "chip-neutral" };

function potMini(c) {
  const n = Math.max(3, c.pot_free);
  let boxes = "";
  for (let i = 0; i < n; i++) boxes += `<i class="${i < c.pot_free ? "full" : ""}"></i>`;
  const saved = c.pot_free < 0 ? `owes ${-c.pot_free}` : `${c.pot_free} saved`;
  return `<div class="potmini">${boxes}<span class="muted small" style="margin-left: 4px">${saved} · ${c.pot_progress}/${c.rate}</span></div>`;
}

function render() {
  const d = data;
  $("when").textContent = `${d.now} · ${d.season.launch ? `Launch Season, week ${d.season.week} of ${d.season.weeks}` : "Standard rate"}`;
  $("rate").textContent = `1 free per ${d.season.rate} paid`;
  $("crewrule").textContent = `1 free per ${d.season.rate} paid · ${d.settings.free_day_charges} free = 1 Free Day · target ${d.settings.weekly_target} paid in 7 days`;

  $("kpis").innerHTML = d.kpis.map((k) => `<div class="card">
    <span class="muted small">${esc(k.label)}</span><span class="big">${esc(k.value)}</span><span class="small" style="color: var(--ink-2)">${esc(k.sub)}</span></div>`).join("");

  const counts = { charging: 0, idle: 0, offline: 0 };
  $("bays").innerHTML = d.bays.map((b) => {
    counts[b.status]++;
    let cls = b.status, chip = "", big = "", who = "", action = "";
    if (b.status === "charging") {
      const free = b.mode === "free";
      cls = free ? "free" : "charging";
      chip = free ? "Free Day" : b.mode === "tab" ? "On tab" : b.mode === "walkin" ? "Walk-in" : "Paid";
      big = `${b.minutes} min`;
      who = b.driver;
      action = `<button class="btn btn-sm" data-post="/api/admin/chargers/${b.id}/end">End charge</button>`;
    } else if (b.status === "idle") {
      chip = "Idle"; big = b.minutes != null ? `${b.minutes} min` : "Ready"; who = "Since last car";
      action = `<button class="btn btn-sm" data-post="/api/admin/chargers/${b.id}/status" data-body='{"status":"offline","note":"Taken offline by admin"}'>Set offline</button>`;
    } else {
      chip = "Offline"; big = "Out"; who = b.note || "";
      action = `<button class="btn btn-sm" data-post="/api/admin/chargers/${b.id}/status" data-body='{"status":"idle"}'>Bring online</button>`;
    }
    return `<div class="bay ${cls}"><div class="between" style="align-items: center"><span class="small" style="font-weight: 600">Bay ${b.id}</span>
      <span class="chip ${cls === "idle" ? "chip-neutral" : cls === "offline" ? "chip-bad" : "chip-good"}">${chip}</span></div>
      <span class="big">${esc(big)}</span><span class="small">${esc(who)}</span>${action}</div>`;
  }).join("");
  $("baysum").textContent = `${counts.charging} in use · ${counts.idle} idle · ${counts.offline} offline`;

  $("alerts").innerHTML = d.alerts.length ? d.alerts.map((a) => `<div class="alert">
      <div class="row" style="align-items: baseline"><span class="tag tag-${a.level}">${esc(a.kind)}</span><span style="font-weight: 600; font-size: 14px">${esc(a.title)}</span></div>
      <span style="font-size: 13px; color: var(--ink-2)">${esc(a.detail)}</span>
      ${a.actions.length ? `<div class="row" style="flex-wrap: wrap">${a.actions.map((x) =>
        `<button class="btn btn-sm ${x.primary ? "btn-dark" : ""}" data-post="${esc(x.post)}" data-body='${esc(JSON.stringify(x.body || {}))}'>${esc(x.label)}</button>`).join("")}</div>` : ""}
    </div>`).join("") : `<span class="muted">All clear.</span>`;

  $("crewrows").innerHTML = d.crews.map((c) => `<tr>
    <td style="font-weight: 600">${esc(c.name)}</td>
    <td>${c.members} / ${c.size}</td>
    <td>${c.paid_week}</td>
    <td>${potMini(c)}</td>
    <td>${c.free_days_total}</td>
    <td>${c.ready.length ? esc(c.ready.join(", ")) : '<span class="muted">None</span>'}</td>
    <td>${c.next_up ? esc(c.next_up) : '<span class="muted">Nobody at target yet</span>'}</td>
    <td>${esc(c.tab)}</td>
    <td><span class="chip ${LEVEL[c.level]}">${esc(c.status)}</span></td></tr>`).join("");

  $("ledgersum").innerHTML = `
    <div><span class="muted small">Out today</span><b>${naira(d.ledger.out)}</b></div>
    <div><span class="muted small">Repaid today</span><b>${naira(d.ledger.back)}</b></div>
    <div class="warn"><span class="small">Overdue</span><b>${naira(d.ledger.overdue)}</b></div>`;
  $("tabrows").innerHTML = d.tabs.length ? d.tabs.map((t) => {
    const chip = TAB_CHIP[t.status];
    let act = "";
    if (t.status === "open") act = `<button class="btn btn-sm" data-post="/api/admin/tabs/${t.id}/repay">Mark repaid</button>`;
    if (t.status === "overdue") act = `<div class="row"><button class="btn btn-sm btn-dark" data-post="/api/admin/tabs/${t.id}/deduct">Deduct from pot</button><button class="btn btn-sm" data-post="/api/admin/tabs/${t.id}/repay">Paid late</button></div>`;
    return `<tr><td style="font-weight: 600">${esc(t.driver)}</td><td>${esc(t.crew)}</td><td>${esc(t.taken)}</td><td>${naira(t.amount)}</td>
      <td>${t.clean_days}</td><td><span class="chip ${chip[1]}">${chip[0]}</span></td><td>${act}</td></tr>`;
  }).join("") : `<tr><td colspan="7" class="muted">No tabs today yet.</td></tr>`;

  const opts = d.open_crews.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  $("waitsum").textContent = `${d.waiting.length} waiting`;
  $("waitrows").innerHTML = d.waiting.length ? d.waiting.map((w) => `<div class="wait-row">
      <span class="avatar">${esc(w.initials)}</span>
      <div class="stack" style="gap: 2px; flex: 1 1 140px; min-width: 0"><span style="font-weight: 600; font-size: 14px">${esc(w.name)}</span>
      <span class="muted small">${esc(w.area || "No area")} · waiting ${w.days} ${w.days === 1 ? "day" : "days"}</span></div>
      ${opts ? `<div class="place"><select aria-label="Crew for ${esc(w.name)}" id="place-${w.id}">${opts}</select>
      <button class="btn btn-sm" data-place="${w.id}">Place</button></div>` : `<span class="muted small">Create a crew first</span>`}
    </div>`).join("") : `<span class="muted">Nobody is waiting.</span>`;

  fillSelect($("f-bay"), d.bays.filter((b) => b.status === "idle").map((b) => [b.id, `Bay ${b.id}`]), "No free bay");
  fillSelect($("f-driver"), [["", "Walk-in customer"]].concat(d.roster.map((r) => [r.id, `${r.name} · ${r.crew}`])));
}

function fillSelect(sel, items, empty) {
  const keep = sel.value;
  sel.innerHTML = items.length ? items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")
    : `<option value="">${esc(empty || "None")}</option>`;
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
}

async function load() {
  try {
    data = await Ajo.get("/api/admin/overview");
    render();
  } catch (e) { Ajo.toast(e.message, true); }
}

async function act(url, body, okMsg) {
  try {
    await Ajo.post(url, body);
    if (okMsg) Ajo.toast(okMsg);
    await load();
    return true;
  } catch (e) { Ajo.toast(e.message, true); return false; }
}

document.addEventListener("click", async (ev) => {
  const post = ev.target.closest("[data-post]");
  if (post) {
    post.disabled = true;
    let body = {};
    try { body = JSON.parse(post.dataset.body || "{}"); } catch (e) { body = {}; }
    await act(post.dataset.post, body, "Done.");
    post.disabled = false;
    return;
  }
  const place = ev.target.closest("[data-place]");
  if (place) {
    const crewId = $(`place-${place.dataset.place}`).value;
    await act(`/api/admin/drivers/${place.dataset.place}/place`, { crew_id: crewId }, "Driver placed in crew.");
  }
});

function formBody(form) {
  return Object.fromEntries(new FormData(form).entries());
}

$("f-charge").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = formBody(e.target);
  if (!body.driver_id) body.mode = "walkin";
  if (await act("/api/admin/charges", body, "Charge started.")) $("f-mode").value = "paid";
});
$("f-driver-new").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (await act("/api/admin/drivers", formBody(e.target), "Driver added to the waiting list.")) e.target.reset();
});
$("f-crew").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (await act("/api/admin/crews", formBody(e.target), "Crew created.")) e.target.reset();
});
$("reset").addEventListener("click", async () => {
  if (await act("/api/admin/reset-demo", {}, "Demo data reloaded.")) location.reload();
});

load();
setInterval(() => {
  if (!document.querySelector("form :focus")) load();
}, 20000);
