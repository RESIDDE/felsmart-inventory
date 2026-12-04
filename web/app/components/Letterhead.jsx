// The top and bottom of every document's paper, in each business's own letterhead:
//   felsmart  the Felsmart logo and tagline, website and city; footer with company, address and contacts, and ///
//   sunny     the FELSUNNY name block with RC; contacts on the right; footer with its UK and Nigeria offices
//   default   (FEL Agro, FEL Properties) logo and company details beside the document title
// Contact details come from the company details frozen on the document (Settings → Company details), so a
// document always shows what was true when it was issued. The fixed parts of a design (tagline, second office)
// are in the business's `letterhead` (businesses/<key>/index.js).
import { useCallback, useLayoutEffect } from "react";
import { useBiz } from "../business.jsx";
import Wordmark from "./Wordmark.jsx";

/** The document's company details, with the letterhead's own details filling any that were blank when it was issued. */
function details(c, lh) {
  const out = { ...(lh?.defaults || {}) };
  for (const [k, v] of Object.entries(c || {})) if (v) out[k] = v;
  return out;
}

const site = (w) => (w || "").replace(/^https?:\/\//, "").replace(/\/$/, "");

/** The document's heading block: its letterhead, then its title and number. `rows`: [[label, value], ...] */
export function LetterHead({ c: issued, logo, title, rows }) {
  const biz = useBiz();
  const lh = biz.letterhead;
  const c = details(issued, lh);
  const meta = (
    <dl className="doc-meta">
      {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
  if (lh?.style === "felsmart") {
    const image = logo || biz.logo;
    return (
      <>
        <header className="lh lh-felsmart">
          <div className="lh-top">
            <div className="lh-brand">
              {image ? <img src={image} alt={c.name} className="lh-logo" /> : <Wordmark name={c.name || biz.name} color={biz.color} size={30} />}
              {lh.tagline ? <p className="lh-tagline">{lh.tagline}</p> : null}
            </div>
            <div className="lh-contact">
              {c.website ? <b>{site(c.website).replace(/^www\./, "")}</b> : null}
              {lh.city ? <span className="lh-caps">{lh.city}</span> : null}
            </div>
          </div>
          <div className="lh-rule"><i /></div>
        </header>
        <div className="doc-title"><h2>{title}</h2>{meta}</div>
      </>
    );
  }
  if (lh?.style === "sunny") {
    const phones = [c.phone, ...(lh.phones || [])].filter(Boolean);
    return (
      <>
        <header className="lh lh-sunny">
          <div className="lh-top">
            {logo ? <img src={logo} alt={c.name} className="lh-logo" /> : (
              <div className="lh-sunny-brand">
                <b>{lh.brand}</b>
                <span>{lh.sub}</span>
                {c.rc_number ? <small>RC: {c.rc_number}</small> : null}
              </div>
            )}
            <div className="lh-sunny-contact">
              {c.website ? <b>{site(c.website)}</b> : null}
              {c.email ? <span>{c.email}</span> : null}
              {phones.map((p) => <span key={p}>{p}</span>)}
            </div>
          </div>
          <div className="lh-rule"><i /></div>
        </header>
        <div className="doc-title"><h2>{title}</h2>{meta}</div>
      </>
    );
  }
  // the original letterhead
  const image = logo || biz.logo;
  const contact = [c.phone, c.email, c.website].filter(Boolean).join("  ·  ");
  return (
    <>
      <header className="paper-head">
        <div className="paper-brand">
          {image ? <img src={image} alt={c.name} className="paper-logo" style={!logo && biz.logoHeight ? { height: biz.logoHeight } : undefined} />
            : <Wordmark name={c.name || biz.name} color={biz.color} size={30} />}
          <div className="paper-company">
            {image ? <b>{c.name}</b> : null}
            {c.address ? <span>{c.address}</span> : null}
            {contact ? <span>{contact}</span> : null}
            {c.rc_number ? <span>RC {c.rc_number}</span> : null}
          </div>
        </div>
        <div className="paper-title">
          <h2>{title}</h2>
          <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </header>
      <div className="paper-rule" />
    </>
  );
}

/** The bottom of the paper. `meta`: the small "issued by" line. */
export function LetterFoot({ c: issued, meta }) {
  const biz = useBiz();
  const lh = biz.letterhead;
  const c = details(issued, lh);
  if (lh?.style === "felsmart") {
    return (
      <footer className="lf lf-felsmart">
        <p className="lf-meta">{meta}</p>
        <div className="lf-cols">
          <div><b>{c.name}</b>{c.address ? <span className="lf-address">{c.address}</span> : null}</div>
          <div className="lf-right">
            {c.phone ? <span>{c.phone}</span> : null}
            {c.email ? <span>{c.email}</span> : null}
            {c.website ? <b>{site(c.website)}</b> : null}
          </div>
        </div>
        <div className="lf-bar"><span>///</span><i /></div>
      </footer>
    );
  }
  if (lh?.style === "sunny") {
    const offices = [...(lh.offices || []), ...(c.address ? [{ label: lh.homeLabel || "Address", lines: [c.address] }] : [])];
    return (
      <footer className="lf lf-sunny">
        <p className="lf-meta">{meta}</p>
        <div className="lf-cols">
          {offices.map((o) => (
            <div key={o.label}><span className="lf-caps">{o.label}</span>{o.lines.map((l) => <span key={l}>{l}</span>)}</div>
          ))}
        </div>
        <div className="lf-bar"><i /><i /></div>
      </footer>
    );
  }
  return (
    <footer className="paper-foot">
      <span>{meta}</span>
      <span>{c.name}</span>
    </footer>
  );
}

/**
 * Keeps a one-page document (a receipt, a sale agreement) on one A4 sheet: when its content is taller than the
 * sheet, the content is scaled down to fit, on screen, in print and in downloads alike. Phones show the paper
 * reflowed to their width instead, so there's nothing to fit. `ref` is the .paper element; `deps` re-fit it.
 */
export function useOnePage(ref, enabled, deps) {
  const fit = useCallback(() => {
    const paper = ref.current;
    const body = paper?.querySelector(":scope > .paper-fit");
    if (!body) return;
    Object.assign(body.style, { zoom: "", flex: "" });
    if (!enabled || paper.offsetWidth < 700) return;          // reflowed for a narrow screen
    const cs = getComputedStyle(paper);
    // a little to spare, so print's slightly different text measurements still fit
    const room = (paper.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) * 0.985;
    body.style.flex = "none";
    const height = () => body.getBoundingClientRect().height;
    let h = height();
    if (h <= room) { body.style.flex = ""; return; }
    // scaled text also gets wider lines (and so fewer of them): measure again until it fits
    let f = 1;
    for (let i = 0; i < 8 && h > room; i++) {
      f = Math.floor(f * (room / h) * 1000) / 1000;
      body.style.zoom = String(f);
      h = height();
    }
    body.style.flex = "";                                      // footer back to the bottom of the sheet
    if (height() > room / 0.985) body.style.flex = "none";
  }, [ref, enabled]);

  useLayoutEffect(() => {
    fit();
    const paper = ref.current;
    const again = () => requestAnimationFrame(fit);
    document.fonts?.ready.then(again);
    paper?.addEventListener("load", again, true);          // a logo or signature image arriving
    window.addEventListener("resize", again);
    // printing lays the paper out as a full A4 sheet (even from a phone): fit it again in that layout, and once more after
    const print = window.matchMedia("print");
    const onPrint = () => fit();
    print.addEventListener("change", onPrint);
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", fit);
    return () => {
      paper?.removeEventListener("load", again, true);
      window.removeEventListener("resize", again);
      print.removeEventListener("change", onPrint);
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", fit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, ...deps]);
}
