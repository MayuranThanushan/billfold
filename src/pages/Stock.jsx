import { useEffect, useRef, useState } from 'react';
import ProductForm from '../components/ProductForm.jsx';
import { Empty, Field, Modal, NumberInput, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { csvToProducts, download, productsToCsv } from '../lib/csv.js';
import { dateTime, number } from '../lib/format.js';
import { printLabels } from '../lib/pdf.js';

const REASONS = { sale: 'Sold', void: 'Invoice voided', opening: 'Opening stock', purchase: 'Stock received', return: 'Customer return', damage: 'Damaged or lost', count: 'Stock count' };
const isLow = (p) => p.trackStock && p.stock <= p.lowStock;

export default function Stock() {
  const { products, isOwner, money, settings, refreshProducts, notify, fail, confirm } = useApp();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [dialog, setDialog] = useState(null);
  const file = useRef(null);
  const [run, busy] = useAction(fail);

  useEffect(() => {
    refreshProducts().catch((e) => fail(e.message));
  }, [refreshProducts, fail]);

  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))].sort();
  const needle = query.trim().toLowerCase();
  const rows = products.filter(
    (p) =>
      (!needle || [p.name, p.sku, p.barcode].some((v) => v?.toLowerCase().includes(needle))) &&
      (!category || p.category === category) &&
      (!lowOnly || isLow(p)),
  );
  const lowCount = products.filter(isLow).length;

  const importFile = (e) => {
    const [chosen] = e.target.files;
    e.target.value = '';
    if (!chosen) return;
    run(async () => {
      const items = csvToProducts(await chosen.text(), products);
      if (!items.length) throw new Error('The file has no products in it.');
      if (items.length > 2000) throw new Error('Import up to 2,000 products at a time.');
      const { added, updated } = await api.post('/products/import', { rows: items });
      await refreshProducts();
      notify(`${added} added, ${updated} updated`);
    });
  };
  const remove = async (p) => {
    const ok = await confirm({ title: `Remove ${p.name}?`, body: 'It disappears from stock and selling. Past invoices keep it.', action: 'Remove product' });
    if (ok) run(async () => {
      await api.del(`/products/${p.id}`);
      await refreshProducts();
      notify('Product removed');
    });
  };

  return (
    <section className="sheet">
      <div className="head">
        <h1>Stock</h1>
        {isOwner && (
          <div className="actions">
            <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={importFile} />
            <button disabled={busy} onClick={() => file.current.click()}>Import CSV</button>
            <button onClick={() => download('products.csv', productsToCsv(products))}>{products.length ? 'Export CSV' : 'CSV template'}</button>
            <button className="primary" onClick={() => setDialog({ type: 'edit' })}>Add product</button>
          </div>
        )}
      </div>
      <div className="filters">
        <input type="search" placeholder="Search name, SKU or barcode" aria-label="Search stock" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button className={lowOnly ? 'on' : ''} aria-pressed={lowOnly} onClick={() => setLowOnly(!lowOnly)}>Low stock ({lowCount})</button>
      </div>
      {!rows.length ? (
        <Empty title={products.length ? 'Nothing matches' : 'No products yet'}>
          <p>{products.length ? 'Try a different search or category.' : 'Add products one at a time, or import a CSV file.'}</p>
        </Empty>
      ) : (
        <div className="scroll">
          <table className="ledger">
            <thead><tr><th>Product</th><th>Barcode</th><th>Category</th><th className="num">Price</th>{isOwner && <th className="num">Cost</th>}<th className="num">In stock</th>{isOwner && <th><span className="sr">Actions</span></th>}</tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}{p.sku && <small>{p.sku}</small>}</td>
                  <td className="code">{p.barcode}</td>
                  <td>{p.category}</td>
                  <td className="num">{money(p.price)}</td>
                  {isOwner && <td className="num">{money(p.cost)}</td>}
                  <td className="num">
                    {p.trackStock ? `${number(p.stock, settings.locale)} ${p.unit}` : <span className="muted">Not counted</span>}
                    {isLow(p) && <small className="low">{p.stock <= 0 ? 'Out of stock' : 'Low'}</small>}
                  </td>
                  {isOwner && (
                    <td className="row-actions">
                      {p.trackStock && <button className="link" onClick={() => setDialog({ type: 'adjust', p })}>Adjust</button>}
                      <button className="link" onClick={() => setDialog({ type: 'edit', p })}>Edit</button>
                      {p.barcode && <button className="link" onClick={() => setDialog({ type: 'labels', p })}>Labels</button>}
                      <button className="link low" onClick={() => remove(p)}>Remove</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog?.type === 'edit' && <ProductForm product={dialog.p} onClose={() => setDialog(null)} />}
      {dialog?.type === 'adjust' && <Adjust product={dialog.p} onClose={() => setDialog(null)} />}
      {dialog?.type === 'labels' && <Labels product={dialog.p} onClose={() => setDialog(null)} />}
    </section>
  );
}

function Adjust({ product, onClose }) {
  const { settings, refreshProducts, notify, fail } = useApp();
  const [reason, setReason] = useState('purchase');
  const [qty, setQty] = useState(0);
  const [note, setNote] = useState('');
  const [moves, setMoves] = useState(null);
  const [run, busy] = useAction(fail);
  const fmt = (v) => number(v, settings.locale);

  useEffect(() => {
    api.get(`/products/${product.id}/moves`).then(setMoves).catch((e) => fail(e.message));
  }, [product.id, fail]);

  const delta = Number((reason === 'count' ? qty - product.stock : reason === 'damage' ? -qty : qty).toFixed(6));
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`/products/${product.id}/moves`, { delta, reason, note });
      await refreshProducts();
      notify('Stock updated');
      onClose();
    });
  };
  return (
    <Modal title={`Adjust ${product.name}`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="grid three">
          <Field label="What happened">
            <select value={reason} onChange={(e) => { setReason(e.target.value); setQty(e.target.value === 'count' ? product.stock : 0); }}>
              {['purchase', 'return', 'damage', 'count'].map((r) => <option key={r} value={r}>{REASONS[r]}</option>)}
            </select>
          </Field>
          <Field label={reason === 'count' ? `Counted (${product.unit})` : `Quantity (${product.unit})`}><NumberInput autoFocus value={qty} onChange={setQty} /></Field>
          <Field label="Note"><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <div className="actions spread">
          <span>{fmt(product.stock)} now, <b>{fmt(product.stock + delta)}</b> after</span>
          <button className="primary" disabled={busy || !delta}>Update stock</button>
        </div>
      </form>
      <h3>History</h3>
      {!moves ? <p className="muted">Loading…</p> : !moves.length ? <p className="muted">No changes recorded yet.</p> : (
        <div className="scroll tall">
          <table className="ledger">
            <thead><tr><th>When</th><th>What</th><th>By</th><th className="num">Change</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.id}><td>{dateTime(m.createdAt, settings)}</td><td>{REASONS[m.reason]}{m.note && <small>{m.note}</small>}</td><td>{m.user}</td><td className="num">{m.delta > 0 && '+'}{fmt(m.delta)}</td><td className="num">{fmt(m.balance)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function Labels({ product, onClose }) {
  const { company, fail } = useApp();
  const [copies, setCopies] = useState(24);
  const [layout, setLayout] = useState('sheet');
  const [run, busy] = useAction(fail);
  return (
    <Modal title={`Labels for ${product.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => printLabels(product, Math.min(Math.max(Math.round(copies), 1), 500), layout, company)); }}>
        <div className="grid two">
          <Field label="Label paper">
            <select value={layout} onChange={(e) => setLayout(e.target.value)}>
              <option value="sheet">A4 sheet, 24 labels (70 × 37 mm)</option>
              <option value="roll">Label roll (50 × 25 mm)</option>
            </select>
          </Field>
          <Field label="How many" hint="Up to 500"><NumberInput value={copies} min={1} max={500} onChange={setCopies} /></Field>
        </div>
        <div className="actions"><button className="primary" disabled={busy}>Print labels</button></div>
      </form>
    </Modal>
  );
}
