import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, Chip, EmptyState } from "../../shared/components/ui.jsx";
import { phone, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { ActionButton, Loaded, MEMBER_TONE, PageHeader, Panel, PinNotice, SearchInput, Segmented } from "../components/common.jsx";
import { RegisterDriverForm } from "../components/Forms.jsx";
import { ManageDriverDialog } from "../components/ManageDriver.jsx";
import { useStaff } from "../session.jsx";

export default function Drivers() {
  usePageTitle("Drivers", "Ajo Charge Admin");
  const state = usePolling("/api/admin/drivers");
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const view = ["all", "crews", "waiting"].includes(params.get("view")) ? params.get("view") : "all";
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [pin, setPin] = useState(null);

  const setView = (v) => setParams(v === "all" ? {} : { view: v }, { replace: true });
  const done = () => { state.reload(); staff.refresh(); };

  return (
    <>
      <PageHeader title="Drivers">
        <button className="btn btn-dark" type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          <Icon name={adding ? "x" : "plus"} size={18} />{adding ? "Close" : "Register driver"}
        </button>
      </PageHeader>

      <PinNotice notice={pin} onClose={() => setPin(null)} />

      {adding ? (
        <Panel title="Register a driver" id="register" aside={<span>New drivers join the waiting list until you place them in a crew.</span>}>
          <RegisterDriverForm
            onCancel={() => setAdding(false)}
            onRegistered={(r) => {
              setAdding(false);
              setPin({ title: `${r.name} is on the waiting list`, name: r.name, phone: phone(r.phone), pin: r.pin });
              setView("waiting");
              done();
            }}
          />
        </Panel>
      ) : null}

      <Loaded state={state} blocks={[60, 420]}>
        {(data) => (
          <DriverTable data={data} view={view} setView={setView} query={query} setQuery={setQuery}
            onDone={done} onPin={setPin} />
        )}
      </Loaded>
    </>
  );
}

function DriverTable({ data, view, setView, query, setQuery, onDone, onPin }) {
  const s = data.settings;
  const [managing, setManaging] = useState(null);
  // keep the open dialog showing fresh data after a reload
  const current = managing ? data.drivers.find((x) => x.id === managing.id) || managing : null;
  const counts = {
    all: data.drivers.length,
    crews: data.drivers.filter((d) => d.crew_id).length,
    waiting: data.drivers.filter((d) => !d.crew_id).length,
  };
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.drivers.filter((d) => {
      if (view === "crews" && !d.crew_id) return false;
      if (view === "waiting" && d.crew_id) return false;
      if (!q) return true;
      return [d.name, d.phone, d.plate, d.crew || "", d.area].some((v) => v.toLowerCase().includes(q));
    });
  }, [data.drivers, view, query]);

  return (
    <section className="card flush" aria-label="Drivers">
      {current ? (
        <ManageDriverDialog driver={current} openCrews={data.open_crews} settings={s} onDone={onDone}
          onClose={() => setManaging(null)}
          onPin={(r) => onPin({ title: `New PIN for ${r.name}`, name: r.name, phone: phone(r.phone), pin: r.pin })} />
      ) : null}
      <div className="toolbar">
        <Segmented label="Show" value={view} onChange={setView} options={[
          { value: "all", label: "All", count: counts.all },
          { value: "crews", label: "In crews", count: counts.crews },
          { value: "waiting", label: "Waiting list", count: counts.waiting },
        ]} />
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, phone, plate" />
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 860 }}>
            <thead>
              <tr><th>Driver</th><th>Phone</th><th>Crew</th><th>Last 7 days</th><th>Crew Tab</th><th className="right">Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <Avatar initials={d.initials} size={34} tone={d.has_free_day ? "mint" : ""} />
                      <div className="stack-sm nowrap">
                        <span className="strong">{d.name}</span>
                        <span className="muted xsmall">{d.plate}{d.area ? ` · ${d.area}` : ""}</span>
                      </div>
                    </div>
                  </td>
                  <td className="nowrap num">{phone(d.phone)}</td>
                  <td>
                    {d.crew ? d.crew : (
                      <span className="stack-sm">
                        <Chip tone="warn">Waiting</Chip>
                        <span className="muted xsmall">{d.waiting_days ? plural(d.waiting_days, "day") : "Today"}</span>
                      </span>
                    )}
                  </td>
                  {d.crew_id ? (
                    <>
                      <td>
                        <div className="row" style={{ gap: 8 }}>
                          <span className="num small strong">{d.rolling}/{s.weekly_target}</span>
                          <Chip tone={d.has_free_day ? "strong" : MEMBER_TONE[d.status]}>{d.has_free_day ? "Free Day" : d.status}</Chip>
                        </div>
                      </td>
                      <td className="small">
                        {d.tab.closed ? <Chip tone="bad">Closed</Chip>
                          : d.tab.paused_until ? <Chip tone="warn">Paused to {d.tab.paused_until}</Chip>
                            : <span className="ink-2">{plural(d.tab.clean_days, "clean day")}</span>}
                      </td>
                    </>
                  ) : (
                    // Waiting-list drivers have no week or tab yet, so this space is for placing them.
                    <td colSpan={2}><PlaceInCrew driver={d} crews={data.open_crews} onDone={onDone} /></td>
                  )}
                  <td className="right">
                    <button type="button" className="btn btn-sm nowrap" onClick={() => setManaging(d)}
                      aria-label={`Manage ${d.name}`}>
                      <Icon name="sliders" size={16} />Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon="search" title={query ? "No drivers match" : "Nobody here"}>
          {query ? "Try a different name, phone number or plate." : view === "waiting" ? "Nobody is on the waiting list." : ""}
        </EmptyState>
      )}
    </section>
  );
}

function PlaceInCrew({ driver, crews, onDone }) {
  const [crewId, setCrewId] = useState(crews[0] ? String(crews[0].id) : "");
  if (!crews.length) return <span className="muted xsmall">Create a crew first</span>;
  const value = crews.some((c) => String(c.id) === crewId) ? crewId : String(crews[0].id);
  return (
    <div className="place">
      <select className="select sm" value={value} onChange={(e) => setCrewId(e.target.value)} aria-label={`Crew for ${driver.name}`}>
        {crews.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.members})</option>)}
      </select>
      <ActionButton post={`/api/admin/drivers/${driver.id}/place`} body={{ crew_id: value }} onDone={onDone}
        className="btn btn-sm btn-primary" success={(r) => `${r.driver} joined ${r.crew}.`}>
        Place
      </ActionButton>
    </div>
  );
}
