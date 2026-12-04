// Exported reports: PDF (full report), Word (.docx, full report) and PNG (one-page summary).
// Every format has the Felsmart letterhead, company details and a faint logo watermark.
// The PDF and Word libraries are only downloaded when someone exports.
import { TABLES } from "./tables.js";

const RED = "#FF3A20";
const INK = "#1A1614";
const GREY = "#6E665E";
const SOFT = "#F5F2EE";
const LINE = "#E4DED7";
const TYPE_COLORS = { paid: "#F0703F", tab: "#E9A22E", free: "#A9B83A", walkin: "#E0675D", reward: "#8E7BD0" };
const MARK = [[40, 0, 62, 0, 21, 176, 0, 176], [75, 0, 96, 0, 56, 176, 34, 176], [110, 0, 158, 0, 118, 176, 70, 176]];
const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';

export const money = (n) => `NGN ${Number(n || 0).toLocaleString("en-NG")}`;
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export const SECTIONS = [
  ["rankings", "Crews and top drivers & customers"],
  ["charges", "Every charge"],
  ["tabs", "Crew Tab ledger"],
  ["free_days", "Free Days"],
  ["rewards", "Customer rewards"],
  ["activity", "Activity log"],
  ["prices", "Price history"],
];

// ---------------------------------------------------------------- assets: logo, watermark, charts

async function dataUrl(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); });
}

function canvas(w, h, bg = "#FFFFFF") {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  return [c, g];
}

function drawMark(g, x, y, size, color) {
  const s = size / 176;
  g.fillStyle = color;
  for (const p of MARK) {
    g.beginPath();
    g.moveTo(x + p[0] * s, y + p[1] * s);
    for (let i = 2; i < p.length; i += 2) g.lineTo(x + p[i] * s, y + p[i + 1] * s);
    g.closePath();
    g.fill();
  }
}

function watermarkPng() {
  const [c, g] = canvas(900, 940, null);
  drawMark(g, 60, 40, 860, "rgba(255, 58, 32, 0.075)");
  return c.toDataURL("image/png");
}

function moneyChart(r) {
  const W = 1800, H = 600, L = 150, B = 70, T = 30, R = 30;
  const [c, g] = canvas(W, H);
  const vals = r.daily.map((d) => d.collected);
  const max = Math.max(1, ...vals) * 1.1;
  g.font = `26px ${FONT}`;
  g.fillStyle = GREY;
  g.strokeStyle = LINE;
  g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const y = T + ((H - T - B) * i) / 4;
    g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
    g.textAlign = "right";
    g.fillText(compact(Math.round(max - (max * i) / 4)), L - 16, y + 9);
  }
  const slot = (W - L - R) / vals.length;
  const bw = Math.min(70, slot * 0.62);
  const every = Math.ceil(vals.length / 12);
  vals.forEach((v, i) => {
    const h = ((H - T - B) * v) / max;
    const x = L + slot * i + (slot - bw) / 2;
    g.fillStyle = "#F0703F";
    g.beginPath();
    g.roundRect(x, H - B - h, bw, h, [8, 8, 0, 0]);
    g.fill();
    if (i % every === 0) {
      g.fillStyle = GREY;
      g.textAlign = "center";
      g.fillText(r.daily[i].label, x + bw / 2, H - B + 40);
    }
  });
  return { src: c.toDataURL("image/png"), ratio: H / W };
}

function typeChart(r) {
  const W = 1800, H = 520;
  const [c, g] = canvas(W, H);
  const entries = Object.entries(r.by_type);
  const max = Math.max(1, ...entries.map(([, n]) => n));
  const rowH = H / entries.length;
  const barX = 640, barW = 900;
  entries.forEach(([type, n], i) => {
    const y = i * rowH + rowH / 2;
    g.fillStyle = INK;
    g.font = `40px ${FONT}`;
    g.textAlign = "left";
    g.fillText(r.type_labels[type], 0, y + 14);
    g.fillStyle = SOFT;
    g.beginPath(); g.roundRect(barX, y - 26, barW, 52, 26); g.fill();
    g.fillStyle = TYPE_COLORS[type];
    g.beginPath(); g.roundRect(barX, y - 26, Math.max(52, (barW * n) / max), 52, 26); g.fill();
    g.fillStyle = INK;
    g.font = `600 44px ${FONT}`;
    g.textAlign = "right";
    g.fillText(n.toLocaleString(), W - 16, y + 15);
  });
  return { src: c.toDataURL("image/png"), ratio: H / W };
}

function heatChart(r) {
  const W = 1800, H = 600, L = 110, B = 56;
  const [c, g] = canvas(W, H);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const max = Math.max(1, ...r.heat.flat());
  const cw = (W - L) / 24, ch = (H - B) / 7;
  g.font = `26px ${FONT}`;
  r.heat.forEach((row, d) => {
    g.fillStyle = GREY; g.textAlign = "left";
    g.fillText(days[d], 0, d * ch + ch / 2 + 9);
    row.forEach((n, h) => {
      g.fillStyle = n ? `rgba(240, 112, 63, ${0.15 + 0.85 * (n / max)})` : SOFT;
      g.beginPath(); g.roundRect(L + h * cw + 3, d * ch + 3, cw - 6, ch - 6, 8); g.fill();
    });
  });
  g.fillStyle = GREY; g.textAlign = "center";
  for (let h = 0; h < 24; h += 3) g.fillText(String(h).padStart(2, "0"), L + h * cw + cw / 2, H - 14);
  return { src: c.toDataURL("image/png"), ratio: H / W };
}

async function assets(r) {
  if (document.fonts) await Promise.all([document.fonts.load(`26px Inter`), document.fonts.load(`600 44px Inter`)]).catch(() => {});
  return {
    logo: await dataUrl("/brand/felsmart-logo.png"),
    logoRatio: 197 / 1600,
    watermark: watermarkPng(),
    charts: { money: moneyChart(r), types: typeChart(r), heat: heatChart(r) },
  };
}

function companyLines(co) {
  return [
    ...(co.address ? co.address.split(/\n|,\s*(?=[^,]*$)/).map((s) => s.trim()).filter(Boolean) : []),
    [co.phone, co.email].filter(Boolean).join("  ·  "),
    co.website || "",
  ].filter(Boolean);
}

function kpis(r) {
  const s = r.summary;
  return [
    ["Charges", s.charges.toLocaleString(), `${s.per_day} a day`],
    ["Money collected", money(s.collected), "Paid charges + tabs repaid"],
    ["Credit still owed", money(s.credit_outstanding), `${money(s.credit_given)} given`],
    ["Free charges given", s.free_given.toLocaleString(), `worth ${money(s.free_value)}`],
    ["Drivers charging", String(s.drivers_active), `${s.free_days_granted} Free Days given`],
    ["Customers", String(s.customers_active), `${s.new_customers} new`],
    ["Battery charged", `${s.battery_added.toLocaleString()}%`, s.avg_gain ? `+${s.avg_gain}% a charge · ${s.hours_charging.toLocaleString()} h` : "–"],
    ["Customer rewards", String(s.rewards_earned), `${s.rewards_used} used`],
  ];
}

function filterLine(r) {
  return [`Period: ${r.range.label}`, `Crew: ${r.filters.crew || "All"}`, `Type: ${r.filters.type || "All"}`,
    `Bay: ${r.filters.bay || "All"}`].join("   ·   ");
}

function rankingTables(r) {
  return [
    ["Crews", ["Crew", "Paid", "Free", "Tabs", "Late", "Free Days", "Value"],
      r.crews.map((c) => [c.crew, c.paid, c.free, c.tabs, c.overdue, c.free_days, money(c.value)])],
    ["Top drivers", ["Driver", "Crew", "Charges", "Paid", "Free", "Value"],
      r.top_drivers.map((d) => [d.name, d.crew, d.charges, d.paid, d.free, money(d.value)])],
    ["Top customers", ["Customer", "Phone", "Visits", "Free", "Spent"],
      r.top_customers.map((c) => [c.name, c.phone, c.visits, c.free, money(c.spent)])],
  ];
}

function recordTable(r, key) {
  const spec = TABLES[key];
  return [spec.label, spec.cols.map(([, h]) => h),
    r.tables[key].map((row) => spec.cols.map(([k, , kind]) => (row[k] === "" || row[k] == null ? "–" : kind === "money" ? money(row[k]) : String(row[k]))))];
}

function tablesFor(r, sections) {
  const out = [];
  if (sections.rankings) out.push(...rankingTables(r));
  for (const key of ["charges", "tabs", "free_days", "rewards", "activity", "prices"]) if (sections[key]) out.push(recordTable(r, key));
  return out;
}

function filename(r, ext) {
  const name = (r.company.name || "Felsmart").replace(/[^A-Za-z0-9]+/g, "-").replace(/-+$/, "");
  return `${name}_Ajo-Charge-report_${r.range.from}_to_${r.range.to}.${ext}`;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------- PDF

async function makePdf(r, sections, A) {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, H = 297, M = 15, TOP = 40, BOTTOM = 280;
  doc.setProperties({ title: `Ajo Charge report ${r.range.label}`, author: r.company.name, creator: "Ajo Charge" });

  const page = () => {
    // named images are stored once in the file and reused on every page
    doc.addImage(A.watermark, "PNG", (W - 120) / 2, (H - 125) / 2, 120, 125, "watermark", "FAST");
    doc.addImage(A.logo, "PNG", M, 12, 66, 66 * A.logoRatio, "logo", "FAST");
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(GREY);
    doc.text("AJO CHARGE  ·  STATION REPORT", M, 26);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(INK);
    doc.text(r.company.name || "", W - M, 14, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(GREY);
    companyLines(r.company).forEach((line, i) => doc.text(line, W - M, 18.5 + i * 3.8, { align: "right" }));
    doc.setDrawColor(RED); doc.setLineWidth(0.8); doc.line(M, 32, W - M, 32);
  };
  const newPage = () => { doc.addPage(); page(); return TOP; };
  page();

  let y = TOP + 4;
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(INK);
  doc.text("Station report", M, y);
  y += 6;
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(GREY);
  doc.text(filterLine(r), M, y);
  y += 8;

  const bw = (W - 2 * M - 3 * 4) / 4, bh = 19;
  kpis(r).forEach(([label, value, sub], i) => {
    const x = M + (i % 4) * (bw + 4), by = y + Math.floor(i / 4) * (bh + 4);
    doc.setFillColor(SOFT); doc.setDrawColor(LINE); doc.setLineWidth(0.2);
    doc.roundedRect(x, by, bw, bh, 2, 2, "FD");
    doc.setFontSize(7); doc.setTextColor(GREY); doc.setFont("helvetica", "normal");
    doc.text(label, x + 3.5, by + 5.5);
    doc.setFontSize(12.5); doc.setTextColor(INK); doc.setFont("helvetica", "bold");
    doc.text(value, x + 3.5, by + 12, { maxWidth: bw - 6 });
    doc.setFontSize(6.5); doc.setTextColor(GREY); doc.setFont("helvetica", "normal");
    doc.text(sub, x + 3.5, by + 16.3, { maxWidth: bw - 6 });
  });
  y += 2 * (bh + 4) + 4;

  const heading = (text) => {
    if (y > BOTTOM - 20) y = newPage();
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(INK);
    doc.text(text, M, y);
    doc.setDrawColor(RED); doc.setLineWidth(0.5); doc.line(M, y + 1.6, M + 10, y + 1.6);
    y += 5;
  };
  const chart = (title, c, w, x = M) => {
    const h = w * c.ratio;
    if (y + h + 8 > BOTTOM) y = newPage();
    heading(title);
    doc.addImage(c.src, "PNG", x, y, w, h, undefined, "FAST");
    y += h + 7;
  };
  chart("Money collected per day", A.charts.money, W - 2 * M);
  chart("Charges by type", A.charts.types, W - 2 * M - 40);
  chart("Busiest times (day and hour)", A.charts.heat, W - 2 * M);

  for (const [title, head, body] of tablesFor(r, sections)) {
    heading(`${title} (${body.length.toLocaleString()})`);
    if (!body.length) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(GREY);
      doc.text("Nothing in this period.", M, y + 2); y += 10;
      continue;
    }
    autoTable(doc, {
      startY: y, head: [head], body,
      margin: { top: TOP, bottom: 297 - BOTTOM + 4, left: M, right: M },
      styles: { font: "helvetica", fontSize: 7.5, cellPadding: 1.6, textColor: INK, lineColor: LINE, lineWidth: 0.1, overflow: "linebreak" },
      headStyles: { fillColor: [29, 27, 25], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 248, 245] },
      willDrawPage: (data) => { if (data.pageNumber > 1) page(); },
    });
    y = doc.lastAutoTable.finalY + 9;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(LINE); doc.setLineWidth(0.2); doc.line(M, 285, W - M, 285);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(GREY);
    doc.text(`${r.company.name} · Ajo Charge`, M, 289.5);
    doc.text(`Generated ${r.generated}`, W / 2, 289.5, { align: "center" });
    doc.text(`Page ${i} of ${pages}`, W - M, 289.5, { align: "right" });
  }
  download(doc.output("blob"), filename(r, "pdf"));
}

// ---------------------------------------------------------------- Word (.docx)

function bytes(src) {
  const bin = atob(src.split(",")[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function makeDocx(r, sections, A) {
  const d = await import("docx");
  const none = { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const CONTENT = 10206; // A4 width minus margins, in twentieths of a point
  const split = (n, first = 0) => { const rest = (CONTENT - first) / (n - (first ? 1 : 0)); return Array.from({ length: n }, (_, i) => Math.round(i === 0 && first ? first : rest)); };
  const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
  const run = (text, o = {}) => new d.TextRun({ text, font: "Arial", size: o.size || 18, bold: o.bold, color: o.color || "1A1614" });
  const para = (children, o = {}) => new d.Paragraph({ children: Array.isArray(children) ? children : [children], alignment: o.align, spacing: { after: o.after ?? 80, before: o.before ?? 0 } });

  const header = new d.Header({
    children: [
      new d.Table({
        width: { size: CONTENT, type: d.WidthType.DXA }, columnWidths: [5600, CONTENT - 5600], borders: noBorders,
        rows: [new d.TableRow({ children: [
          new d.TableCell({ borders: noBorders, width: { size: 5600, type: d.WidthType.DXA }, children: [
            new d.Paragraph({ children: [new d.ImageRun({ type: "png", data: bytes(A.logo), transformation: { width: 250, height: Math.round(250 * A.logoRatio) } })] }),
            para(run("AJO CHARGE  ·  STATION REPORT", { size: 13, color: "6E665E" }), { before: 60 }),
          ] }),
          new d.TableCell({ borders: noBorders, width: { size: CONTENT - 5600, type: d.WidthType.DXA }, children: [
            para(run(r.company.name || "", { bold: true, size: 19 }), { align: d.AlignmentType.RIGHT, after: 20 }),
            ...companyLines(r.company).map((l) => para(run(l, { size: 15, color: "6E665E" }), { align: d.AlignmentType.RIGHT, after: 10 })),
          ] }),
        ] })],
      }),
      new d.Paragraph({ border: { bottom: { color: "FF3A20", size: 14, style: d.BorderStyle.SINGLE, space: 1 } }, spacing: { after: 120 } }),
      new d.Paragraph({ children: [new d.ImageRun({
        type: "png", data: bytes(A.watermark), transformation: { width: 430, height: 449 },
        floating: {
          horizontalPosition: { relative: d.HorizontalPositionRelativeFrom.PAGE, align: d.HorizontalPositionAlign.CENTER },
          verticalPosition: { relative: d.VerticalPositionRelativeFrom.PAGE, align: d.VerticalPositionAlign.CENTER },
          behindDocument: true, wrap: { type: d.TextWrappingType.NONE },
        },
      })] }),
    ],
  });
  const footer = new d.Footer({ children: [new d.Paragraph({
    border: { top: { color: "E4DED7", size: 4, style: d.BorderStyle.SINGLE, space: 4 } },
    tabStops: [{ type: d.TabStopType.RIGHT, position: 10000 }],
    children: [
      run(`${r.company.name} · Ajo Charge · Generated ${r.generated}`, { size: 14, color: "6E665E" }),
      new d.TextRun({ children: ["\tPage ", d.PageNumber.CURRENT, " of ", d.PageNumber.TOTAL_PAGES], font: "Arial", size: 14, color: "6E665E" }),
    ],
  })] });

  const kpiRows = [0, 1].map((row) => new d.TableRow({ children: kpis(r).slice(row * 4, row * 4 + 4).map(([label, value, sub]) => new d.TableCell({
    shading: { type: d.ShadingType.CLEAR, color: "auto", fill: "F5F2EE" },
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    borders: { top: { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, bottom: { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" },
      left: { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, right: { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" } },
    children: [para(run(label, { size: 14, color: "6E665E" }), { after: 20 }), para(run(value, { size: 24, bold: true }), { after: 20 }),
      para(run(sub, { size: 13, color: "6E665E" }), { after: 0 })],
  })) }));

  const heading = (text) => new d.Paragraph({ children: [run(text, { size: 24, bold: true })], spacing: { before: 280, after: 100 },
    border: { bottom: { color: "FF3A20", size: 6, style: d.BorderStyle.SINGLE, space: 2 } } });
  const image = (c, width) => para(new d.ImageRun({ type: "png", data: bytes(c.src), transformation: { width, height: Math.round(width * c.ratio) } }));
  const cellBorder = { style: d.BorderStyle.SINGLE, size: 2, color: "E4DED7" };
  const table = (head, body) => new d.Table({
    width: { size: CONTENT, type: d.WidthType.DXA }, columnWidths: split(head.length, head.length > 4 ? 2300 : 0),
    rows: [
      new d.TableRow({ tableHeader: true, children: head.map((h) => new d.TableCell({
        shading: { type: d.ShadingType.CLEAR, color: "auto", fill: "1D1B19" }, margins: { top: 60, bottom: 60, left: 80, right: 80 },
        borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
        children: [para(run(h, { size: 15, bold: true, color: "FFFFFF" }), { after: 0 })] })) }),
      ...body.map((row, i) => new d.TableRow({ children: row.map((v) => new d.TableCell({
        shading: i % 2 ? { type: d.ShadingType.CLEAR, color: "auto", fill: "FAF8F5" } : undefined,
        margins: { top: 40, bottom: 40, left: 80, right: 80 },
        borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
        children: [para(run(String(v), { size: 15 }), { after: 0 })] })) })),
    ],
  });

  const children = [
    para(run("Station report", { size: 40, bold: true }), { after: 60 }),
    para(run(filterLine(r), { size: 16, color: "6E665E" }), { after: 200 }),
    new d.Table({
      width: { size: CONTENT, type: d.WidthType.DXA }, columnWidths: split(4), rows: kpiRows,
      borders: Object.fromEntries(["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
        .map((k) => [k, { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" }])),
    }),
    heading("Money collected per day"), image(A.charts.money, 620),
    heading("Charges by type"), image(A.charts.types, 520),
    heading("Busiest times (day and hour)"), image(A.charts.heat, 620),
  ];
  for (const [title, head, body] of tablesFor(r, sections)) {
    children.push(heading(`${title} (${body.length.toLocaleString()})`));
    children.push(body.length ? table(head, body) : para(run("Nothing in this period.", { color: "6E665E" })));
  }

  const docFile = new d.Document({
    creator: r.company.name, title: `Ajo Charge report ${r.range.label}`,
    styles: { default: { document: { run: { font: "Arial", size: 18 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 2100, bottom: 1100, left: 850, right: 850, header: 500, footer: 450 } } },
      headers: { default: header }, footers: { default: footer }, children,
    }],
  });
  download(await d.Packer.toBlob(docFile), filename(r, "docx"));
}

// ---------------------------------------------------------------- PNG (one-page summary)

async function makePng(r, A) {
  const W = 1240, H = 1754, M = 80;
  const [c, g] = canvas(W, H);
  const img = (src) => new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.src = src; });

  g.drawImage(await img(A.watermark), (W - 720) / 2, (H - 750) / 2, 720, 750);
  g.drawImage(await img(A.logo), M, 60, 400, 400 * A.logoRatio);
  g.fillStyle = GREY; g.font = `600 15px ${FONT}`; g.textAlign = "left";
  g.fillText("AJO CHARGE  ·  STATION REPORT", M, 142);
  g.textAlign = "right"; g.fillStyle = INK; g.font = `700 22px ${FONT}`;
  g.fillText(r.company.name || "", W - M, 74);
  g.fillStyle = GREY; g.font = `16px ${FONT}`;
  companyLines(r.company).forEach((l, i) => g.fillText(l, W - M, 102 + i * 22));
  g.fillStyle = RED; g.fillRect(M, 168, W - 2 * M, 5);

  g.textAlign = "left"; g.fillStyle = INK; g.font = `700 46px ${FONT}`;
  g.fillText("Station report", M, 250);
  g.fillStyle = GREY; g.font = `19px ${FONT}`;
  g.fillText(filterLine(r), M, 288);

  const bw = (W - 2 * M - 3 * 18) / 4, bh = 128;
  kpis(r).forEach(([label, value, sub], i) => {
    const x = M + (i % 4) * (bw + 18), y = 320 + Math.floor(i / 4) * (bh + 18);
    g.fillStyle = SOFT; g.beginPath(); g.roundRect(x, y, bw, bh, 18); g.fill();
    g.fillStyle = GREY; g.font = `17px ${FONT}`; g.fillText(label, x + 20, y + 34);
    g.fillStyle = INK; g.font = `700 ${value.length > 12 ? 26 : 32}px ${FONT}`; g.fillText(value, x + 20, y + 78);
    g.fillStyle = GREY; g.font = `15px ${FONT}`; g.fillText(sub, x + 20, y + 108);
  });

  const section = (title, y, x = M) => {
    g.textAlign = "left"; g.fillStyle = INK; g.font = `700 24px ${FONT}`; g.fillText(title, x, y);
    g.fillStyle = RED; g.fillRect(x, y + 10, 40, 4);
    return y + 34;
  };
  let y = section("Money collected per day", 640);
  const mw = W - 2 * M;
  g.drawImage(await img(A.charts.money.src), M, y, mw, mw * A.charts.money.ratio);
  y += mw * A.charts.money.ratio + 50;
  const half = (mw - 50) / 2;
  section("Busiest times (day and hour)", y, M + half + 50);
  y = section("Charges by type", y);
  g.drawImage(await img(A.charts.types.src), M, y + 10, half, half * A.charts.types.ratio);
  g.drawImage(await img(A.charts.heat.src), M + half + 50, y, half, half * A.charts.heat.ratio);
  y += Math.max(half * A.charts.types.ratio, half * A.charts.heat.ratio) + 60;

  // crews at a glance, as many rows as fit above the footer
  if (r.crews.length && y < H - 220) {
    y = section("Crews", y);
    const cols = [["Crew", 0], ["Paid", 0.42], ["Free", 0.54], ["Tabs", 0.65], ["Late", 0.76], ["Free Days", 0.88]];
    const rowH = 40;
    g.fillStyle = "#1D1B19"; g.beginPath(); g.roundRect(M, y, mw, rowH, 10); g.fill();
    g.font = `600 17px ${FONT}`; g.fillStyle = "#FFFFFF";
    cols.forEach(([h, at]) => g.fillText(h, M + 16 + at * mw, y + 26));
    y += rowH;
    for (const [i, c] of r.crews.entries()) {
      if (y + rowH > H - 90) break;
      if (i % 2) { g.fillStyle = "#FAF8F5"; g.fillRect(M, y, mw, rowH); }
      g.fillStyle = INK; g.font = `17px ${FONT}`;
      [c.crew, c.paid, c.free, c.tabs, c.overdue, c.free_days].forEach((v, k) => g.fillText(String(v), M + 16 + cols[k][1] * mw, y + 26));
      y += rowH;
    }
  }

  g.fillStyle = LINE; g.fillRect(M, H - 70, W - 2 * M, 2);
  g.fillStyle = GREY; g.font = `15px ${FONT}`; g.textAlign = "left";
  g.fillText(`${r.company.name} · Ajo Charge`, M, H - 40);
  g.textAlign = "right"; g.fillText(`Generated ${r.generated}`, W - M, H - 40);

  const blob = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
  download(blob, filename(r, "png"));
}

/** format: "pdf" | "docx" | "png"; sections: which tables to include. */
export async function exportReport(format, report, sections) {
  const A = await assets(report);
  if (format === "pdf") return makePdf(report, sections, A);
  if (format === "docx") return makeDocx(report, sections, A);
  return makePng(report, A);
}
