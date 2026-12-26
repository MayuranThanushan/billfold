import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SalesChart from '../components/SalesChart.jsx';
import { Empty, Price } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { download, toCsv } from '../lib/csv.js';
import { dayKey, number, shiftDay } from '../lib/format.js';

export default function Reports() {
  const { settings, format, money } = useApp();
  const today = dayKey(new Date(), settings.timezone);
  const presets = [
    ['Today', today, today],
    ['7 days', shiftDay(today, -6), today],
    ['30 days', shiftDay(today, -29), today],
    ['This month', `${today.slice(0, 8)}01`, today],
    ['This year', `${today.slice(0, 5)}01-01`, today],
  ];
  const [range, setRange] = useState({ from: presets[2][1], to: today });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!range.from || !range.to) return undefined;
    let stale = false;
    setError('');
    api.get(`/reports?from=${range.from}&to=${range.to}`)
      .then((d) => !stale && setData(d))
      .catch((e) => !stale && setError(e.message));
    return () => { stale = true; };
  }, [range]);

  const s = data?.summary;
  const exportCsv = () =>
    download(`sales-${range.from}-to-${range.to}.csv`, toCsv([
      ['date', 'invoices', `sales_${data.currency}`],
      ...data.daily.map((d) => [d.day, d.count, d.sales]),
    ]));

  return (
    <section className="sheet">
      <div className="head"><h1>Reports</h1><button disabled={!data} onClick={exportCsv}>Export CSV</button></div>
      <div className="filters">
        <div className="segments" role="group" aria-label="Period">
          {presets.map(([label, from, to]) => {
            const on = range.from === from && range.to === to;
            return <button key={label} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setRange({ from, to })}>{label}</button>;
          })}
        </div>
        <input type="date" aria-label="From" max={range.to} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <span>to</span>
        <input type="date" aria-label="To" min={range.from} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
      </div>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {data && (
        <>
          <dl className="stats">
            <div className="lead"><dt>Sales</dt><dd><Price value={s.sales} format={format} /></dd><small>{s.count} {s.count === 1 ? 'invoice' : 'invoices'}{s.returns > 0 && `, after ${money(s.returns)} returned`}</small></div>
            <div><dt>Gross profit</dt><dd>{money(s.profit)}</dd><small>Before {settings.taxLabel} and shipping</small></div>
            <div><dt>{settings.taxLabel} collected</dt><dd>{money(s.tax)}</dd></div>
            <div><dt>Still owed</dt><dd>{money(s.due)}</dd><Link to="/invoices?status=due">See invoices</Link></div>
            <div><dt>Stock at cost</dt><dd>{money(data.stock.value)}</dd><small>{data.stock.low} low on stock</small></div>
          </dl>
          <h2>Sales over time</h2>
          {s.returns > 0 && <p className="muted">The chart and best sellers show sales before returns.</p>}
          {s.count ? <SalesChart daily={data.daily} /> : <Empty title="No sales in this period"><p>Choose a different period.</p></Empty>}
          <div className="grid split">
            <div>
              <h2>Best sellers</h2>
              {data.products.length ? (
                <div className="scroll"><table className="ledger">
                  <thead><tr><th>Product</th><th className="num">Sold</th><th className="num">Income</th><th className="num">Profit</th></tr></thead>
                  <tbody>{data.products.map((p) => (
                    <tr key={p.name}><td>{p.name}</td><td className="num">{number(p.qty, settings.locale)}</td><td className="num">{money(p.revenue)}</td><td className="num">{money(p.profit)}</td></tr>
                  ))}</tbody>
                </table></div>
              ) : <p className="muted">Nothing sold yet.</p>}
            </div>
            <div>
              <h2>Money received</h2>
              {data.methods.length ? (
                <table className="ledger">
                  <thead><tr><th>Paid by</th><th className="num">Payments</th><th className="num">Amount</th></tr></thead>
                  <tbody>{data.methods.map((m) => <tr key={m.method}><td>{m.method}</td><td className="num">{m.count}</td><td className="num">{money(m.amount)}</td></tr>)}</tbody>
                </table>
              ) : <p className="muted">No payments yet.</p>}
            </div>
          </div>
          <p className="muted">Covers {data.currency} invoices only. Voided invoices are left out.</p>
        </>
      )}
    </section>
  );
}
