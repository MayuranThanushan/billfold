export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function toCsv(rows) {
  const escape = (value) => {
    let s = value == null ? '' : String(value);
    // Stop spreadsheets running text that looks like a formula.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(escape).join(',')).join('\r\n')}`;
}

export function download(name, content, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const COLUMNS = ['name', 'sku', 'barcode', 'category', 'unit', 'price', 'cost', 'tax_rate', 'track_stock', 'stock', 'low_stock'];

export const productsToCsv = (products) =>
  toCsv([
    COLUMNS,
    ...products.map((p) => [
      p.name, p.sku, p.barcode, p.category, p.unit, p.price, p.cost, p.taxRate,
      p.trackStock ? 'yes' : 'no', p.trackStock ? p.stock : '', p.lowStock,
    ]),
  ]);

// Columns that are missing, or left blank on a product that already exists,
// keep that product's current value.
export function csvToProducts(text, existing) {
  const [head, ...body] = parseCsv(text);
  if (!head) throw new Error('The file is empty.');
  const columns = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  for (const needed of ['name', 'price']) {
    if (!columns.includes(needed)) throw new Error(`The file needs a "${needed}" column in its first row.`);
  }
  return body.map((cells, i) => {
    const at = `Row ${i + 2}`;
    const get = (col) => (cells[columns.indexOf(col)] ?? '').trim().replace(/^'(?=[=+\-@])/, '');
    const num = (col) => {
      const raw = get(col).replaceAll(',', '');
      if (!raw) return undefined;
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`${at}: "${get(col)}" is not a number (${col}).`);
      return value;
    };
    const barcode = get('barcode');
    if (/^\d(\.\d+)?E\+\d+$/i.test(barcode)) {
      throw new Error(`${at}: the spreadsheet shortened barcode ${barcode}. Format that column as text and save again.`);
    }
    const sku = get('sku');
    const old =
      (barcode && existing.find((p) => p.barcode === barcode)) || (sku && existing.find((p) => p.sku === sku)) || {};
    const track = get('track_stock').toLowerCase();
    return {
      name: get('name') || old.name || '',
      sku: sku || old.sku || null,
      barcode: barcode || old.barcode || null,
      category: get('category') || old.category || '',
      unit: get('unit') || old.unit || 'pcs',
      price: num('price') ?? old.price ?? 0,
      cost: num('cost') ?? old.cost ?? 0,
      taxRate: num('tax_rate') ?? old.taxRate ?? null,
      trackStock: track ? !['no', 'false', '0'].includes(track) : (old.trackStock ?? true),
      stock: num('stock'),
      lowStock: num('low_stock') ?? old.lowStock ?? 0,
    };
  });
}
