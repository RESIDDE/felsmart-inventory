// "Switch business": every business in the group, one tap away. Lands on the same page in the other business when
// it has one (Sales → Sales), otherwise on that business's first page.
import { useLocation, useNavigate } from "react-router-dom";
import { BUSINESS_LIST } from "../../businesses/index.js";
import Icon from "../../shared/components/Icon.jsx";
import BizMark from "./BizMark.jsx";
import { rememberBusiness, useBiz } from "../business.jsx";
import Dialog from "./Dialog.jsx";
import { canDo, useStaff } from "../session.jsx";

export default function Switcher({ onClose }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const page = pathname.split("/")[2] || "";
  const staff = useStaff();
  // only the businesses this person was given
  const list = BUSINESS_LIST.filter((b) => staff.businesses.some((x) => x.key === b.key));

  function go(target) {
    const same = target.nav.some((n) => n.to === page) && canDo(staff, target.key, page) ? page : "";
    rememberBusiness(target.key);
    onClose();
    navigate(`/${target.key}/${same}`);
  }

  return (
    <Dialog title="Switch business" onClose={onClose} width={560}>
      <p className="muted small" style={{ marginTop: -8 }}>The Felsmart group. Each business keeps its own stock, sales, documents and settings.</p>
      <ul className="switch-list">
        {list.map((b) => {
          const here = b.key === biz.key;
          return (
            <li key={b.key}>
              <button type="button" className={`switch-item${here ? " here" : ""}`} onClick={() => (here ? onClose() : go(b))}
                style={{ "--biz": b.color }} aria-current={here ? "true" : undefined}>
                <span className={`switch-mark${b.mark ? " has-logo" : ""}`}><BizMark biz={b} size={b.mark ? 40 : 32} /></span>
                <span className="stack-sm grow">
                  <b>{b.name}</b>
                  <span className="muted small">{b.tagline}</span>
                </span>
                {here ? <span className="chip chip-outline">You're here</span> : <Icon name="arrowRight" size={18} />}
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
