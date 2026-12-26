import request from 'supertest';
import { beforeEach, describe, expect, test } from 'vitest';
import { addProduct, app, changeSettings, client, newCashier, newCompany, saleOf, today } from './helpers.js';

let owner;
beforeEach(async () => {
  owner = await newCompany();
});

describe('accounts', () => {
  test('needs a session, the request header and the right password', async () => {
    expect((await client().get('/products')).status).toBe(401);
    expect((await request(app).post('/api/login').send({})).status).toBe(403);
    expect((await client().post('/login', { email: owner.email, password: 'wrong' })).status).toBe(401);
    expect((await client().post('/login', { email: owner.email.toUpperCase(), password: 'password1' })).status).toBe(200);
  });
  test('duplicate email is refused', async () => {
    const res = await client().post('/signup', { company: 'X', name: 'Y', email: owner.email, password: 'password1' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already has an account/);
  });
  test('logout and deactivation end access', async () => {
    const till = await newCashier(owner);
    expect((await till.get('/products')).status).toBe(200);
    await owner.put(`/users/${till.id}`, { name: 'Till', role: 'cashier', active: false });
    expect((await till.get('/products')).status).toBe(401);
    await owner.post('/logout');
    expect((await owner.get('/products')).status).toBe(401);
  });
  test('an owner cannot lock themselves out', async () => {
    const { user } = (await owner.get('/session')).body;
    expect((await owner.put(`/users/${user.id}`, { name: 'O', role: 'cashier', active: true })).status).toBe(400);
  });
});

describe('separation between companies', () => {
  test("one company cannot read or change another's records", async () => {
    const id = await addProduct(owner);
    const { body: inv } = await owner.post('/invoices', saleOf(id));
    const other = await newCompany();
    expect((await other.get('/products')).body).toEqual([]);
    expect((await other.get('/invoices')).body.count).toBe(0);
    expect((await other.get(`/invoices/${inv.id}`)).status).toBe(404);
    expect((await other.post(`/invoices/${inv.id}/void`)).status).toBe(404);
    expect((await other.del(`/products/${id}`)).status).toBe(404);
    expect((await other.post(`/products/${id}/moves`, { delta: 5, reason: 'count' })).status).toBe(404);
    expect((await other.get(`/products/${id}/moves`)).body).toEqual([]);
    expect((await other.post('/invoices', saleOf(id))).status).toBe(409);
    expect(await addProduct(other)).toBeTruthy(); // same barcode is fine elsewhere
  });
});

describe('cashier limits', () => {
  test('cannot see costs or use owner features', async () => {
    const id = await addProduct(owner);
    const till = await newCashier(owner);
    expect((await till.get('/products')).body[0]).not.toHaveProperty('cost');
    for (const path of ['/users', `/reports?from=${today()}&to=${today()}`, `/products/${id}/moves`]) {
      expect((await till.get(path)).status).toBe(403);
    }
    expect((await till.del(`/products/${id}`)).status).toBe(403);
    expect((await changeSettings(till, {})).status).toBe(403);
  });
  test('price changes follow the owner setting', async () => {
    const id = await addProduct(owner);
    const till = await newCashier(owner);
    const cheap = () => saleOf(id, { items: [{ productId: id, name: 'Tea', qty: 1, unitPrice: 50 }], expectedTotal: 59 });
    expect((await till.post('/invoices', cheap())).status).toBe(201);
    expect((await changeSettings(owner, { staffCanDiscount: false })).status).toBe(200);
    expect((await till.post('/invoices', cheap())).status).toBe(403);
    expect((await till.post('/invoices', saleOf(id))).status).toBe(201);
  });
});
