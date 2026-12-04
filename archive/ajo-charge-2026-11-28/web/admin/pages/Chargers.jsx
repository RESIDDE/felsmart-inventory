import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { BayGrid, baySummary } from "../components/Bays.jsx";
import { Loaded, PageHeader, Panel } from "../components/common.jsx";
import { StartChargeForm } from "../components/Forms.jsx";

export default function Chargers() {
  usePageTitle("Chargers", "Ajo Charge Admin");
  const state = usePolling("/api/admin/chargers", 15000);
  const d = state.data;
  const sum = d ? baySummary(d.bays) : null;

  return (
    <>
      <PageHeader title="Chargers" />

      <Loaded state={state} blocks={[420]}>
        {(data) => (
          <div className="split side-form">
            <Panel title="All bays" id="bays" aside={<span>{sum.charging} in use · {sum.idle} idle · {sum.offline} offline</span>}>
              <BayGrid bays={data.bays} onDone={state.reload} />
            </Panel>
            <Panel title="Start a charge" id="start" className="sticky-panel">
              <Link className="scan-shortcut" to="/scan">
                <span className="icon-tile orange sm"><Icon name="scan" size={20} /></span>
                <span className="stack-sm"><b>Faster: scan the driver's QR code</b><span className="muted xsmall">Free Days and Crew Tab are worked out for you</span></span>
                <Icon name="chevronRight" size={18} />
              </Link>
              <StartChargeForm bays={data.bays} roster={data.roster} price={data.price} onDone={state.reload} />
            </Panel>
          </div>
        )}
      </Loaded>
    </>
  );
}
