const { esc, naira } = Ajo;
const view = document.getElementById("view");
const who = document.getElementById("who");
let data = null;
let tick = null;

function store(key, value) {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch (e) { return null; }
}

function currentView() {
  const v = location.hash.replace("#", "");
  return ["home", "crew", "tab"].includes(v) ? v : "home";
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning," : h < 17 ? "Good afternoon," : "Good evening,";
}

function header(subtitle) {
  const d = data.driver;
  return `
    <div class="between" style="align-items: center">
      <div class="stack" style="gap: 2px">
        <span class="muted" style="font-size: 13px">${esc(subtitle || greeting())}</span>
        <h1 style="font-size: 22px">${esc(d.first)}</h1>
      </div>
      <span class="avatar" style="width: 40px; height: 40px; background: var(--ink); color: #FFFFFF">${esc(d.initials)}</span>
    </div>`;
}

function seasonLine() {
  const s = data.season;
  const c = data.crew;
  const rate = s.launch ? `Launch Season, week ${s.week} of ${s.weeks}` : "Standard rate";
  return `<div class="row" style="font-size: 13px; color: var(--ink-2)">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0E7C66" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/></svg>
    <span><b>${esc(c.name)}</b> · ${c.members} of ${data.settings.crew_size} · ${esc(rate)}</span></div>`;
}

function waitingCard() {
  return `
    <div class="card stack">
      <span class="title">You're on the waiting list</span>
      <span style="color: var(--ink-2)">Felsmart will place you in a crew soon. Once you join, every paid charge you make fills your crew's pot, and you get your turn at a Free Charge Day.</span>
      <span class="muted small">Plate ${esc(data.driver.plate)} · ${esc(data.driver.phone)}</span>
    </div>`;
}

function renderHome() {
  if (!data.crew) { view.innerHTML = header() + waitingCard(); return; }
  const c = data.crew, s = data.settings, w = data.week, fd = data.free_day;
  const me = c.rotation.find((r) => r.me);
  const eligible = w.rolling >= w.target;

  let hero;
  if (fd) {
    hero = `
      <span class="eyebrow">Your Free Charge Day is ready</span>
      <span class="big" style="font-size: 32px">${fd.left} free ${fd.left === 1 ? "charge" : "charges"} left</span>
      <span class="sub">${fd.in_use_today ? "Use the rest today." : `Use it on any one day before ${esc(fd.expires)}.`} Tell the attendant it's your Free Day.</span>`;
  } else {
    hero = `
      <span class="eyebrow">Your place in line</span>
      <span class="big" style="font-size: 32px">#${me.position} of ${c.members}</span>
      <span class="sub">${eligible
        ? `You qualify. Each time the pot fills, the first qualifying driver in line gets the Free Day.`
        : `You need ${w.target - w.rolling} more paid ${w.target - w.rolling === 1 ? "charge" : "charges"} in 7 days to qualify. Until then the line skips you, but you keep your place.`}</span>`;
  }
  const dots = c.rotation.map((r) => {
    const cls = r.me ? "me" : r.has_free_day ? "ready" : r.rolling < w.target && r.status !== "New" ? "ineligible" : "";
    const label = r.has_free_day ? "Free Day" : r.me ? "You" : "#" + r.position;
    return `<div class="dot ${cls}"><span>${esc(r.initials)}</span><span>${esc(label)}</span></div>`;
  }).join("");

  const boxes = Math.max(s.free_day_charges, c.pot_free);
  let pot = "";
  for (let i = 0; i < boxes; i++) pot += `<i class="${i < c.pot_free ? "full" : ""}">${i < c.pot_free ? Ajo.bolt("#FFFFFF") : ""}</i>`;
  const potText = c.pot_free < 0
    ? `The pot owes ${-c.pot_free} free ${c.pot_free === -1 ? "charge" : "charges"} after a missed Crew Tab.`
    : c.pot_free >= s.free_day_charges
      ? `${c.pot_free} free charges saved. Waiting for a driver in line to reach ${w.target} paid charges.`
      : `<b>${c.pot_free} of ${s.free_day_charges}</b> free charges saved toward the next Free Day.`;

  let cells = "";
  for (let i = 0; i < w.target; i++) cells += `<span class="${i < w.rolling ? "on" : ""}"></span>`;

  view.innerHTML = `
    ${header()}
    ${seasonLine()}
    <section class="hero" aria-label="Free Charge Day">
      <div class="between" style="align-items: flex-start"><div class="stack" style="gap: 4px">${hero}</div>${Ajo.bolt("#9FE3D0", 40)}</div>
      <div class="stack" style="gap: 8px"><span class="sub" style="font-size: 12px">Line order</span><div class="dots">${dots}</div></div>
    </section>
    <section class="card stack" aria-label="Crew pot">
      <div class="between"><span class="title">Crew pot</span><span class="muted small">1 free per ${c.rate} paid</span></div>
      <div class="row" style="gap: 10px; align-items: center"><div class="pot">${pot}</div><span style="font-size: 14px">${potText}</span></div>
      <div class="stack" style="gap: 6px">
        <div class="bar"><span style="width: ${Math.round((100 * c.pot_progress) / c.rate)}%"></span></div>
        <span class="muted small">${c.pot_progress} of ${c.rate} crew charges toward the next free charge</span>
      </div>
    </section>
    <section class="card stack" aria-label="My week">
      <div class="between"><span class="title">Last 7 days</span><span style="font-weight: 600; color: var(--green)">${w.rolling} / ${w.target} paid charges</span></div>
      <div class="cells">${cells}</div>
      <span style="font-size: 13px; color: var(--ink-2)">${eligible ? "You're on target and keep your turn." : `${w.target - w.rolling} more to keep your turn.`}</span>
    </section>
    ${tabTeaser()}`;
}

function tabTeaser() {
  const t = data.tab;
  if (t.open) {
    const overdue = t.open.status === "overdue";
    return `<section class="tabcard between" style="align-items: center">
      <div class="stack" style="gap: 3px">
        <span class="eyebrow">${overdue ? "Crew Tab overdue" : "Crew Tab"}</span>
        <span class="big" style="font-size: 20px">${naira(t.open.amount)} ${overdue ? "overdue" : "due tonight"}</span>
        <span class="small" style="color: var(--amber-ink)">${overdue ? "Pay now to clear it" : "Repay before 11:59 pm"}</span>
      </div>
      <a class="btn btn-dark" href="#tab">Repay</a></section>`;
  }
  return `<section class="card between" style="align-items: center">
    <div class="stack" style="gap: 3px"><span class="title">Crew Tab</span>
    <span class="small" style="color: var(--ink-2)">${t.allowed ? "Available: take a charge now, pay by midnight." : esc(t.reason)}</span></div>
    <a class="btn" href="#tab">Open</a></section>`;
}

function renderCrew() {
  if (!data.crew) { view.innerHTML = header("My crew") + waitingCard(); return; }
  const c = data.crew, s = data.settings;
  const rows = c.rotation.map((m) => {
    const pct = Math.min(100, Math.round((100 * m.rolling) / s.weekly_target));
    const chip = m.has_free_day ? ["Free Day ready", "chip-strong"]
      : m.status === "On track" ? ["On track", "chip-good"]
      : m.status === "New" ? ["New", "chip-neutral"]
      : m.status === "Close" ? ["Close", "chip-warn"] : ["At risk", "chip-warn"];
    return `<div>
      <span class="muted" style="width: 22px; text-align: center; font-weight: 600; font-size: 13px">${m.position}</span>
      <span class="avatar">${esc(m.initials)}</span>
      <div style="flex: 1 1 auto; min-width: 0" class="stack">
        <div class="between" style="gap: 8px"><span style="font-weight: 600; font-size: 14px">${esc(m.short)}${m.me ? " (you)" : ""}</span><span class="small" style="color: var(--ink-2)">${m.rolling}/${s.weekly_target}</span></div>
        <div class="bar ${m.status === "At risk" ? "warn" : ""}" style="height: 6px"><span style="width: ${pct}%"></span></div>
      </div>
      <span class="chip ${chip[1]}">${chip[0]}</span></div>`;
  }).join("");
  view.innerHTML = `
    ${header("My crew").replace(esc(data.driver.first), esc(c.name))}
    <div class="stats3">
      <div class="card"><b>${c.charges_this_week}</b><span class="muted small">Crew charges this week</span></div>
      <div class="card"><b>${c.free_days_this_week}</b><span class="muted small">Free Days this week</span></div>
      <div class="card"><b>${c.members}/${s.crew_size}</b><span class="muted small">${c.full ? "Full crew bonus on" : "Members"}</span></div>
    </div>
    <section class="card list-card list" aria-label="Line order">
      <div class="between" style="border: 0"><span class="title">Line order and last 7 days</span><span class="muted small">Target ${s.weekly_target}</span></div>
      ${rows}
    </section>
    <section class="card stack" style="gap: 6px">
      <span class="title" style="font-size: 15px">How the pot works</span>
      <span style="font-size: 13px; color: var(--ink-2)">Every ${c.rate} paid charges by anyone in the crew adds 1 free charge. ${s.free_day_charges} free charges make a Free Day for the next person in line. You need ${s.weekly_target} paid charges in the last 7 days to qualify. ${c.full ? "" : `A full crew of ${s.crew_size} also earns a bonus Free Day in any week everyone hits the target.`}</span>
    </section>`;
}

function renderTab() {
  const t = data.tab, s = data.settings;
  let top;
  if (t.open && t.open.status === "open") {
    top = `<section class="tabcard stack">
      <div class="between" style="align-items: flex-start">
        <div class="stack" style="gap: 4px"><span class="eyebrow">Due tonight</span><span class="big" style="font-size: 34px">${naira(t.open.amount)}</span>
        <span class="small" style="color: var(--amber-ink)">Taken ${esc(t.open.taken)}</span></div>
        <div class="stack" style="gap: 2px; align-items: flex-end"><span class="big" id="countdown" style="font-size: 18px; color: var(--amber)"></span><span class="small" style="color: var(--amber-ink)">left to 11:59 pm</span></div>
      </div>
      <button class="btn btn-dark" id="repay" type="button">Repay ${naira(t.open.amount)} now</button>
      <span class="small" style="color: var(--amber-ink)">Demo: this marks the tab as paid. In the live app it opens a bank transfer or card payment.</span>
    </section>`;
  } else if (t.open && t.open.status === "overdue") {
    top = `<section class="tabcard stack">
      <span class="eyebrow">Overdue</span><span class="big" style="font-size: 30px">${naira(t.open.amount)}</span>
      <span class="small" style="color: var(--amber-ink)">Not repaid by midnight. Crew Tab is paused for ${s.suspension_days} days and Felsmart may take it from your crew's pot.</span>
      <button class="btn btn-dark" id="repay" type="button">Pay ${naira(t.open.amount)} now</button>
    </section>`;
  } else if (t.allowed) {
    top = `<section class="okcard stack" style="gap: 6px">
      <span class="title">Crew Tab is available</span>
      <span style="font-size: 14px; color: var(--green-dark)">Ask the attendant to put today's charge on your tab. Pay it back before midnight. No interest, no fees.</span>
    </section>`;
  } else {
    top = `<section class="card stack" style="gap: 6px"><span class="title">Crew Tab not available</span><span style="color: var(--ink-2)">${esc(t.reason)}</span></section>`;
  }
  const pct = Math.min(100, Math.round((100 * t.clean_days) / t.trusted_after_days));
  const limitText = t.clean_days >= t.trusted_after_days
    ? "You've earned the higher limit."
    : `${t.clean_days} of ${t.trusted_after_days} clean days. ${t.trusted_after_days - t.clean_days} more and your limit goes up.`;
  const chip = { repaid: ["Paid on time", "chip-good"], open: ["Open", "chip-neutral"], overdue: ["Overdue", "chip-bad"],
    deducted: ["Taken from pot", "chip-warn"], paid_late: ["Paid late", "chip-warn"] };
  const hist = t.history.length ? t.history.map((h) => `<div class="between" style="align-items: center">
      <div class="stack" style="gap: 2px"><span style="font-weight: 600; font-size: 14px">${esc(h.day)}</span>
      <span class="muted small">${naira(h.amount)}${h.settled ? " · settled " + esc(h.settled) : ""}</span></div>
      <span class="chip ${chip[h.status][1]}">${chip[h.status][0]}</span></div>`).join("")
    : `<div class="muted">No tabs yet.</div>`;
  view.innerHTML = `
    ${header("Charge now, pay tonight").replace(esc(data.driver.first), "Crew Tab")}
    ${top}
    <section class="card stack" style="gap: 10px">
      <div class="between"><span class="title">Your limit</span><span style="font-weight: 600">${t.limit} ${t.limit === 1 ? "charge" : "charges"} a day</span></div>
      <div class="bar"><span style="width: ${pct}%"></span></div>
      <span style="font-size: 13px; color: var(--ink-2)">${limitText}</span>
    </section>
    <section class="card list-card list" aria-label="Tab history"><div class="between" style="border: 0"><span class="title">Recent tabs</span></div>${hist}</section>
    <section class="card stack" style="gap: 6px">
      <span class="title" style="font-size: 15px">Your crew vouches for you</span>
      <span style="font-size: 13px; color: var(--ink-2)">If a tab isn't paid by midnight, Felsmart can take it from the crew pot and your tab pauses for ${s.suspension_days} days. A second miss closes Crew Tab for good.</span>
    </section>`;
  const btn = document.getElementById("repay");
  if (btn) btn.onclick = async () => {
    btn.disabled = true;
    try {
      await Ajo.post(`/api/driver/${data.driver.id}/tabs/${t.open.id}/repay`);
      Ajo.toast("Payment received. Thank you!");
      await load();
    } catch (e) { Ajo.toast(e.message, true); btn.disabled = false; }
  };
  const cd = document.getElementById("countdown");
  if (cd && t.open) {
    let left = t.open.seconds_left;
    const paint = () => {
      const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60);
      cd.textContent = `${h}h ${String(m).padStart(2, "0")}m`;
      left = Math.max(0, left - 1);
    };
    paint();
    tick = setInterval(paint, 1000);
  }
}

function render() {
  clearInterval(tick);
  const v = currentView();
  document.querySelectorAll(".bottom-nav a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.view === v));
  document.querySelectorAll('.bottom-nav a[aria-current]').forEach((a) => a.setAttribute("aria-current", "page"));
  if (!data) return;
  if (v === "crew") renderCrew();
  else if (v === "tab") renderTab();
  else renderHome();
}

async function load() {
  try {
    data = await Ajo.get(`/api/driver/${who.value}`);
    render();
  } catch (e) {
    view.innerHTML = `<div class="card">${esc(e.message)}</div>`;
  }
}

async function init() {
  const drivers = await Ajo.get("/api/drivers");
  let group = "";
  who.innerHTML = drivers.map((d) => {
    let out = "";
    if (d.crew !== group) { out += (group ? "</optgroup>" : "") + `<optgroup label="${esc(d.crew)}">`; group = d.crew; }
    return out + `<option value="${d.id}">${esc(d.name)}</option>`;
  }).join("") + "</optgroup>";
  const saved = store("ajo-driver");
  const preferred = drivers.find((d) => String(d.id) === saved) || drivers.find((d) => d.name === "Chinedu Okafor") || drivers[0];
  who.value = preferred.id;
  who.onchange = () => { store("ajo-driver", who.value); load(); };
  window.addEventListener("hashchange", render);
  await load();
  setInterval(() => { if (currentView() !== "tab") load(); }, 30000);
}

init();
