import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, test } from 'vitest';
import { addProduct, changeSettings, newCashier, newCompany, saleOf, stockOf, today } from './helpers.js';

let owner;
let product;
beforeEach(async () => {
  owner = await newCompany();
  product = await addProduct(owner);
});
const giveBack = (c, inv, qty, extra = {}) =>
  c.post(`/invoices/${inv.id}/returns`, {
    clientKey: randomUUID(),
    items: [{ itemId: inv.items[0].id, qty }],
    method: 'Cash',
    restock: true,
    ...extra,
  });
const sell = async (extra) => (await owner.post('/invoices', saleOf(product, extra))).body;

describe('returns', () => {
  test('refunds part of a paid sale and restocks it', async () => {
    const inv = await sell();
    const { status, body } = await giveBack(owner, inv, 1);
    expect(status).toBe(201);
    expect(body).toMatchObject({ total: 236, returned: 118, paid: 118, tendered: 382 });
    expect(body.items[0].returnedQty).toBe(1);
    expect(body.returns[0]).toMatchObject({ value: 118, refund: 118, items: [{ name: 'Tea', qty: 1 }] });
    expect(body.payments.map((p) => p.amount)).toEqual([236, -118]);
    expect(await stockOf(owner, product)).toBe(9);
    expect((await owner.get('/invoices?status=due')).body.count).toBe(0);
  });
  test('shares the bill discount and never refunds shipping', async () => {
    const inv = await sell({ discount: { type: 'amount', value: 50 }, shipping: 20, expectedTotal: 197 });
    const { body } = await giveBack(owner, inv, 2);
    expect(body.returned).toBe(177);
    expect(body.paid).toBe(20);
  });
  test('clears what is owed before giving money back', async () => {
    const { body: c } = await owner.post('/customers', { name: 'Nimal' });
    const inv = await sell({ customerId: c.id, payment: { method: 'Cash', amount: 200 } });
    const { body } = await giveBack(owner, inv, 1);
    expect(body.returns[0].refund).toBe(82);
    expect(body).toMatchObject({ returned: 118, paid: 118 });
    expect((await owner.get('/customers')).body[0]).toMatchObject({ billed: 118, due: 0 });
  });
  test('damaged goods are not restocked and count against profit', async () => {
    const inv = await sell();
    await giveBack(owner, inv, 1, { restock: false });
    expect(await stockOf(owner, product)).toBe(8);
    const { summary } = (await owner.get(`/reports?from=${today()}&to=${today()}`)).body;
    expect(summary).toMatchObject({ gross: 236, returns: 118, sales: 118, tax: 18, profit: -20 });
  });
  test('restocked goods leave the profit of what was kept', async () => {
    await giveBack(owner, await sell(), 1);
    const body = (await owner.get(`/reports?from=${today()}&to=${today()}`)).body;
    expect(body.summary.profit).toBe(40);
    expect(body.methods).toEqual([{ method: 'Cash', amount: 118, count: 2 }]);
  });
  test('cannot return more than was sold, twice over, or void afterwards', async () => {
    const inv = await sell();
    expect((await giveBack(owner, inv, 3)).status).toBe(409);
    const results = await Promise.all([giveBack(owner, inv, 2), giveBack(owner, inv, 2)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(owner, product)).toBe(10);
    expect((await owner.post(`/invoices/${inv.id}/void`)).status).toBe(409);
  });
  test('the same return sent twice counts once', async () => {
    const inv = await sell();
    const clientKey = randomUUID();
    await Promise.all([giveBack(owner, inv, 1, { clientKey }), giveBack(owner, inv, 1, { clientKey })]);
    expect((await owner.get(`/invoices/${inv.id}`)).body.returned).toBe(118);
  });
  test('cashiers need permission, and other companies have no access', async () => {
    const inv = await sell();
    const till = await newCashier(owner);
    expect((await giveBack(till, inv, 1)).status).toBe(403);
    await changeSettings(owner, { staffCanRefund: true });
    expect((await giveBack(till, inv, 1)).status).toBe(201);
    expect((await giveBack(await newCompany(), inv, 1)).status).toBe(404);
  });
});

describe('download of all records', () => {
  test('has everything for one company and no secrets', async () => {
    await sell();
    const { body } = await owner.get('/export');
    expect(body.invoices).toHaveLength(1);
    expect(body.invoice_items).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(/password/);
    expect((await (await newCompany()).get('/export')).body.products).toEqual([]);
    expect((await (await newCashier(owner)).get('/export')).status).toBe(403);
  });
});
