import { useState } from "react";
import { Chip, EmptyState } from "../../shared/components/ui.jsx";
import { naira, phone } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { ActionButton, Loaded, PageHeader, Segmented, TAB_STATUS } from "../components/common.jsx";
import { useStaff } from "../session.jsx";

const FILTERS = {
  today: (t) => t.today,
  open: (t) => t.status === "open",
  overdue: (t) => t.status === "overdue",
  week: () => true,
};

export default function CrewTab() {
  usePageTitle("Crew Tab ledger", "Ajo Charge Admin");
  const state = usePolling("/api/admin/tabs");
  const staff = useStaff();
  const [chosen, setFilter] = useState(null);
  const done = () => { state.reload(); staff.refresh(); };

  return (
    <>
      <PageHeader title="Crew Tab" />

      <Loaded state={state} blocks={[100, 400]}>
        {(data) => {
          const count = (f) => data.tabs.filter(FILTERS[f]).length;
          // Until staff pick a filter, open on the first one that has something in it.
          const filter = chosen ?? (count("today") ? "today" : count("overdue") ? "overdue" : "week");
          const rows = data.tabs.filter(FILTERS[filter]);
          return (
            <>
              <div className="tiles">
                <div className="tile"><span>Out today</span><b className="num">{naira(data.ledger.out)}</b></div>
                <div className="tile"><span>Repaid today</span><b className="num">{naira(data.ledger.back)}</b></div>
                <div className="tile"><span>Still open today</span><b className="num">{naira(data.ledger.open)}</b></div>
                <div className={`tile${data.ledger.overdue ? " warn" : ""}`}><span>Overdue</span><b className="num">{naira(data.ledger.overdue)}</b></div>
              </div>

              <section className="card flush" aria-label="Tabs">
                <div className="toolbar">
                  <Segmented label="Show" value={filter} onChange={setFilter} options={[
                    { value: "today", label: "Today", count: count("today") },
                    { value: "open", label: "Open", count: count("open") },
                    { value: "overdue", label: "Overdue", count: count("overdue") },
                    { value: "week", label: "Last 7 days", count: count("week") },
                  ]} />
                  <span className="muted small">Overdue tabs pause Crew Tab for {data.settings.suspension_days} days.</span>
                </div>
                {rows.length ? (
                  <div className="table-wrap">
                    <table className="table" style={{ minWidth: 820 }}>
                      <thead>
                        <tr><th>Driver</th><th>Crew</th><th>Taken</th><th className="right">Amount</th><th>Clean days</th><th>Status</th><th className="right">Actions</th></tr>
                      </thead>
                      <tbody>
                        {rows.map((t) => {
                          const [label, tone] = TAB_STATUS[t.status];
                          return (
                            <tr key={t.id}>
                              <td>
                                <div className="stack-sm">
                                  <span className="strong">{t.driver}</span>
                                  <span className="muted xsmall num">{phone(t.phone)}</span>
                                </div>
                              </td>
                              <td>{t.crew}</td>
                              <td className="nowrap">{t.day} · {t.time}</td>
                              <td className="right num strong">
                                {t.charging ? <span className="muted" title="The amount is set when the charge ends">Charging…</span> : naira(t.amount)}
                              </td>
                              <td className="num">{t.clean_days}</td>
                              <td>
                                <div className="stack-sm">
                                  <Chip tone={tone}>{label}</Chip>
                                  {t.settled ? <span className="muted xsmall">at {t.settled}</span> : null}
                                </div>
                              </td>
                              <td className="right">
                                {t.charging ? <span className="muted xsmall">End the charge first</span> : null}
                                {t.status === "open" && !t.charging ? (
                                  <ActionButton post={`/api/admin/tabs/${t.id}/repay`} onDone={done} success={`${t.driver}'s tab marked repaid.`}>
                                    Mark repaid
                                  </ActionButton>
                                ) : null}
                                {t.status === "overdue" ? (
                                  <div className="row" style={{ justifyContent: "flex-end" }}>
                                    <ActionButton post={`/api/admin/tabs/${t.id}/deduct`} onDone={done} className="btn btn-sm btn-dark"
                                      confirm="Take 1 from pot?" success="Taken from the crew pot.">
                                      Deduct from pot
                                    </ActionButton>
                                    <ActionButton post={`/api/admin/tabs/${t.id}/repay`} onDone={done} success="Marked as paid late.">
                                      Paid late
                                    </ActionButton>
                                  </div>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState icon="receipt" title="No tabs here">
                    {filter === "today" ? "No Crew Tabs taken today yet." : "Nothing matches this filter."}
                  </EmptyState>
                )}
              </section>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
