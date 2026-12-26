import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect } from 'vitest';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

// Set TEST_DATABASE_URL to run the same tests against a real Postgres.
export let db;
export let app;
beforeAll(async () => {
  db = await openDb({ url: process.env.TEST_DATABASE_URL });
  app = createApp(db, { limitLogins: false });
}, 60_000);
afterAll(() => db.close());

export const today = () => new Date().toISOString().slice(0, 10);

export function client() {
  const agent = request.agent(app);
  const send = (method) => async (path, body) =>
    agent[method](`/api${path}`).set('x-billfold', '1').send(body);
  return { get: (path) => agent.get(`/api${path}`), post: send('post'), put: send('put'), del: send('delete') };
}

export async function newCompany() {
  const c = client();
  const email = `${randomUUID()}@example.com`;
  const res = await c.post('/signup', { company: 'Shop', name: 'Owner', email, password: 'password1', timezone: 'UTC' });
  expect(res.status).toBe(201);
  return { ...c, email };
}
export async function newCashier(owner) {
  const email = `${randomUUID()}@example.com`;
  const { body } = await owner.post('/users', { name: 'Till', email, password: 'password1', role: 'cashier' });
  const c = client();
  await c.post('/login', { email, password: 'password1' });
  return { ...c, id: body.id };
}
export const addProduct = async (c, extra = {}) =>
  (await c.post('/products', { name: 'Tea', barcode: '4791', price: 100, cost: 60, stock: 10, ...extra })).body.id;
export const saleOf = (productId, extra = {}) => ({
  clientKey: randomUUID(),
  items: [{ productId, name: 'Tea', qty: 2, unitPrice: 100 }],
  payment: { method: 'Cash', amount: 500 },
  expectedTotal: 236,
  ...extra,
});
export const stockOf = async (c, id) => (await c.get('/products')).body.find((p) => p.id === id).stock;
export const changeSettings = async (c, patch) => {
  const { company } = (await c.get('/session')).body;
  return c.put('/settings', {
    name: company.name,
    nextInvoice: company.nextInvoice,
    settings: { ...company.settings, ...patch },
  });
};
