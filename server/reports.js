import { settings as settingsSchema } from './schemas.js';
import { HttpError } from './http.js';

const DAY = 86_400_000;

// Totals cover active invoices in the company's current currency only, because
// amounts in different currencies cannot be added together.
export async function salesReport(q, companyId, { from, to }) {
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (days < 1) throw new HttpError(400, 'The start date must be before the end date');
  if (days > 366) throw new HttpError(400, 'Choose a period of one year or less');

  const [company] = await q('SELECT settings FROM companies WHERE id = $1', [companyId]);
  const { currency, timezone } = settingsSchema.parse(company.settings);
  const params = [companyId, currency, from, to, timezone];
  const within = (col) => `${col} >= ($3::text::timestamp AT TIME ZONE $5::text)
    AND ${col} < (($4::text::timestamp + interval '1 day') AT TIME ZONE $5::text)`;
  const invoices = `i.company_id = $1 AND i.currency = $2 AND i.status = 'active' AND ${within('i.created_at')}`;

  const [summary] = await q(
    `SELECT count(*) AS count, coalesce(sum(total), 0) AS sales, coalesce(sum(tax), 0) AS tax,
            coalesce(sum(discount), 0) AS discount, coalesce(sum(total - returned - paid), 0) AS due
       FROM invoices i WHERE ${invoices}`,
    params,
  );
  const [margin] = await q(
    `SELECT coalesce(sum(t.revenue - t.cost * t.qty), 0) AS profit
       FROM invoice_items t JOIN invoices i ON i.id = t.invoice_id WHERE ${invoices}`,
    params,
  );
  // Returns count on the day they happen, not the day of the original sale.
  const [back] = await q(
    `SELECT coalesce(sum(r.value), 0) AS value, coalesce(sum(r.value - r.revenue), 0) AS tax,
            coalesce(sum(r.revenue), 0) AS revenue,
            coalesce(sum((SELECT sum(t.cost * x.qty) FROM return_items x JOIN invoice_items t ON t.id = x.item_id
                           WHERE x.return_id = r.id)) FILTER (WHERE r.restocked), 0) AS cost
       FROM returns r JOIN invoices i ON i.id = r.invoice_id
      WHERE r.company_id = $1 AND i.currency = $2 AND ${within('r.created_at')}`,
    params,
  );
  const byDay = await q(
    `SELECT to_char(i.created_at AT TIME ZONE $5::text, 'YYYY-MM-DD') AS day, sum(total) AS sales, count(*) AS count
       FROM invoices i WHERE ${invoices} GROUP BY 1`,
    params,
  );
  const products = await q(
    `SELECT t.name, sum(t.qty) AS qty, sum(t.revenue) AS revenue, sum(t.revenue - t.cost * t.qty) AS profit
       FROM invoice_items t JOIN invoices i ON i.id = t.invoice_id WHERE ${invoices}
      GROUP BY coalesce(t.product_id::text, t.name), t.name ORDER BY revenue DESC LIMIT 10`,
    params,
  );
  const methods = await q(
    `SELECT p.method, sum(p.amount) AS amount, count(*) AS count
       FROM payments p JOIN invoices i ON i.id = p.invoice_id
      WHERE p.company_id = $1 AND i.currency = $2 AND i.status = 'active' AND ${within('p.created_at')}
      GROUP BY p.method ORDER BY amount DESC`,
    params,
  );
  const [stock] = await q(
    `SELECT coalesce(sum(greatest(stock, 0) * cost), 0) AS value,
            count(*) FILTER (WHERE stock <= low_stock) AS low
       FROM products WHERE company_id = $1 AND track_stock AND NOT archived`,
    [companyId],
  );

  const found = new Map(byDay.map((d) => [d.day, d]));
  const daily = Array.from({ length: days }, (_, n) => {
    const day = new Date(Date.parse(from) + n * DAY).toISOString().slice(0, 10);
    return found.get(day) || { day, sales: 0, count: 0 };
  });
  const totals = {
    count: summary.count,
    gross: summary.sales,
    returns: back.value,
    sales: summary.sales - back.value,
    tax: summary.tax - back.tax,
    discount: summary.discount,
    // Goods that could not go back on the shelf stay a cost.
    profit: margin.profit - back.revenue + back.cost,
    due: summary.due,
  };
  return { currency, summary: totals, daily, products, methods, stock };
}
