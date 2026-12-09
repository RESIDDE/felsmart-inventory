// Downloading a list as a file: CSV for spreadsheets, a Word document, or a PDF.
// Word and PDF are drawn from the same "report": a title, then blocks, one per record, each with a heading,
// label/value pairs and optional tables. Everything happens in the browser: nothing is sent anywhere.

/** Save a Blob under `name` (the browser's normal download). */
export function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** A safe file name: "Felsmart customers 2026-12-09.csv" */
export function fileName(...parts) {
  return parts.filter(Boolean).join(" ").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- CSV

/**
 * One cell. A value a spreadsheet would run as a formula (=, @, or + / - not starting a number) gets a leading
 * apostrophe, so an exported file can't run anything when it's opened. Phone numbers like +234… are left alone.
 */
function cell(v) {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s(])/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows of cells → CSV text. */
export function csvText(rows) {
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** Download rows (first one the header) as CSV. Excel reads the byte-order mark as UTF-8, so ₦ and accents survive. */
export function downloadCsv(name, rows) {
  saveBlob(name, new Blob(["﻿" + csvText(rows)], { type: "text/csv;charset=utf-8" }));
}

// ---------------------------------------------------------------- the report shared by Word and PDF
//
// report = {
//   title, subtitle, company,
//   blocks: [{ heading, sub, pairs: [[label, value]], note, tables: [{ title, columns: [label], align: ["left"|"right"], rows: [[…]] }] }]
// }

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The report as a Word document (.doc: Word, LibreOffice and Google Docs open it and can save it as .docx). */
export function downloadWord(name, report) {
  const blocks = report.blocks.map((b) => `
    <h2>${esc(b.heading)}</h2>
    ${b.sub ? `<p class="sub">${esc(b.sub)}</p>` : ""}
    ${b.pairs?.length ? `<table class="kv">${pairRows(b.pairs)}</table>` : ""}
    ${b.note ? `<p class="note">${esc(b.note)}</p>` : ""}
    ${(b.tables || []).filter((t) => t.rows.length).map((t) => `
      <h3>${esc(t.title)}</h3>
      <table class="grid">
        <tr>${t.columns.map((c, i) => `<th style="text-align:${t.align?.[i] || "left"}">${esc(c)}</th>`).join("")}</tr>
        ${t.rows.map((r) => `<tr>${r.map((v, i) => `<td style="text-align:${t.align?.[i] || "left"}">${esc(v)}</td>`).join("")}</tr>`).join("")}
      </table>`).join("")}
    <hr>`).join("");
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(report.title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
  @page { size: 21cm 29.7cm; margin: 2cm 1.8cm; }
  body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; color: #1a1a1a; }
  h1 { font-size: 18pt; margin: 0 0 2pt; }
  h2 { font-size: 13pt; margin: 14pt 0 0; }
  h3 { font-size: 10.5pt; margin: 10pt 0 4pt; color: #444; }
  .meta, .sub { color: #777; font-size: 9pt; margin: 0 0 6pt; }
  .note { color: #444; font-size: 9.5pt; white-space: pre-line; }
  table { border-collapse: collapse; width: 100%; }
  .kv td { padding: 2pt 6pt 2pt 0; vertical-align: top; }
  .kv td.k { color: #777; width: 18%; font-size: 9pt; }
  .kv td.v { width: 32%; }
  .grid th { background: #f1ede8; font-size: 9pt; padding: 4pt 6pt; border-bottom: 1px solid #ccc; }
  .grid td { font-size: 9.5pt; padding: 3pt 6pt; border-bottom: 1px solid #e6e2dd; }
  hr { border: 0; border-top: 1px solid #ddd; margin: 12pt 0 0; }
</style></head>
<body>
  <h1>${esc(report.title)}</h1>
  <p class="meta">${esc([report.company, report.subtitle].filter(Boolean).join(" · "))}</p>
  ${blocks}
</body></html>`;
  saveBlob(name, new Blob(["﻿" + html], { type: "application/msword" }));
}

/** Label/value pairs two to a row. */
function pairRows(pairs) {
  const out = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const [a, b] = [pairs[i], pairs[i + 1]];
    out.push(`<tr><td class="k">${esc(a[0])}</td><td class="v">${esc(a[1] || "—")}</td>${b ? `<td class="k">${esc(b[0])}</td><td class="v">${esc(b[1] || "—")}</td>` : "<td></td><td></td>"}</tr>`);
  }
  return out.join("");
}

// ---------------------------------------------------------------- PDF

/**
 * jsPDF's built-in fonts only know the Windows Latin alphabet: write the naira sign as "NGN" and swap the few
 * typographic characters it lacks, so nothing prints as gibberish.
 */
function latin(s) {
  return String(s ?? "")
    .replace(/-₦/g, "-NGN ").replace(/₦/g, "NGN ")
    .replace(/[–—]/g, "-").replace(/…/g, "...").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    // anything else outside Latin-1 (other scripts, emoji) can't be drawn by the built-in font
    .replace(/[^\x00-\xFF]/g, "?");
}

/** The report as an A4 PDF with real, selectable text, page numbers, and blocks kept off page edges. */
export async function downloadPdf(name, report) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = 210, H = 297, M = 16, BOTTOM = H - 16;
  const inner = W - 2 * M;
  let y = M;

  const ink = () => pdf.setTextColor(26, 26, 26);
  const grey = () => pdf.setTextColor(119, 119, 119);
  const font = (size, style = "normal") => { pdf.setFont("helvetica", style); pdf.setFontSize(size); };
  const lineH = (size) => size * 0.42;   // mm per line at this font size
  const room = (need) => { if (y + need > BOTTOM) { pdf.addPage(); y = M; return true; } return false; };
  const wrap = (text, width) => pdf.splitTextToSize(latin(text), width);

  // title
  font(17, "bold"); ink();
  pdf.text(wrap(report.title, inner), M, y + 5);
  y += 9;
  font(9); grey();
  pdf.text(wrap([report.company, report.subtitle].filter(Boolean).join(" · "), inner), M, y + 2);
  y += 8;

  for (const b of report.blocks) {
    // a block's heading never sits alone at the foot of a page
    room(28);
    pdf.setDrawColor(220, 216, 211);
    pdf.line(M, y, W - M, y);
    y += 6;
    font(12, "bold"); ink();
    const head = wrap(b.heading, inner);
    pdf.text(head, M, y);
    y += head.length * lineH(12) + 1;
    if (b.sub) { font(8.5); grey(); pdf.text(wrap(b.sub, inner), M, y); y += lineH(8.5) + 2; }

    // label/value pairs, two columns
    const colW = inner / 2, labelW = 30, valueW = colW - labelW - 4;
    for (let i = 0; i < (b.pairs || []).length; i += 2) {
      const row = [b.pairs[i], b.pairs[i + 1]].filter(Boolean);
      const lines = row.map(([, v]) => { font(9.5); return wrap(v || "-", valueW); });
      const h = Math.max(...lines.map((l) => l.length)) * lineH(9.5) + 1.6;
      room(h);
      row.forEach(([k], j) => {
        const x = M + j * colW;
        font(8); grey(); pdf.text(wrap(k, labelW), x, y);
        font(9.5); ink(); pdf.text(lines[j], x + labelW, y);
      });
      y += h;
    }
    if (b.note) {
      font(9); ink();
      const note = wrap(b.note, inner);
      room(note.length * lineH(9) + 3);
      y += 1;
      pdf.text(note, M, y);
      y += note.length * lineH(9) + 2;
    }
    for (const t of b.tables || []) if (t.rows.length) table(t);
    y += 3;
  }

  // a table: header row repeated on each new page; columns share the width by how long their content is
  function table(t) {
    const n = t.columns.length;
    const pad = 1.6;
    // each column as wide as its longest entry; the widest (the description) takes what's left over, or gives way
    font(9);
    const natural = t.columns.map((c, i) => 2 * pad + 1.5 + Math.max(
      (font(8, "bold"), pdf.getTextWidth(latin(c))),
      ...t.rows.map((r) => (font(9), pdf.getTextWidth(latin(r[i])))),
    ));
    const widths = natural.slice();
    const wide = natural.indexOf(Math.max(...natural));
    const spare = inner - natural.reduce((a, b) => a + b, 0);
    widths[wide] = Math.max(24, natural[wide] + spare);
    const sum = widths.reduce((a, b) => a + b, 0);
    if (sum > inner) for (let i = 0; i < n; i++) widths[i] *= inner / sum;
    const drawHead = () => {
      font(8, "bold"); grey();
      pdf.setFillColor(241, 237, 232);
      pdf.rect(M, y - 3.6, inner, 5.6, "F");
      let x = M;
      t.columns.forEach((c, i) => { cellText(c, x, widths[i], t.align?.[i]); x += widths[i]; });
      y += 4.6;
    };
    const cellText = (v, x, w, align) => {
      const lines = wrap(v, w - 2 * pad);
      if (align === "right") pdf.text(lines, x + w - pad, y, { align: "right" });
      else pdf.text(lines, x + pad, y);
      return lines.length;
    };
    room(16);
    y += 2;
    font(9.5, "bold"); ink();
    pdf.text(latin(t.title), M, y);
    y += 5;
    drawHead();
    for (const r of t.rows) {
      font(9);
      const h = Math.max(...r.map((v, i) => wrap(v, widths[i] - 2 * pad).length)) * lineH(9) + 1.8;
      if (room(h)) drawHead();
      font(9); ink();
      let x = M;
      for (let i = 0; i < n; i++) { cellText(r[i], x, widths[i], t.align?.[i]); x += widths[i]; }
      pdf.setDrawColor(230, 226, 221);
      pdf.line(M, y + h - 3.4, W - M, y + h - 3.4);
      y += h;
    }
    y += 2;
  }

  // page numbers
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    font(8); grey();
    pdf.text(latin(report.title), M, H - 8);
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 8, { align: "right" });
  }
  pdf.save(name);
}
