import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { currencyDecimals } from '../shared/totals.js';
import { endSession, findSessionUser, hashPassword, startSession, verifyPassword } from './auth.js';
import { HttpError, errorHandler, notFound } from './http.js';
import { salesReport } from './reports.js';
import { exportCompany } from './export.js';
import { createReturn, createSale, moveStock, readItems, recordPayment, voidInvoice } from './sales.js';
import * as schema from './schemas.js';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const PAGE = 50;

export function createApp(db, { trustProxy = 0, allowSignup = true, limitLogins = true } = {}) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        // Would break self-hosting over plain http on a shop network.
        directives: { upgradeInsecureRequests: null, imgSrc: ["'self'", 'data:', 'blob:'] },
      },
    }),
  );
  app.use('/api', api(db, { allowSignup, limitLogins }));
  if (existsSync(DIST)) {
    app.use(express.static(DIST, { index: false }));
    app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: DIST }));
  }
  app.use(errorHandler);
  return app;
}

function api(db, { allowSignup, limitLogins }) {
  const r = express.Router();
  const { query: q, tx } = db;

  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Other sites cannot set a custom header without CORS, which is never
    // enabled here, so this blocks cross-site request forgery.
    if (req.method !== 'GET' && !req.get('x-billfold')) throw new HttpError(403, 'Request blocked');
    next();
  });
  r.use(express.json({ limit: '2mb' }));

  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    skip: () => !limitLogins,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Wait 15 minutes and try again' },
  });

  // ---- Public ----
  r.get('/health', async (req, res) => {
    await q('SELECT 1');
    res.json({ ok: true });
  });
  r.get('/config', (req, res) => res.json({ allowSignup }));

  r.post('/signup', limiter, async (req, res) => {
    if (!allowSignup) throw new HttpError(403, 'New accounts are turned off on this server');
    const body = schema.signup.parse(req.body);
    const hash = await hashPassword(body.password);
    const settings = schema.settings.parse(body.timezone ? { timezone: body.timezone } : {});
    await tx(async (q) => {
      const [company] = await q('INSERT INTO companies (name, settings) VALUES ($1, $2) RETURNING id', [
        body.company,
        JSON.stringify(settings),
      ]);
      const [user] = await q(
        "INSERT INTO users (company_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,'owner') RETURNING id",
        [company.id, body.name, body.email, hash],
      );
      await startSession(q, req, res, user.id);
    });
    res.status(201).json({ ok: true });
  });

  const decoy = hashPassword('not a real password');
  r.post('/login', limiter, async (req, res) => {
    const body = schema.login.parse(req.body);
    const [user] = await q('SELECT id, password_hash, active FROM users WHERE email = $1', [body.email]);
    // Always do the hash so response time does not reveal which emails exist.
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await decoy));
    if (!user || !ok || !user.active) throw new HttpError(401, 'Wrong email or password');
    await startSession(q, req, res, user.id);
    res.json({ ok: true });
  });

  r.post('/logout', async (req, res) => {
    await endSession(q, req, res);
    res.json({ ok: true });
  });

  // ---- Signed in ----
  r.use(async (req, res, next) => {
    req.user = await findSessionUser(q, req);
    if (!req.user) throw new HttpError(401, 'Please sign in');
    next();
  });
  const ownerOnly = (req, res, next) => {
    if (req.user.role !== 'owner') throw new HttpError(403, 'Only an owner can do this');
    next();
  };

  r.get('/session', async (req, res) => {
    const [company] = await q('SELECT * FROM companies WHERE id = $1', [req.user.company_id]);
    const settings = schema.settings.parse(company.settings);
    const { id, name, email, role } = req.user;
    res.json({
      user: { id, name, email, role },
      company: {
        id: company.id,
        name: company.name,
        nextInvoice: company.next_invoice,
        decimals: currencyDecimals(settings.currency),
        settings,
      },
    });
  });

  r.put('/password', limiter, async (req, res) => {
    const body = schema.passwordChange.parse(req.body);
    const [{ password_hash }] = await q('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!(await verifyPassword(body.current, password_hash))) {
      throw new HttpError(400, 'Your current password is not correct');
    }
    const hash = await hashPassword(body.next);
    await tx(async (q) => {
      await q('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, hash]);
      await q('DELETE FROM sessions WHERE user_id = $1', [req.user.id]);
      await startSession(q, req, res, req.user.id);
    });
    res.json({ ok: true });
  });

  r.put('/settings', ownerOnly, async (req, res) => {
    const body = schema.settingsUpdate.parse(req.body);
    await q('UPDATE companies SET name = $2, next_invoice = $3, settings = $4 WHERE id = $1', [
      req.user.company_id,
      body.name,
      body.nextInvoice,
      JSON.stringify(body.settings),
    ]);
    res.json({ ok: true });
  });

  // ---- Staff ----
  r.get('/users', ownerOnly, async (req, res) => {
    res.json(
      await q('SELECT id, name, email, role, active FROM users WHERE company_id = $1 ORDER BY created_at', [
        req.user.company_id,
      ]),
    );
  });
  r.post('/users', ownerOnly, async (req, res) => {
    const body = schema.userCreate.parse(req.body);
    const [user] = await q(
      `INSERT INTO users (company_id, name, email, password_hash, role)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [req.user.company_id, body.name, body.email, await hashPassword(body.password), body.role],
    );
    res.status(201).json(user);
  });
  r.put('/users/:id', ownerOnly, async (req, res) => {
    const body = schema.userUpdate.parse(req.body);
    // Nobody can demote themselves, so a company always keeps one owner.
    if (req.params.id === req.user.id && (body.role !== 'owner' || !body.active)) {
      throw new HttpError(400, 'You cannot remove your own owner access');
    }
    const hash = body.password ? await hashPassword(body.password) : null;
    await tx(async (q) => {
      const [user] = await q(
        `UPDATE users SET name = $3, role = $4, active = $5, password_hash = coalesce($6, password_hash)
          WHERE id = $1 AND company_id = $2 RETURNING id`,
        [req.params.id, req.user.company_id, body.name, body.role, body.active, hash],
      );
      if (!user) throw notFound('User');
      if ((hash || !body.active) && user.id !== req.user.id) {
        await q('DELETE FROM sessions WHERE user_id = $1', [user.id]);
      }
    });
    res.json({ ok: true });
  });

  // ---- Products ----
  r.get('/products', async (req, res) => {
    const rows = await q('SELECT * FROM products WHERE company_id = $1 AND NOT archived ORDER BY lower(name)', [
      req.user.company_id,
    ]);
    const isOwner = req.user.role === 'owner';
    res.json(
      rows.map((p) => ({
        id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, category: p.category, unit: p.unit,
        price: p.price, taxRate: p.tax_rate, trackStock: p.track_stock, stock: p.stock, lowStock: p.low_stock,
        ...(isOwner && { cost: p.cost }),
      })),
    );
  });

  const insertProduct = async (q, user, p) => {
    const [{ id }] = await q(
      `INSERT INTO products (company_id, name, sku, barcode, category, unit, price, cost, tax_rate, track_stock, low_stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [user.company_id, p.name, p.sku, p.barcode, p.category, p.unit, p.price, p.cost, p.taxRate, p.trackStock, p.lowStock],
    );
    if (p.trackStock && p.stock) await moveStock(q, { user, productId: id, delta: p.stock, reason: 'opening' });
    return id;
  };
  const updateProduct = async (q, user, id, p) => {
    const [row] = await q(
      `UPDATE products SET name=$3, sku=$4, barcode=$5, category=$6, unit=$7, price=$8, cost=$9,
              tax_rate=$10, track_stock=$11, low_stock=$12
        WHERE id = $1 AND company_id = $2 AND NOT archived RETURNING stock`,
      [id, user.company_id, p.name, p.sku, p.barcode, p.category, p.unit, p.price, p.cost, p.taxRate, p.trackStock, p.lowStock],
    );
    if (!row) throw notFound('Product');
    return row;
  };

  r.post('/products', ownerOnly, async (req, res) => {
    const body = schema.product.parse(req.body);
    const id = await tx((q) => insertProduct(q, req.user, body));
    res.status(201).json({ id });
  });
  r.post('/products/import', ownerOnly, async (req, res) => {
    const { rows } = schema.productImport.parse(req.body);
    const result = { added: 0, updated: 0 };
    await tx(async (q) => {
      for (const p of rows) {
        const [match] = await q(
          `SELECT id, stock FROM products WHERE company_id = $1 AND NOT archived
              AND (barcode = $2 OR sku = $3) ORDER BY (barcode = $2) DESC NULLS LAST LIMIT 1`,
          [req.user.company_id, p.barcode, p.sku],
        );
        if (match) {
          await updateProduct(q, req.user, match.id, p);
          const delta = p.stock === undefined ? 0 : p.stock - match.stock;
          if (p.trackStock && delta) {
            await moveStock(q, { user: req.user, productId: match.id, delta, reason: 'count', note: 'CSV import' });
          }
          result.updated++;
        } else {
          await insertProduct(q, req.user, p);
          result.added++;
        }
      }
    });
    res.json(result);
  });
  r.put('/products/:id', ownerOnly, async (req, res) => {
    await updateProduct(q, req.user, req.params.id, schema.product.parse(req.body));
    res.json({ ok: true });
  });
  r.delete('/products/:id', ownerOnly, async (req, res) => {
    const [row] = await q(
      'UPDATE products SET archived = true WHERE id = $1 AND company_id = $2 RETURNING id',
      [req.params.id, req.user.company_id],
    );
    if (!row) throw notFound('Product');
    res.json({ ok: true });
  });
  r.get('/products/:id/moves', ownerOnly, async (req, res) => {
    res.json(
      await q(
        `SELECT m.id, m.delta, m.balance, m.reason, m.note, m.created_at AS "createdAt", u.name AS "user"
           FROM stock_moves m LEFT JOIN users u ON u.id = m.user_id
          WHERE m.product_id = $1 AND m.company_id = $2 ORDER BY m.id DESC LIMIT 100`,
        [req.params.id, req.user.company_id],
      ),
    );
  });
  r.post('/products/:id/moves', ownerOnly, async (req, res) => {
    const body = schema.stockMove.parse(req.body);
    const stock = await tx((q) => moveStock(q, { user: req.user, productId: req.params.id, ...body }));
    res.status(201).json({ stock });
  });

  // ---- Customers ----
  r.get('/customers', async (req, res) => {
    res.json(
      await q(
        `SELECT c.id, c.name, c.phone, c.email, c.address, c.tax_no AS "taxNo",
                coalesce(sum(i.total - i.returned), 0) AS billed, coalesce(sum(i.total - i.returned - i.paid), 0) AS due, count(i.id) AS invoices
           FROM customers c
           LEFT JOIN invoices i ON i.customer_id = c.id AND i.status = 'active'
                AND i.currency = (SELECT coalesce(settings->>'currency', 'LKR') FROM companies WHERE id = $1)
          WHERE c.company_id = $1 AND NOT c.archived GROUP BY c.id ORDER BY lower(c.name)`,
        [req.user.company_id],
      ),
    );
  });
  r.post('/customers', async (req, res) => {
    const c = schema.customer.parse(req.body);
    const [row] = await q(
      `INSERT INTO customers (company_id, name, phone, email, address, tax_no)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.user.company_id, c.name, c.phone, c.email, c.address, c.taxNo],
    );
    res.status(201).json(row);
  });
  r.put('/customers/:id', async (req, res) => {
    const c = schema.customer.parse(req.body);
    const [row] = await q(
      `UPDATE customers SET name=$3, phone=$4, email=$5, address=$6, tax_no=$7
        WHERE id = $1 AND company_id = $2 RETURNING id`,
      [req.params.id, req.user.company_id, c.name, c.phone, c.email, c.address, c.taxNo],
    );
    if (!row) throw notFound('Customer');
    res.json({ ok: true });
  });
  r.delete('/customers/:id', ownerOnly, async (req, res) => {
    const [row] = await q(
      'UPDATE customers SET archived = true WHERE id = $1 AND company_id = $2 RETURNING id',
      [req.params.id, req.user.company_id],
    );
    if (!row) throw notFound('Customer');
    res.json({ ok: true });
  });

  // ---- Invoices ----
  const invoiceFields = `i.id, i.number, i.status, i.customer, i.currency, i.decimals, i.total, i.returned, i.paid,
    i.due_at AS "dueAt", i.created_at AS "createdAt"`;

  r.get('/invoices', async (req, res) => {
    const f = schema.invoiceQuery.parse(req.query);
    const params = [req.user.company_id, f.q, f.customerId ?? null];
    const status = {
      all: 'true',
      paid: "i.status = 'active' AND i.paid >= i.total - i.returned",
      due: "i.status = 'active' AND i.paid < i.total - i.returned",
      void: "i.status = 'void'",
    }[f.status];
    const where = `i.company_id = $1 AND ${status}
      AND ($3::uuid IS NULL OR i.customer_id = $3::uuid)
      AND ($2::text = '' OR strpos(lower(i.number), lower($2::text)) > 0
           OR strpos(lower(coalesce(i.customer->>'name', '')), lower($2::text)) > 0
           OR strpos(coalesce(i.customer->>'phone', ''), $2::text) > 0)`;
    const rows = await q(
      `SELECT ${invoiceFields} FROM invoices i WHERE ${where}
        ORDER BY i.created_at DESC, i.id LIMIT ${PAGE} OFFSET ${f.offset}`,
      params,
    );
    const [{ count }] = await q(`SELECT count(*) AS count FROM invoices i WHERE ${where}`, params);
    res.json({ rows, count });
  });

  const readInvoice = async (user, id) => {
    const [invoice] = await q(
      `SELECT ${invoiceFields}, i.tax_label AS "taxLabel", i.tax_inclusive AS "taxInclusive",
              i.tax_lines AS "taxLines", i.subtotal, i.discount, i.discount_pct AS "discountPct",
              i.tax, i.shipping, i.tendered, i.note, u.name AS cashier
         FROM invoices i LEFT JOIN users u ON u.id = i.user_id WHERE i.id = $1 AND i.company_id = $2`,
      [id, user.company_id],
    );
    if (!invoice) throw notFound('Invoice');
    invoice.items = (await readItems(q, invoice)).map(({ revenue, productId, ...item }) => item);
    invoice.returns = await q(
      `SELECT r.id, r.value, r.refund, r.method, r.restocked, r.note, r.created_at AS "createdAt", u.name AS "user",
              (SELECT json_agg(json_build_object('name', t.name, 'qty', x.qty) ORDER BY t.position)
                 FROM return_items x JOIN invoice_items t ON t.id = x.item_id WHERE x.return_id = r.id) AS items
         FROM returns r LEFT JOIN users u ON u.id = r.user_id WHERE r.invoice_id = $1 ORDER BY r.created_at`,
      [id],
    );
    invoice.payments = await q(
      `SELECT p.id, p.method, p.amount, p.created_at AS "createdAt", u.name AS "user"
         FROM payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.invoice_id = $1 ORDER BY p.created_at`,
      [id],
    );
    return invoice;
  };

  r.get('/invoices/:id', async (req, res) => res.json(await readInvoice(req.user, req.params.id)));
  r.post('/invoices', async (req, res) => {
    const body = schema.sale.parse(req.body);
    const id = await tx((q) => createSale(q, req.user, body));
    res.status(201).json(await readInvoice(req.user, id));
  });
  r.post('/invoices/:id/payments', async (req, res) => {
    const body = schema.payment.parse(req.body);
    await tx((q) => recordPayment(q, req.user, req.params.id, body));
    res.status(201).json(await readInvoice(req.user, req.params.id));
  });
  r.post('/invoices/:id/returns', async (req, res) => {
    const body = schema.returned.parse(req.body);
    await tx((q) => createReturn(q, req.user, req.params.id, body));
    res.status(201).json(await readInvoice(req.user, req.params.id));
  });
  r.post('/invoices/:id/void', ownerOnly, async (req, res) => {
    await tx((q) => voidInvoice(q, req.user, req.params.id));
    res.json(await readInvoice(req.user, req.params.id));
  });

  r.get('/reports', ownerOnly, async (req, res) => {
    res.json(await salesReport(q, req.user.company_id, schema.range.parse(req.query)));
  });

  r.get('/export', ownerOnly, async (req, res) => {
    res.json(await exportCompany(q, req.user.company_id));
  });

  r.use(() => {
    throw new HttpError(404, 'Not found');
  });
  return r;
}
