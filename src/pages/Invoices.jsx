import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import InvoiceTable from '../components/InvoiceTable.jsx';
import { Empty, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';

const STATUSES = [['all', 'All'], ['paid', 'Paid'], ['due', 'Owed'], ['void', 'Void']];

export default function Invoices() {
  const { customers, fail } = useApp();
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customer') ?? '';
  const status = params.get('status') ?? 'all';
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [run, busy] = useAction(fail);

  const path = (offset) => {
    const search = new URLSearchParams({ q: query, status, offset });
    if (customerId) search.set('customerId', customerId);
    return `/invoices?${search}`;
  };
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api.get(path(0)).then((d) => !stale && setData(d)).catch((e) => !stale && fail(e.message));
    }, query ? 250 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, customerId]);

  const filter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <section className="sheet">
      <div className="head"><h1>Invoices</h1>{data && <span className="muted">{data.count} found</span>}</div>
      <div className="filters">
        <input type="search" placeholder="Search number, customer or phone" aria-label="Search invoices" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Customer" value={customerId} onChange={(e) => filter('customer', e.target.value)}>
          <option value="">All customers</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="segments" role="group" aria-label="Status">
          {STATUSES.map(([key, label]) => <button key={key} className={status === key ? 'on' : ''} aria-pressed={status === key} onClick={() => filter('status', key === 'all' ? '' : key)}>{label}</button>)}
        </div>
      </div>
      {!data ? <p className="muted">Loading…</p> : data.rows.length ? <InvoiceTable rows={data.rows} /> : (
        <Empty title="No invoices here"><p>Completed sales appear on this page.</p></Empty>
      )}
      {data && data.rows.length < data.count && (
        <button disabled={busy} onClick={() => run(async () => {
          const more = await api.get(path(data.rows.length));
          setData((d) => ({ count: more.count, rows: [...d.rows, ...more.rows.filter((r) => !d.rows.some((x) => x.id === r.id))] }));
        })}>Show more</button>
      )}
    </section>
  );
}
