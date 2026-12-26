import { beforeEach, describe, expect, test } from 'vitest';
import { addProduct, changeSettings, db, newCompany, saleOf, stockOf, today } from './helpers.js';

let owner;
beforeEach(async () => {
  owner = await newCompany();
});

describe('sales', () => {
  test('records totals, change and stock', async () => {
    const id = await addProduct(owner);
    const { status, body } = await owner.post('/invoices', saleOf(id));
    expect(status).toBe(201);
    expect(body).toMatchObject({ number: 'INV-00001', subtotal: 200, tax: 36, total: 236, paid: 236, tendered: 500, currency: 'LKR' });
    expect(await stockOf(owner, id)).toBe(8);
    expect((await owner.post('/invoices', saleOf(id))).body.number).toBe('INV-00002');
  });
  test('the same sale sent twice is billed once', async () => {
    const id = await addProduct(owner);
    const sale = saleOf(id);
    const [a, b] = await Promise.all([owner.post('/invoices', sale), owner.post('/invoices', sale)]);
    expect(a.body.id).toBe(b.body.id);
    expect(await stockOf(owner, id)).toBe(8);
  });
  test('a saved bill that was edited before a retry is not silently dropped', async () => {
    const id = await addProduct(owner);
    const sale = saleOf(id);
    await owner.post('/invoices', sale);
    const items = [{ ...sale.items[0], qty: 3 }];
    const res = await owner.post('/invoices', { ...sale, items, expectedTotal: 354 });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already saved as INV-00001/);
  });
  test('simultaneous sales cannot oversell or share a number', async () => {
    const id = await addProduct(owner, { stock: 5 });
    const results = await Promise.all([1, 2, 3, 4].map(() => owner.post('/invoices', saleOf(id))));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(2);
    expect(new Set(ok.map((r) => r.body.number)).size).toBe(2);
    expect(results.find((r) => r.status === 409).body.error).toMatch(/left in stock/);
    expect(await stockOf(owner, id)).toBe(1);
  });
  test('the same product on two lines counts together', async () => {
    const id = await addProduct(owner, { stock: 3 });
    const items = [1, 2].map(() => ({ productId: id, name: 'Tea', qty: 2, unitPrice: 100 }));
    expect((await owner.post('/invoices', saleOf(id, { items, expectedTotal: 472 }))).status).toBe(409);
  });
  test('refuses a total that differs from the screen', async () => {
    const id = await addProduct(owner);
    expect((await owner.post('/invoices', saleOf(id, { expectedTotal: 1 }))).status).toBe(409);
    expect(await stockOf(owner, id)).toBe(10);
  });
  test('credit needs a customer, then is paid off', async () => {
    const id = await addProduct(owner);
    const credit = saleOf(id, { payment: { method: 'Cash', amount: 100 } });
    expect((await owner.post('/invoices', credit)).status).toBe(400);
    const { body: c } = await owner.post('/customers', { name: 'Nimal' });
    const { body: inv } = await owner.post('/invoices', { ...credit, customerId: c.id });
    expect(inv.dueAt).toBeTruthy();
    expect((await owner.get('/customers')).body[0]).toMatchObject({ billed: 236, due: 136 });
    expect((await owner.get('/invoices?status=due&q=nim')).body.count).toBe(1);
    expect((await owner.post(`/invoices/${inv.id}/payments`, { method: 'Card', amount: 137 })).status).toBe(400);
    const paid = await owner.post(`/invoices/${inv.id}/payments`, { method: 'Card', amount: 136 });
    expect(paid.body).toMatchObject({ paid: 236, total: 236 });
    expect((await owner.get('/invoices?status=due')).body.count).toBe(0);
  });
  test('voiding restores stock once', async () => {
    const id = await addProduct(owner);
    const { body } = await owner.post('/invoices', saleOf(id));
    expect((await owner.post(`/invoices/${body.id}/void`)).body.status).toBe('void');
    expect((await owner.post(`/invoices/${body.id}/void`)).status).toBe(409);
    expect(await stockOf(owner, id)).toBe(10);
  });
  test('moving the counter back skips used numbers', async () => {
    const id = await addProduct(owner);
    await owner.post('/invoices', saleOf(id));
    const { company } = (await owner.get('/session')).body;
    await owner.put('/settings', { name: 'Shop', nextInvoice: 1, settings: company.settings });
    expect((await owner.post('/invoices', saleOf(id))).body.number).toBe('INV-00002');
  });
});

describe('stock', () => {
  test('keeps a history of every change', async () => {
    const id = await addProduct(owner);
    await owner.post(`/products/${id}/moves`, { delta: -1, reason: 'damage', note: 'Torn' });
    await owner.post('/invoices', saleOf(id));
    const { body } = await owner.get(`/products/${id}/moves`);
    expect(body.map((m) => [m.reason, m.delta, m.balance])).toEqual([['sale', -2, 7], ['damage', -1, 9], ['opening', 10, 10]]);
  });
  test('import adds new rows, updates matches, and is all or nothing', async () => {
    const id = await addProduct(owner);
    const rows = [{ name: 'Tea 2', barcode: '4791', price: 120, stock: 25 }, { name: 'Salt', price: 80, stock: 3 }];
    expect((await owner.post('/products/import', { rows })).body).toEqual({ added: 1, updated: 1 });
    expect(await stockOf(owner, id)).toBe(25);
    const bad = await owner.post('/products/import', { rows: [{ name: 'Ok', price: 1 }, { name: '', price: 1 }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/Row 2/);
    expect((await owner.get('/products')).body).toHaveLength(2);
  });
  test('duplicate barcodes are refused until the old product is removed', async () => {
    const id = await addProduct(owner);
    const again = { name: 'Copy', barcode: '4791', price: 1 };
    expect((await owner.post('/products', again)).body.error).toMatch(/barcode/);
    await owner.del(`/products/${id}`);
    expect((await owner.post('/products', again)).status).toBe(201);
  });
});

describe('settings and reports', () => {
  test('currency can change without altering old invoices', async () => {
    const id = await addProduct(owner);
    const { body: old } = await owner.post('/invoices', saleOf(id));
    expect((await changeSettings(owner, { currency: 'JPY', taxRate: 10, taxLabel: 'Tax' })).status).toBe(200);
    const { body: next } = await owner.post('/invoices', saleOf(id, { expectedTotal: 220 }));
    expect(next).toMatchObject({ currency: 'JPY', decimals: 0, total: 220 });
    expect((await owner.get(`/invoices/${old.id}`)).body).toMatchObject({ currency: 'LKR', taxLabel: 'VAT', total: 236 });
    expect((await changeSettings(owner, { currency: 'rupees' })).status).toBe(400);
  });
  test('reports sales, profit and payments, leaving out voided invoices', async () => {
    const id = await addProduct(owner);
    await owner.post('/invoices', saleOf(id));
    const { body: gone } = await owner.post('/invoices', saleOf(id));
    await owner.post(`/invoices/${gone.id}/void`);
    const { body } = await owner.get(`/reports?from=${today()}&to=${today()}`);
    expect(body.summary).toMatchObject({ count: 1, sales: 236, tax: 36, due: 0, profit: 80 });
    expect(body.daily).toEqual([{ day: today(), sales: 236, count: 1 }]);
    expect(body.methods).toEqual([{ method: 'Cash', amount: 236, count: 1 }]);
    expect(body.products[0]).toMatchObject({ name: 'Tea', qty: 2, revenue: 200, profit: 80 });
    expect(body.stock).toEqual({ value: 480, low: 0 });
  });
  test('report days follow the company time zone', async () => {
    const id = await addProduct(owner);
    await changeSettings(owner, { timezone: 'Asia/Colombo' });
    const { body: inv } = await owner.post('/invoices', saleOf(id));
    await db.query("UPDATE invoices SET created_at = '2026-01-01T20:00:00Z' WHERE id = $1", [inv.id]);
    const sales = async (d) => (await owner.get(`/reports?from=${d}&to=${d}`)).body.summary.sales;
    expect([await sales('2026-01-01'), await sales('2026-01-02')]).toEqual([0, 236]);
  });
});
