// The company's official stamp, pressed over its signature on a document.
//   Felsmart and FEL Sunny use their real stamps, cut out of a photo of each (businesses/<key>/index.js `stamp`).
//   The others get one drawn in the same style: the company name and what it does around a double ring, and its
//   RC number in the middle once it is in Settings → Company details.
import { useId } from "react";
import { useBiz } from "../business.jsx";

const INK = "#1881D6";

/** The company's mark on the signature line: its signature (`src`, from Settings, sent with the document) with the
 *  stamp pressed over it. Each can be switched off; neither shows on a voided document. */
export function CompanySign({ c, stamp = true, signature = true, src = null, className = "stamp-sign" }) {
  const biz = useBiz();
  return (
    <>
      {signature && src ? (
        <img src={src} alt={`Signature for ${c?.name || biz.name}`} className="company-sig" draggable="false" />
      ) : null}
      {stamp ? <Stamp c={c} className={className} /> : null}
    </>
  );
}

/** `c`: the document's company details. Not shown on a voided document. */
export default function Stamp({ c, className = "" }) {
  const biz = useBiz();
  const name = c?.name || biz.name;
  if (biz.stamp) return <img src={biz.stamp} alt={`Stamp of ${name}`} className={`stamp ${className}`} draggable="false" />;
  return <DrawnStamp name={name} words={biz.tagline} rc={c?.rc_number} className={className} />;
}

function DrawnStamp({ name, words, rc, className }) {
  const id = useId().replace(/:/g, "");
  const ring = `${name} ★ ${words || "Official stamp"} ★`.toUpperCase();
  // the ring's text runs on a circle of radius 69, starting at its left and going over the top
  const R = 69;
  const len = 2 * Math.PI * R;
  return (
    <svg viewBox="0 0 200 200" className={`stamp ${className}`} role="img" aria-label={`Stamp of ${name}`}>
      <defs>
        <path id={`ring${id}`} d={`M ${100 - R},100 A ${R},${R} 0 1,1 ${100 + R},100 A ${R},${R} 0 1,1 ${100 - R},100`} />
        {/* rubber on paper: the ink takes unevenly */}
        <filter id={`ink${id}`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.4 0 0 0 2.5" result="holes" />
          <feComposite in="SourceGraphic" in2="holes" operator="in" />
        </filter>
      </defs>
      <g fill="none" stroke={INK} filter={`url(#ink${id})`}>
        <circle cx="100" cy="100" r="95" strokeWidth="4.5" />
        <circle cx="100" cy="100" r="89" strokeWidth="1.6" />
        <circle cx="100" cy="100" r="56" strokeWidth="2.4" />
        <text fill={INK} stroke="none" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="17">
          <textPath href={`#ring${id}`} textLength={len * 0.985} lengthAdjust="spacing">{ring}</textPath>
        </text>
        <g fill={INK} stroke="none" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" textAnchor="middle">
          {rc ? (
            <>
              <text x="100" y="98" fontSize="13">RC:</text>
              <text x="100" y="117" fontSize={String(rc).length > 8 ? 13 : 16}>{rc}</text>
            </>
          ) : (
            <>
              <text x="100" y="97" fontSize="15">OFFICIAL</text>
              <text x="100" y="115" fontSize="15">STAMP</text>
            </>
          )}
          <text x="100" y="138" fontSize="12">★</text>
        </g>
      </g>
    </svg>
  );
}
