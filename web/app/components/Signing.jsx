// Signing and downloading a document from a link: the signature box, and PDF / PNG / JPG downloads of the paper.
// Used by the receipt link (app/pages/ReceiptSign.jsx) and Felsmart's sale agreements.
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Spinner } from "../../shared/components/ui.jsx";

/** A box to draw in. ref.current: { toPng(), clear() }. */
export function SignaturePad({ ref, onChange, labelledBy }) {
  const canvas = useRef(null);
  const drawing = useRef(null);
  const strokes = useRef(0);

  const setup = useCallback(() => {
    const c = canvas.current;
    const r = c.getBoundingClientRect();
    const ratio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    c.width = Math.round(r.width * ratio);
    c.height = Math.round(r.height * ratio);
    const g = c.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = "#1A1614";
    g.lineWidth = 2.4;
    strokes.current = 0;
    onChange(false);
  }, [onChange]);

  useEffect(() => {
    setup();
    // resizing the canvas wipes it: start again rather than show a stretched signature
    let w = window.innerWidth;
    const onResize = () => { if (window.innerWidth !== w) { w = window.innerWidth; setup(); } };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [setup]);

  useEffect(() => {
    if (!ref) return;
    ref.current = {
      clear: setup,
      // the drawing, trimmed to its ink and at most 900 px wide, so it stays small and sits well on the paper
      toPng() {
        const c = canvas.current;
        const g = c.getContext("2d");
        const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
        let x0 = width, y0 = height, x1 = 0, y1 = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        const pad = 8;
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width, x1 + pad); y1 = Math.min(height, y1 + pad);
        const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
        const scale = Math.min(1, 900 / w, 300 / h);
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(w * scale));
        out.height = Math.max(1, Math.round(h * scale));
        out.getContext("2d").drawImage(c, x0, y0, w, h, 0, 0, out.width, out.height);
        return out.toDataURL("image/png");
      },
    };
  });

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  function down(e) {
    e.preventDefault();
    canvas.current.setPointerCapture(e.pointerId);
    drawing.current = point(e);
    const g = canvas.current.getContext("2d");
    const [x, y] = drawing.current;
    g.beginPath(); g.arc(x, y, 1.2, 0, Math.PI * 2); g.fillStyle = "#1A1614"; g.fill();
  }
  function move(e) {
    if (!drawing.current) return;
    const g = canvas.current.getContext("2d");
    const [x, y] = point(e);
    g.beginPath(); g.moveTo(...drawing.current); g.lineTo(x, y); g.stroke();
    drawing.current = [x, y];
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = null;
    strokes.current += 1;
    onChange(true);
  }

  return (
    <canvas ref={canvas} className="sig-pad" role="img" aria-labelledby={labelledBy}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
  );
}

/**
 * Download buttons for a paper. `children` is the paper to capture: it's drawn off screen at full A4 width (pass the
 * paper with its `full` prop), so a phone downloads the same layout a computer does. A tall paper becomes several PDF pages.
 */
export function Downloads({ name, title, children }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [capturing, setCapturing] = useState(false);
  const holder = useRef(null);
  const file = name.replace(/[^\w .-]+/g, "-");

  async function save(kind) {
    setBusy(kind);
    setError("");
    setCapturing(true);
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const node = holder.current.firstElementChild;
      const { toPng, toJpeg } = await import("html-to-image");
      const opts = { pixelRatio: 2, backgroundColor: "#FFFFFF", cacheBust: true };
      if (kind === "png") return fileFrom(await toPng(node, opts), `${file}.png`);
      const jpg = await toJpeg(node, { ...opts, quality: 0.92 });
      if (kind === "jpg") return fileFrom(jpg, `${file}.jpg`);
      await savePdf(jpg, node, file, title);
    } catch {
      setError("That download didn't work. Try again, or try another format.");
    } finally {
      setBusy("");
      setCapturing(false);
    }
  }

  return (
    <div className="rs-downloads">
      <span className="muted small">Download</span>
      {[["pdf", "PDF"], ["png", "PNG"], ["jpg", "JPG"]].map(([k, label]) => (
        <button key={k} type="button" className="btn btn-sm" onClick={() => save(k)} disabled={!!busy}>
          {busy === k ? <Spinner /> : <Icon name={k === "pdf" ? "file" : "image"} size={16} />}{label}
        </button>
      ))}
      {error ? <span className="field-hint bad">{error}</span> : null}
      {capturing ? <div className="paper-capture" ref={holder} aria-hidden="true">{children}</div> : null}
    </div>
  );
}

/** An A4 PDF of the captured paper: one page when it fits, otherwise cut into page-high slices. */
async function savePdf(jpg, node, file, title) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = 210, H = 297, M = 10;
  const ratio = node.offsetHeight / node.offsetWidth;
  const w = W - 2 * M;
  const h = w * ratio;
  if (node.classList.contains("one-page")) {
    // a receipt or agreement is already a whole A4 sheet, letterhead and margins included
    pdf.addImage(jpg, "JPEG", 0, 0, W, H);
  } else if (h <= (H - 2 * M) * 1.06) {
    // fits (or nearly: shrink a little rather than spill a few lines onto a second page)
    const fit = Math.min(1, (H - 2 * M) / h);
    pdf.addImage(jpg, "JPEG", (W - w * fit) / 2, M, w * fit, h * fit);
  } else {
    const img = new Image();
    img.src = jpg;
    await img.decode();
    const sliceH = Math.floor(img.naturalWidth * ((H - 2 * M) / w));   // source pixels per page
    // read the whole image once, to find blank rows: a page ends in a gap, never through a line of text
    const all = document.createElement("canvas");
    all.width = img.naturalWidth;
    all.height = img.naturalHeight;
    const ag = all.getContext("2d");
    ag.drawImage(img, 0, 0);
    const blank = (y) => {
      const row = ag.getImageData(0, y, all.width, 1).data;
      for (let i = 0; i < row.length; i += 4) if (row[i] < 235 || row[i + 1] < 235 || row[i + 2] < 235) return false;
      return true;
    };
    // where a page may break: above a section (or a row of signatures), so a heading never ends a page on its own
    const scale = img.naturalWidth / node.offsetWidth;
    const top = node.getBoundingClientRect().top;
    const breaks = [...node.querySelectorAll("[data-page-break]")]
      .map((el) => Math.floor((el.getBoundingClientRect().top - top) * scale) - 12).filter((b) => b > 0);
    for (let y = 0, page = 0; y < img.naturalHeight; page++) {
      let end = Math.min(y + sliceH, img.naturalHeight);
      if (end < img.naturalHeight) {
        const before = breaks.filter((b) => b > y + sliceH * 0.45 && b <= end);
        if (before.length) end = Math.max(...before);
        else {
          // otherwise step back (at most a fifth of a page) to a run of blank rows
          for (let cut = end; cut > end - sliceH / 5; cut--) {
            if (blank(cut) && blank(cut - 4) && blank(cut - 8)) { end = cut; break; }
          }
        }
      }
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = end - y;
      const g = c.getContext("2d");
      g.fillStyle = "#FFFFFF";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, y, c.width, c.height, 0, 0, c.width, c.height);
      if (page) pdf.addPage();
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", M, M, w, (c.height / c.width) * w);
      y = end;
    }
  }
  pdf.setProperties({ title: title || file });
  pdf.save(`${file}.pdf`);
}

export function fileFrom(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
