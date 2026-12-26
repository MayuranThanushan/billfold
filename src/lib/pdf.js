import { amountDue, date, dateTime, inkOn, money, number, paymentRows, plainMoney } from './format.js';

const PAGES = { a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4] };
const MM_PER_PT = 25.4 / 72;
const INK = [23, 33, 29];
const MUTED = [98, 106, 98];
const RULE = [190, 196, 186];

// The built-in PDF fonts only cover Western European letters.
const LATIN = /^[\x20-\x7e\xa0-\xff]*$/;
const clean = (value) =>
  String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u00a0\u2009\u202f]/g, ' ');
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Draws Latin text as real PDF text. Any other script (Sinhala, Tamil, Arabic
// and so on) is drawn by the browser, which shapes it correctly, and placed as
// a sharp image.
function writer(doc) {
  const canvas = document.createElement('canvas').getContext('2d');
  const font = (size, bold) => `${bold ? 600 : 400} ${size}px system-ui, "Noto Sans", sans-serif`;

  const width = (text, size, bold) => {
    if (LATIN.test(text)) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
      return doc.getTextWidth(text);
    }
    canvas.font = font(size, bold);
    return canvas.measureText(text).width * MM_PER_PT;
  };

  const wrap = (text, max, size, bold) => {
    const lines = [];
    for (const paragraph of clean(text).split(/\r?\n/)) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const joined = line ? `${line} ${word}` : word;
        if (width(joined, size, bold) <= max) {
          line = joined;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const ch of word) {
          if (line && width(line + ch, size, bold) > max) {
            lines.push(line);
            line = '';
          }
          line += ch;
        }
      }
      lines.push(line);
    }
    return lines;
  };

  const drawLine = (text, x, y, { size, bold, align, color }) => {
    if (LATIN.test(text)) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...color);
      doc.text(text, x, y, { align });
      return;
    }
    const scale = 5;
    const w = width(text, size, bold);
    const el = document.createElement('canvas');
    el.width = Math.ceil((w / MM_PER_PT) * scale) + scale;
    el.height = Math.ceil(size * 1.8 * scale);
    const c = el.getContext('2d');
    c.scale(scale, scale);
    c.font = font(size, bold);
    c.fillStyle = `rgb(${color.join(',')})`;
    c.fillText(text, 0, size * 1.25);
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    doc.addImage(el, 'PNG', left, y - size * 1.25 * MM_PER_PT, (el.width / scale) * MM_PER_PT, (el.height / scale) * MM_PER_PT);
  };

  // Returns the y position after the text.
  const text = (value, x, y, options = {}) => {
    const o = { size: 9, bold: false, align: 'left', color: INK, max: Infinity, ...options };
    const step = o.size * 1.35 * MM_PER_PT;
    for (const line of wrap(value, o.max, o.size, o.bold)) {
      drawLine(line, x, y, o);
      y += step;
    }
    return y;
  };
  const rule = (x1, x2, y, color = RULE, weight = 0.2) =>
    doc.setDrawColor(...color).setLineWidth(weight).line(x1, y, x2, y);
  return { text, wrap, width, rule };
}

function fitLogo(doc, logo, maxW, maxH) {
  const { width, height } = doc.getImageProperties(logo);
  const k = Math.min(maxW / width, maxH / height);
  return [width * k, height * k];
}

function totalRows(inv, fmt) {
  const { payments, change } = paymentRows(inv);
  return {
    sums: [
      ['Subtotal', fmt(inv.subtotal)],
      inv.discount > 0 && [`Discount${inv.discountPct ? ` (${inv.discountPct}%)` : ''}`, `-${fmt(inv.discount)}`],
      ...inv.taxLines.map((t) => [`${inv.taxInclusive ? 'Includes ' : ''}${inv.taxLabel} ${t.rate}%`, fmt(t.tax)]),
      inv.shipping > 0 && ['Shipping', fmt(inv.shipping)],
    ].filter(Boolean),
    paid: [
      inv.returned > 0 && ['Returned', `-${fmt(inv.returned)}`],
      ...payments.map((p) => [p.amount < 0 ? `${p.method} refund` : p.method, fmt(p.amount)]),
      change > 0 && ['Change given', fmt(change)],
      amountDue(inv) > 0 && ['Balance due', fmt(amountDue(inv))],
    ].filter(Boolean),
  };
}

const companyLines = (s) => [s.address, s.phone, s.email, s.website, s.taxNo && `${s.taxLabel} no. ${s.taxNo}`].filter(Boolean);
const itemQty = (i, locale) => `${number(i.qty, locale)}${i.unit ? ` ${i.unit}` : ''}`;

function drawSheet(doc, inv, company) {
  const s = company.settings;
  const w = writer(doc);
  const [pageW, pageH] = [doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight()];
  const small = s.paper === 'a5';
  const m = small ? 10 : 16;
  const right = pageW - m;
  const base = small ? 8 : 9;
  const accent = rgb(s.accent);
  const cfg = { ...s, currency: inv.currency, decimals: inv.decimals };
  const fmt = (v) => plainMoney(v, cfg);
  const bottom = pageH - m - 10;

  // Header
  let y = m + 4;
  let left = y;
  if (s.logo) {
    const [lw, lh] = fitLogo(doc, s.logo, small ? 34 : 46, small ? 14 : 20);
    doc.addImage(s.logo, m, m, lw, lh);
    left = m + lh + 6;
  }
  const half = (right - m) * 0.55;
  left = w.text(company.name, m, left, { size: base + 5, bold: true, max: half });
  for (const line of companyLines(s)) left = w.text(line, m, left, { size: base, color: MUTED, max: half });

  let r = w.text(s.invoiceTitle, right, m + 6, { size: base + 13, align: 'right', bold: true, max: right - m - half });
  const facts = [
    ['Number', inv.number],
    ['Date', dateTime(inv.createdAt, s)],
    inv.dueAt && amountDue(inv) > 0 && ['Due', date(inv.dueAt, s)],
    s.showCashier && inv.cashier && ['Served by', inv.cashier],
  ].filter(Boolean);
  for (const [label, value] of facts) r = w.text(`${label}: ${value}`, right, r, { size: base, align: 'right', max: right - m - half });
  y = Math.max(left, r) + 2;
  w.rule(m, right, y, INK, 0.6);
  y += 6;

  if (inv.customer) {
    const c = inv.customer;
    y = w.text('Bill to', m, y, { size: base - 1, color: MUTED }) + 0.8;
    y = w.text(c.name, m, y, { size: base + 1, bold: true, max: half });
    for (const line of [c.address, c.phone, c.email, c.tax_no && `${inv.taxLabel} no. ${c.tax_no}`].filter(Boolean)) {
      y = w.text(line, m, y, { size: base, max: half });
    }
    y += 3;
  }

  // Items
  const hasDiscount = inv.items.some((i) => i.discountPct > 0);
  const span = right - m;
  const cols = [
    ['Qty', 0.5, (i) => itemQty(i, s.locale)],
    ['Price', 0.67, (i) => fmt(i.unitPrice)],
    hasDiscount && ['Disc.', 0.75, (i) => (i.discountPct ? `${i.discountPct}%` : '')],
    [inv.taxLabel, 0.83, (i) => `${i.taxRate}%`],
    ['Amount', 1, (i) => fmt(i.total)],
  ].filter(Boolean);
  const heading = () => {
    w.text('Item', m, y, { size: base, bold: true });
    for (const [label, at] of cols) w.text(label, m + span * at, y, { size: base, bold: true, align: 'right' });
    y += 2.5;
    w.rule(m, right, y, INK, 0.3);
    y += 5;
  };
  const newPage = () => {
    doc.addPage();
    y = m + 4;
  };
  const room = (needed) => {
    if (y + needed <= bottom) return false;
    newPage();
    return true;
  };
  heading();
  for (const item of inv.items) {
    const nameW = span * 0.38;
    const sku = s.showSku && item.sku;
    const rowH = w.wrap(item.name, nameW, base).length * base * 1.35 * MM_PER_PT + (sku ? 4 : 0) + 3.5;
    if (room(rowH)) heading();
    for (const [, at, value] of cols) w.text(value(item), m + span * at, y, { size: base, align: 'right' });
    let end = w.text(item.name, m, y, { size: base, max: nameW });
    if (sku) end = w.text(sku, m, end - 0.3, { size: base - 1.5, color: MUTED, max: nameW });
    y = end - 1.5;
    w.rule(m, right, y);
    y += 5;
  }

  // Totals
  const { sums, paid } = totalRows(inv, fmt);
  const labelX = m + span * 0.58;
  room((sums.length + paid.length) * 5.5 + 20);
  const row = ([label, value], options) => {
    w.text(label, labelX, y, { size: base, ...options });
    w.text(value, right, y, { size: base, align: 'right', ...options });
    y += 5.5;
  };
  y += 1;
  sums.forEach((x) => row(x));
  // The total sits on a price tag in the company colour.
  const tagX = labelX - 9;
  const tagH = small ? 11 : 13;
  doc.setFillColor(...accent);
  doc.lines([[right - tagX - 5, 0], [0, tagH], [-(right - tagX - 5), 0], [-5, -tagH / 2]], tagX + 5, y - 2, [1, 1], 'F', true);
  doc.setFillColor(255, 255, 255).circle(tagX + 4.4, y - 2 + tagH / 2, 1, 'F');
  const on = { bold: true, color: rgb(inkOn(s.accent)) };
  const mid = y - 2 + tagH / 2;
  w.text('Total', labelX, mid + 1.4, { size: base + 2, ...on });
  w.text(money(inv.total, cfg, 'code'), right - 3, mid + 1.9, { size: base + 6, align: 'right', ...on });
  y += tagH + 4;
  paid.forEach((x) => row(x, x[0] === 'Balance due' ? { bold: true } : { color: MUTED }));

  for (const [title, body] of [['Note', inv.note], ['Terms', s.terms]]) {
    if (!body) continue;
    y += 3;
    const lines = w.wrap(body, span, base - 0.5);
    room(8);
    y = w.text(title, m, y, { size: base, bold: true });
    for (const line of lines) {
      room(4);
      y = w.text(line, m, y, { size: base - 0.5, color: MUTED });
    }
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    w.text(s.footer, pageW / 2, pageH - m - 2, { size: base - 0.5, align: 'center', color: MUTED, max: span * 0.75 });
    if (pages > 1) w.text(`${p} / ${pages}`, right, pageH - m - 2, { size: base - 1, align: 'right', color: MUTED });
    if (inv.status === 'void') {
      doc.setFont('helvetica', 'bold').setFontSize(small ? 70 : 100).setTextColor(200, 60, 45);
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.2 }));
      doc.text('VOID', pageW / 2, pageH / 2, { align: 'center', angle: 30 });
      doc.restoreGraphicsState();
    }
  }
}

// Returns the height used, so the roll can be cut to length.
function drawReceipt(doc, inv, company) {
  const s = company.settings;
  const w = writer(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const m = 3;
  const right = pageW - m;
  const max = right - m;
  const base = pageW < 70 ? 7 : 8;
  const cfg = { ...s, currency: inv.currency, decimals: inv.decimals };
  const fmt = (v) => plainMoney(v, cfg);
  const center = (value, y, o) => w.text(value, pageW / 2, y, { size: base, align: 'center', max, ...o });
  const pair = (a, b, y, o) => {
    w.text(b, right, y, { size: base, align: 'right', ...o });
    return w.text(a, m, y, { size: base, max: max * 0.6, ...o }) + 0.4;
  };

  let y = 6;
  if (s.logo) {
    const [lw, lh] = fitLogo(doc, s.logo, max * 0.6, 16);
    doc.addImage(s.logo, (pageW - lw) / 2, 4, lw, lh);
    y = lh + 9;
  }
  y = center(company.name, y, { size: base + 4, bold: true });
  for (const line of companyLines(s)) y = center(line, y);
  y = center(s.invoiceTitle, y + 1.5, { bold: true });
  if (inv.status === 'void') y = center('VOID', y + 1, { bold: true, size: base + 6 });
  w.rule(m, right, y - 1.5, INK);
  y += 2.5;
  y = pair(inv.number, dateTime(inv.createdAt, s), y);
  if (inv.customer) y = w.text(`Customer: ${inv.customer.name}`, m, y, { size: base, max });
  if (s.showCashier && inv.cashier) y = w.text(`Served by: ${inv.cashier}`, m, y, { size: base, max });
  w.rule(m, right, y - 1.5, INK);
  y += 2.5;
  for (const i of inv.items) {
    y = w.text(i.name, m, y, { size: base, bold: true, max });
    y = pair(`${itemQty(i, s.locale)} x ${fmt(i.unitPrice)}${i.discountPct ? ` -${i.discountPct}%` : ''}`, fmt(i.total), y) + 0.8;
  }
  w.rule(m, right, y - 1.5, INK);
  y += 2.5;
  const { sums, paid } = totalRows(inv, fmt);
  for (const [a, b] of sums) y = pair(a, b, y);
  y = pair('Total', money(inv.total, cfg, 'code'), y + 1.5, { size: base + 3, bold: true });
  w.rule(m, right, y - 2.2, INK);
  w.rule(m, right, y - 1.6, INK);
  y += 2.5;
  for (const [a, b] of paid) y = pair(a, b, y);
  if (inv.note) y = w.text(inv.note, m, y + 1.5, { size: base, max });
  if (s.terms) y = w.text(s.terms, m, y + 1.5, { size: base - 1, max });
  if (s.footer) y = center(s.footer, y + 2.5);
  return y + 4;
}

export async function invoicePdf(inv, company) {
  const { jsPDF } = await import('jspdf');
  const { paper } = company.settings;
  let doc;
  if (PAGES[paper]) {
    doc = new jsPDF({ unit: 'mm', format: PAGES[paper] });
    drawSheet(doc, inv, company);
  } else {
    const width = parseInt(paper, 10);
    const roll = (height) => new jsPDF({ unit: 'mm', format: [width, height], orientation: height >= width ? 'p' : 'l' });
    const height = drawReceipt(roll(4000), inv, company);
    doc = roll(height);
    drawReceipt(doc, inv, company);
  }
  doc.setProperties({ title: `${company.settings.invoiceTitle} ${inv.number}` });
  return doc;
}

export async function downloadInvoice(inv, company) {
  (await invoicePdf(inv, company)).save(`${inv.number.replace(/[^\w.-]+/g, '-')}.pdf`);
}

// The tab has to be opened directly by the click, or browsers block it.
async function openForPrint(build) {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('Your browser blocked the print window. Allow pop-ups for this site, or download the PDF.');
  try {
    const doc = await build();
    doc.autoPrint();
    const url = doc.output('bloburl');
    tab.location.replace(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab.close();
    throw err;
  }
}
export const printInvoice = (inv, company) => openForPrint(() => invoicePdf(inv, company));

const LABELS = {
  sheet: { page: [210, 297], cols: 3, rows: 8, w: 70, h: 37.125 },
  roll: { page: [50, 25], cols: 1, rows: 1, w: 50, h: 25 },
};

export const printLabels = (product, copies, layout, company) =>
  openForPrint(async () => {
    const [{ jsPDF }, { default: JsBarcode }] = await Promise.all([import('jspdf'), import('jsbarcode')]);
    const canvas = document.createElement('canvas');
    try {
      JsBarcode(canvas, product.barcode, { format: 'CODE128', width: 4, height: 120, displayValue: false, margin: 0 });
    } catch {
      throw new Error('This barcode has characters that cannot be printed. Use letters and digits.');
    }
    const { page, cols, rows, w: cw, h: ch } = LABELS[layout];
    const make = () => new jsPDF({ unit: 'mm', format: page, orientation: page[0] > page[1] ? 'l' : 'p' });
    const doc = make();
    const w = writer(doc);
    const s = company.settings;
    for (let n = 0; n < copies; n++) {
      const slot = n % (cols * rows);
      if (n && !slot) doc.addPage(page, page[0] > page[1] ? 'l' : 'p');
      const x = (slot % cols) * cw;
      const y = Math.floor(slot / cols) * ch;
      const mid = x + cw / 2;
      const top = y + (ch - 22) / 2;
      const [name] = w.wrap(product.name, cw - 8, 8, true);
      w.text(name, mid, top + 3, { size: 8, bold: true, align: 'center' });
      doc.addImage(canvas, 'PNG', x + 6, top + 5, cw - 12, 9);
      w.text(product.barcode, mid, top + 17, { size: 7, align: 'center' });
      w.text(money(product.price, { ...s, decimals: company.decimals }, 'code'), mid, top + 21, { size: 8, bold: true, align: 'center' });
    }
    return doc;
  });
