// Everything one company has recorded, for the owner to keep. Password hashes
// and sessions are deliberately left out.
const TABLES = {
  products: 'SELECT * FROM products WHERE company_id = $1 ORDER BY created_at',
  customers: 'SELECT * FROM customers WHERE company_id = $1 ORDER BY created_at',
  invoices: 'SELECT * FROM invoices WHERE company_id = $1 ORDER BY created_at',
  invoice_items: `SELECT t.* FROM invoice_items t JOIN invoices i ON i.id = t.invoice_id
                   WHERE i.company_id = $1 ORDER BY t.invoice_id, t.position`,
  payments: 'SELECT * FROM payments WHERE company_id = $1 ORDER BY created_at',
  returns: 'SELECT * FROM returns WHERE company_id = $1 ORDER BY created_at',
  return_items: `SELECT x.* FROM return_items x JOIN returns r ON r.id = x.return_id WHERE r.company_id = $1`,
  stock_moves: 'SELECT * FROM stock_moves WHERE company_id = $1 ORDER BY id',
  users: 'SELECT id, name, email, role, active, created_at FROM users WHERE company_id = $1 ORDER BY created_at',
};

export async function exportCompany(q, companyId) {
  const [company] = await q('SELECT * FROM companies WHERE id = $1', [companyId]);
  const data = { exportedAt: new Date().toISOString(), company };
  for (const [name, sql] of Object.entries(TABLES)) data[name] = await q(sql, [companyId]);
  return data;
}
