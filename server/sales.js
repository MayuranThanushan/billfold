import { computeTotals, currencyDecimals, grossPerLine, returnValue, round } from '../shared/totals.js';
import { HttpError, notFound } from './http.js';
import { settings as settingsSchema } from './schemas.js';

const DAY = 86_400_000;

export async function moveStock(q, { user, productId, delta, reason, note = '', invoiceId = null }) {
  const [row] = await q(
    'UPDATE products SET stock = stock + $3 WHERE id = $1 AND company_id = $2 RETURNING stock',
    [productId, user.company_id, delta],
  );
  if (!row) throw notFound('Product');
  await q(
    `INSERT INTO stock_moves (company_id, product_id, delta, balance, reason, note, invoice_id, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [user.company_id, productId, delta, row.stock, reason, note, invoiceId, user.id],
  );
  return row.stock;
}

// Locking the company row first makes sales for one company run one at a time,
// which keeps invoice numbers and stock checks correct.
const lockCompany = async (q, companyId) =>
  (await q('SELECT * FROM companies WHERE id = $1 FOR UPDATE', [companyId]))[0];

export async function createSale(q, user, input) {
  const company = await lockCompany(q, user.company_id);
  const settings = settingsSchema.parse(company.settings);

  // A retry after a dropped connection must not bill the customer twice.
  const [existing] = await q('SELECT id, number, total FROM invoices WHERE company_id = $1 AND client_key = $2', [
    company.id,
    input.clientKey,
  ]);
  if (existing) {
    // The first try did save, but the bill was edited before trying again.
    if (existing.total !== input.expectedTotal) {
      throw new HttpError(409, `This bill was already saved as ${existing.number}. Clear it and start a new one for the changes`);
    }
    return existing.id;
  }

  const ids = [...new Set(input.items.map((i) => i.productId).filter(Boolean))];
  const products = new Map(
    (
      await q(
        'SELECT * FROM products WHERE company_id = $1 AND id = ANY($2::uuid[]) AND NOT archived',
        [company.id, ids],
      )
    ).map((p) => [p.id, p]),
  );

  const lines = input.items.map((item) => {
    const p = item.productId ? products.get(item.productId) : null;
    if (item.productId && !p) throw new HttpError(409, `${item.name} is no longer in stock records`);
    return {
      productId: p?.id ?? null,
      name: p?.name ?? item.name,
      sku: p?.sku ?? null,
      unit: p?.unit ?? '',
      cost: p?.cost ?? 0,
      listPrice: p?.price,
      qty: item.qty,
      unitPrice: item.unitPrice,
      discountPct: item.discountPct,
      taxRate: p ? (p.tax_rate ?? settings.taxRate) : (item.taxRate ?? settings.taxRate),
    };
  });

  if (user.role !== 'owner' && !settings.staffCanDiscount) {
    const changed =
      input.discount.value > 0 || lines.some((l) => l.discountPct > 0 || l.unitPrice !== l.listPrice);
    if (changed) throw new HttpError(403, 'Only an owner can change prices, add one-off items or give discounts');
  }

  const decimals = currencyDecimals(settings.currency);
  const totals = computeTotals({
    lines,
    discount: input.discount,
    shipping: input.shipping,
    taxInclusive: settings.taxInclusive,
    decimals,
  });
  if (totals.total !== round(input.expectedTotal, decimals)) {
    throw new HttpError(409, 'Tax or currency settings changed while you were billing. Check the new total and try again');
  }

  const sold = new Map();
  for (const l of lines) {
    if (l.productId && products.get(l.productId).track_stock) {
      sold.set(l.productId, round((sold.get(l.productId) || 0) + l.qty, 6));
    }
  }
  if (!settings.allowNegativeStock) {
    for (const [id, qty] of sold) {
      const p = products.get(id);
      if (qty > p.stock) throw new HttpError(409, `Only ${p.stock} ${p.unit} of ${p.name} left in stock`);
    }
  }

  let customer = null;
  if (input.customerId) {
    [customer] = await q(
      'SELECT name, phone, email, address, tax_no FROM customers WHERE id = $1 AND company_id = $2',
      [input.customerId, company.id],
    );
    if (!customer) throw notFound('Customer');
  }

  const tendered = round(input.payment?.amount ?? 0, decimals);
  const paid = Math.min(tendered, totals.total);
  const isDue = paid < totals.total;
  if (isDue && !customer) throw new HttpError(400, 'Choose a customer to sell on credit');

  const { number, next } = await freeNumber(q, company, settings);
  await q('UPDATE companies SET next_invoice = $2 WHERE id = $1', [company.id, next]);

  const [{ id }] = await q(
    `INSERT INTO invoices (company_id, number, client_key, customer_id, customer, currency, decimals,
        tax_label, tax_inclusive, tax_lines, subtotal, discount, discount_pct, tax, shipping, total,
        paid, tendered, due_at, note, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
    [
      company.id, number, input.clientKey, input.customerId, customer && JSON.stringify(customer),
      settings.currency, decimals, settings.taxLabel, settings.taxInclusive,
      JSON.stringify(totals.taxLines), totals.subtotal, totals.discount,
      input.discount.type === 'percent' && input.discount.value ? input.discount.value : null,
      totals.tax, totals.shipping, totals.total, paid, tendered,
      isDue ? new Date(Date.now() + settings.dueDays * DAY) : null, input.note, user.id,
    ],
  );
  for (const [i, l] of lines.entries()) {
    await q(
      `INSERT INTO invoice_items (invoice_id, position, product_id, name, sku, unit, qty, unit_price,
          cost, discount_pct, tax_rate, total, revenue)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, i, l.productId, l.name, l.sku, l.unit, l.qty, l.unitPrice, l.cost, l.discountPct,
        l.taxRate, totals.lines[i].total, totals.lines[i].revenue],
    );
  }
  if (paid > 0) await addPayment(q, user, id, input.payment.method, paid);
  for (const [productId, qty] of sold) {
    await moveStock(q, { user, productId, delta: -qty, reason: 'sale', note: number, invoiceId: id });
  }
  return id;
}

// Skips numbers already used, e.g. after an owner moves the counter back.
async function freeNumber(q, company, { invoicePrefix, invoiceDigits }) {
  for (let n = company.next_invoice; ; n++) {
    const number = invoicePrefix + String(n).padStart(invoiceDigits, '0');
    const taken = await q('SELECT 1 FROM invoices WHERE company_id = $1 AND number = $2', [company.id, number]);
    if (!taken.length) return { number, next: n + 1 };
  }
}

const addPayment = (q, user, invoiceId, method, amount) =>
  q('INSERT INTO payments (company_id, invoice_id, method, amount, user_id) VALUES ($1,$2,$3,$4,$5)', [
    user.company_id, invoiceId, method, amount, user.id,
  ]);

async function lockInvoice(q, user, id) {
  const [invoice] = await q('SELECT * FROM invoices WHERE id = $1 AND company_id = $2 FOR UPDATE', [
    id,
    user.company_id,
  ]);
  if (!invoice) throw notFound('Invoice');
  if (invoice.status === 'void') throw new HttpError(409, 'This invoice has been voided');
  return invoice;
}

export async function recordPayment(q, user, id, { method, amount }) {
  const invoice = await lockInvoice(q, user, id);
  const due = round(invoice.total - invoice.returned - invoice.paid, invoice.decimals);
  const value = round(amount, invoice.decimals);
  if (value <= 0) throw new HttpError(400, 'Enter an amount');
  if (value > due) throw new HttpError(400, 'That is more than the balance due');
  await addPayment(q, user, id, method, value);
  await q('UPDATE invoices SET paid = paid + $2, tendered = tendered + $2 WHERE id = $1', [id, value]);
}

export async function voidInvoice(q, user, id) {
  await lockCompany(q, user.company_id);
  const { number, returned } = await lockInvoice(q, user, id);
  if (returned > 0) {
    throw new HttpError(409, 'Items have already been returned. Return the rest instead of voiding');
  }
  await q("UPDATE invoices SET status = 'void' WHERE id = $1", [id]);
  // Reverse what was actually taken, whatever the product settings are now.
  const moves = await q(
    "SELECT product_id, -delta AS qty FROM stock_moves WHERE invoice_id = $1 AND reason = 'sale'",
    [id],
  );
  for (const m of moves) {
    await moveStock(q, { user, productId: m.product_id, delta: m.qty, reason: 'void', note: number, invoiceId: id });
  }
}

export const readItems = async (q, invoice) => {
  const items = await q(
    `SELECT t.id, t.product_id AS "productId", t.name, t.sku, t.unit, t.qty, t.unit_price AS "unitPrice",
            t.discount_pct AS "discountPct", t.tax_rate AS "taxRate", t.total, t.revenue,
            coalesce((SELECT sum(r.qty) FROM return_items r WHERE r.item_id = t.id), 0) AS "returnedQty"
       FROM invoice_items t WHERE t.invoice_id = $1 ORDER BY t.position`,
    [invoice.id],
  );
  const gross = grossPerLine(items, round(invoice.total - invoice.shipping, invoice.decimals), invoice.decimals);
  return items.map((item, i) => ({ ...item, gross: gross[i] }));
};

export async function createReturn(q, user, id, input) {
  const company = await lockCompany(q, user.company_id);
  const { staffCanRefund } = settingsSchema.parse(company.settings);
  if (user.role !== 'owner' && !staffCanRefund) throw new HttpError(403, 'Only an owner can take returns');

  const [existing] = await q('SELECT id FROM returns WHERE company_id = $1 AND client_key = $2', [
    company.id,
    input.clientKey,
  ]);
  if (existing) return;

  const invoice = await lockInvoice(q, user, id);
  const { decimals } = invoice;
  const items = new Map((await readItems(q, invoice)).map((i) => [i.id, i]));
  const lines = input.items.map(({ itemId, qty }) => {
    const item = items.get(itemId);
    if (!item) throw notFound('Item');
    const left = round(item.qty - item.returnedQty, 6);
    if (qty > left) throw new HttpError(409, `Only ${left} of ${item.name} can still be returned`);
    const valueOf = (total) => returnValue(total, item.qty, item.returnedQty, qty, decimals);
    return { item, qty, value: valueOf(item.gross), revenue: valueOf(item.revenue) };
  });
  const sum = (key) => round(lines.reduce((a, l) => a + l[key], 0), decimals);
  const value = sum('value');

  // A return first clears what the customer still owes; only the rest is money back.
  const due = round(invoice.total - invoice.returned - invoice.paid, decimals);
  const refund = Math.max(0, round(value - due, decimals));

  const [{ id: returnId }] = await q(
    `INSERT INTO returns (company_id, invoice_id, client_key, value, revenue, refund, method, restocked, note, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [company.id, id, input.clientKey, value, sum('revenue'), refund, refund > 0 ? input.method : null, input.restock, input.note, user.id],
  );
  for (const { item, qty, value: lineValue, revenue } of lines) {
    await q('INSERT INTO return_items (return_id, item_id, qty, value, revenue) VALUES ($1,$2,$3,$4,$5)', [
      returnId, item.id, qty, lineValue, revenue,
    ]);
  }
  if (refund > 0) await addPayment(q, user, id, input.method, -refund);
  await q(
    'UPDATE invoices SET returned = returned + $2, paid = paid - $3, tendered = tendered - $3 WHERE id = $1',
    [id, value, refund],
  );
  if (!input.restock) return;

  // Put back only products whose stock this sale actually reduced.
  const counted = new Set(
    (await q("SELECT DISTINCT product_id FROM stock_moves WHERE invoice_id = $1 AND reason = 'sale'", [id])).map(
      (m) => m.product_id,
    ),
  );
  for (const { item, qty } of lines) {
    if (counted.has(item.productId)) {
      await moveStock(q, { user, productId: item.productId, delta: qty, reason: 'return', note: invoice.number, invoiceId: id });
    }
  }
}
