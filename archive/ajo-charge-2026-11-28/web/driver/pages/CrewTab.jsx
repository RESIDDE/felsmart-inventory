import { useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Chip, ProgressBar, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { naira, plural } from "../../shared/lib/format.js";
import { useCountdown, usePageTitle } from "../../shared/lib/hooks.js";
import { useDriver } from "../session.jsx";

const STATUS = {
  repaid: ["Paid on time", "good"],
  open: ["Open", "neutral"],
  overdue: ["Overdue", "bad"],
  deducted: ["Taken from pot", "warn"],
  paid_late: ["Paid late", "warn"],
};

export default function CrewTab() {
  usePageTitle("Crew Tab", "Ajo Charge Driver");
  const d = useDriver();
  const t = d.tab;
  const s = d.settings;
  const trusted = t.clean_days >= t.trusted_after_days;

  return (
    <>
      <h1 className="sr-only">Crew Tab</h1>
      <div className="d-grid">
        <div className="d-col">
          <TabStatus tab={t} settings={s} />
          <section className="card" aria-labelledby="limit-h">
            <div className="card-head">
              <h2 id="limit-h">Your daily limit</h2>
              <span className="strong">{plural(t.limit, "charge")} a day</span>
            </div>
            <ProgressBar value={t.clean_days} max={t.trusted_after_days} label="On-time repayments toward a higher limit" />
            <p className="small ink-2" style={{ marginTop: 10 }}>
              {trusted
                ? "You've earned the higher limit. Thank you for always paying on time."
                : `${t.clean_days} of ${t.trusted_after_days} on-time repayments. ${t.trusted_after_days - t.clean_days} more and your limit goes up to ${s.tab_trusted_limit} a day.`}
            </p>
          </section>
        </div>

        <div className="d-col">
          <section className="card flush" aria-labelledby="hist-h">
            <div className="card-head"><h2 id="hist-h">Recent tabs</h2></div>
            {t.history.length ? (
              <ul className="list">
                {t.history.map((h) => (
                  <li key={h.id} className="list-row">
                    <span className="list-icon"><Icon name="card" size={18} /></span>
                    <div className="grow stack-sm">
                      <span className="strong small">{h.day}</span>
                      <span className="muted xsmall">{h.charging ? "Charging now" : naira(h.amount)}{h.settled ? ` · settled ${h.settled}` : ""}</span>
                    </div>
                    <Chip tone={STATUS[h.status][1]}>{STATUS[h.status][0]}</Chip>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small" style={{ padding: "0 20px 20px" }}>No tabs yet.</p>
            )}
          </section>

          <section className="card" aria-labelledby="vouch-h">
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              <span className="how-icon"><Icon name="shield" size={18} /></span>
              <div className="stack" style={{ gap: 6 }}>
                <h2 id="vouch-h" className="title" style={{ fontSize: 16 }}>Your crew vouches for you</h2>
                <p className="small ink-2">
                  If a tab isn't paid by midnight, Felsmart can take it from your crew's pot and Crew Tab pauses for{" "}
                  {s.suspension_days} days. A second miss closes Crew Tab for good.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function TabStatus({ tab, settings }) {
  const d = useDriver();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const open = tab.open;
  const left = useCountdown(open && open.status === "open" ? open.seconds_left : null);

  async function repay() {
    setBusy(true);
    try {
      await api.post(`/api/driver/tabs/${open.id}/repay`);
      toast.success("Payment received. Thank you!");
      await d.reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (open?.charging) {
    return (
      <section className="tabcard stack" style={{ gap: 12 }} aria-label="Crew Tab charge in progress">
        <span className="eyebrow">On your Crew Tab</span>
        <span className="big" style={{ fontSize: 34 }}>Charging now</span>
        <p className="small" style={{ color: "var(--amber-ink)" }}>
          You pay {naira(open.rate)} for every 1% your battery goes up. The amount is set when the attendant ends the
          charge; repay it before 11:59 pm tonight.
        </p>
      </section>
    );
  }
  if (open && open.status === "open") {
    const h = Math.floor((left || 0) / 3600);
    const m = Math.floor(((left || 0) % 3600) / 60);
    return (
      <section className="tabcard stack" style={{ gap: 16 }} aria-label="Tab due tonight">
        <div className="between" style={{ alignItems: "flex-start" }}>
          <div className="stack" style={{ gap: 4 }}>
            <span className="eyebrow">Due tonight</span>
            <span className="big" style={{ fontSize: 36 }}>{naira(open.amount)}</span>
            <span className="small" style={{ color: "var(--amber-ink)" }}>Taken {open.taken}</span>
          </div>
          <div className="stack" style={{ gap: 2, alignItems: "flex-end" }}>
            <span className="countdown num" aria-live="off">{h}h {String(m).padStart(2, "0")}m</span>
            <span className="xsmall" style={{ color: "var(--amber-ink)" }}>left to 11:59 pm</span>
          </div>
        </div>
        <button className="btn btn-dark btn-lg btn-block" type="button" onClick={repay} disabled={busy}>
          {busy ? <Spinner /> : null}Repay {naira(open.amount)} now
        </button>
        <span className="xsmall" style={{ color: "var(--amber-ink)" }}>
          Demo: this marks the tab as paid. In the live app it opens a bank transfer or card payment.
        </span>
      </section>
    );
  }
  if (open && open.status === "overdue") {
    return (
      <section className="tabcard stack" style={{ gap: 14 }} aria-label="Overdue tab">
        <span className="eyebrow">Overdue</span>
        <span className="big" style={{ fontSize: 34 }}>{naira(open.amount)}</span>
        <p className="small" style={{ color: "var(--amber-ink)" }}>
          Not repaid by midnight. Crew Tab is paused for {settings.suspension_days} days and Felsmart may take it from
          your crew's pot.
        </p>
        <button className="btn btn-dark btn-lg btn-block" type="button" onClick={repay} disabled={busy}>
          {busy ? <Spinner /> : null}Pay {naira(open.amount)} now
        </button>
      </section>
    );
  }
  if (tab.allowed) {
    return (
      <section className="okcard stack" style={{ gap: 8 }} aria-label="Crew Tab available">
        <div className="row"><Icon name="checkCircle" size={20} /><h2 className="title">Crew Tab is available</h2></div>
        <p className="small" style={{ color: "var(--green-dark)" }}>
          Ask the attendant to put today's charge on your tab, then pay it back before midnight. You pay
          {d.price ? ` ${naira(d.price)} for every 1% your battery goes up` : " for the battery you add"}. No interest, no fees.
        </p>
      </section>
    );
  }
  return (
    <section className="card stack" style={{ gap: 8 }} aria-label="Crew Tab not available">
      <div className="row"><Icon name="lock" size={20} /><h2 className="title">Crew Tab isn't available</h2></div>
      <p className="ink-2 small">{tab.reason}</p>
    </section>
  );
}
