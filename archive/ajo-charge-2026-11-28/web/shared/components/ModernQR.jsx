// A modern-looking QR code: round dots, rounded corner "eyes", and the Felsmart mark in the middle.
// The logo covers the centre, so the code uses the highest error correction (H), which still scans.
import { useMemo } from "react";
import QRCode from "qrcode";

const INK = "#17120F";
const RED = "#FF3A20";
const MARK = [
  "40,0 62,0 21,176 0,176",
  "75,0 96,0 56,176 34,176",
  "110,0 158,0 118,176 70,176",
];

export default function ModernQR({ value, size = 240, label = "QR code", className = "" }) {
  const { n, dots, eyes, logo } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: "H" });
    const m = qr.modules;
    const n = m.size;
    const isEye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    const L = n <= 25 ? 7 : n <= 33 ? 9 : 11;           // size of the clear square for the logo
    const s0 = Math.floor((n - L) / 2);
    const inLogo = (r, c) => r >= s0 && r < s0 + L && c >= s0 && c < s0 + L;

    const dots = [];
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (m.get(r, c) && !isEye(r, c) && !inLogo(r, c)) dots.push([c + 0.5, r + 0.5]);
      }
    }
    const eyes = [[0, 0], [0, n - 7], [n - 7, 0]];
    return { n, dots, eyes, logo: { x: s0 + 0.9, y: s0 + 0.9, s: L - 1.8 } };
  }, [value]);

  return (
    <svg className={`modern-qr ${className}`} viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label}>
      <g className="qr-dots" fill={INK}>
        {dots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.43" />)}
      </g>
      {eyes.map(([r, c]) => (
        <g key={`${r}-${c}`} className="qr-eye">
          <rect x={c + 0.5} y={r + 0.5} width="6" height="6" rx="2.1" fill="none" stroke={INK} strokeWidth="1" />
          <rect x={c + 2} y={r + 2} width="3" height="3" rx="1.05" fill={INK} />
        </g>
      ))}
      <svg x={logo.x} y={logo.y} width={logo.s} height={logo.s} viewBox="-12 -8 184 192" className="qr-logo">
        {MARK.map((p) => <polygon key={p} points={p} fill={RED} />)}
      </svg>
    </svg>
  );
}
