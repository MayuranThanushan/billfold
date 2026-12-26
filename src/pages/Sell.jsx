import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { computeTotals, round } from '../../shared/totals.js';
import CameraScanner from '../components/CameraScanner.jsx';
import CustomerForm from '../components/CustomerForm.jsx';
import ProductForm from '../components/ProductForm.jsx';
import { Empty, Field, Modal, NumberInput, Price, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { dateTime, number } from '../lib/format.js';
import { newId } from '../lib/id.js';
import { downloadInvoice, printInvoice } from '../lib/pdf.js';

const newBill = () => ({
  clientKey: newId(),
  lines: [],
  customerId: '',
  discount: { type: 'percent', value: 0 },
  shipping: 0,
  note: '',
});

// Enough to browse; past this, searching is quicker than scrolling.
const MAX_TILES = 60;

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? initial();
    } catch {
      return initial();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private browsing or full storage: the bill still works in memory.
    }
  }, [key, value]);
  return [value, setValue];
}

export default function Sell() {
  const { user, company, settings, format, isOwner, products, customers, money, fail, notify, refreshProducts, refreshCustomers, load } = useApp();
  const [bill, setBill] = useStored(`billfold:bill:${user.id}`, newBill);
  const [held, setHeld] = useStored(`billfold:held:${user.id}`, () => []);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState(null);
  const [showExtras, setShowExtras] = useState(() => bill.discount.value > 0 || bill.shipping > 0 || Boolean(bill.note));
  const [dialog, setDialog] = useState(null);
  const [unknown, setUnknown] = useState('');
  const [done, setDone] = useState(null);
  const scan = useRef(null);
  const canChangePrices = isOwner || settings.staffCanDiscount;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // Prices the cashier has not touched follow the stock list.
  const lines = bill.lines.map((l) => {
    const p = byId.get(l.productId);
    return {
      ...l,
      name: p?.name ?? l.name,
      unit: p?.unit ?? '',
      unitPrice: p && !l.priceChanged ? p.price : l.unitPrice,
      taxRate: p ? (p.taxRate ?? settings.taxRate) : (l.taxRate ?? settings.taxRate),
      missing: Boolean(l.productId && !p),
      short: Boolean(p?.trackStock && !settings.allowNegativeStock && l.qty > p.stock),
      stock: p?.stock,
    };
  });
  const totals = computeTotals({
    lines,
    discount: bill.discount,
    shipping: bill.shipping,
    taxInclusive: settings.taxInclusive,
    decimals: company.decimals,
  });
  const patch = (change) => setBill((b) => ({ ...b, ...change }));
  const patchLine = (key, change) =>
    setBill((b) => ({ ...b, lines: b.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) }));
  const removeLine = (key) => setBill((b) => ({ ...b, lines: b.lines.filter((l) => l.key !== key) }));

  const add = (p) => {
    setBill((b) => {
      const same = b.lines.find((l) => l.productId === p.id);
      return {
        ...b,
        lines: same
          ? b.lines.map((l) => (l === same ? { ...l, qty: round(l.qty + 1, 3) } : l))
          : [...b.lines, { key: newId(), productId: p.id, name: p.name, qty: 1, unitPrice: p.price, discountPct: 0 }],
      };
    });
    setQuery('');
    setActive(0);
    setUnknown('');
  };

  const needle = query.trim().toLowerCase();
  const categories = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(), [products]);
  const found = products.filter(
    (p) =>
      (needle || !category || p.category === category) &&
      (!needle || [p.name, p.sku, p.barcode, p.category].some((v) => v?.toLowerCase().includes(needle))),
  );
  const tiles = found.slice(0, MAX_TILES);
  const matches = needle ? tiles : [];
  const inBill = new Map(lines.filter((l) => l.productId).map((l) => [l.productId, l.qty]));

  const findCode = (code) => products.find((p) => p.barcode === code) ?? products.find((p) => p.sku?.toLowerCase() === code.toLowerCase());
  const enterCode = (raw) => {
    const code = raw.trim();
    if (!code) return;
    const exact = findCode(code);
    if (exact) add(exact);
    else {
      setUnknown(code);
      setQuery('');
    }
  };
  const onScanKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (matches.length) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
    } else if (e.key === 'Escape') setQuery('');
    else if (e.key === 'Enter') {
      e.preventDefault();
      const code = query.trim();
      if (!findCode(code) && matches[active]) add(matches[active]);
      else enterCode(code);
    }
  };

  // Typing anywhere outside a field goes to the scan box, so a USB scanner
  // works no matter what was clicked last. F9 takes payment.
  const canPay = lines.length > 0 && !lines.some((l) => l.missing || l.short || !(l.qty > 0));
  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'F9' && canPay) {
        e.preventDefault();
        setDialog('pay');
      } else if (e.key === 'F2') {
        e.preventDefault();
        scan.current?.focus();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea, select')) {
        scan.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canPay]);

  const hold = () => {
    setHeld((h) => [...h, { ...bill, heldAt: Date.now() }]);
    setBill(newBill());
    notify('Bill put on hold');
  };
  const resume = (h) => {
    setHeld((all) => [...all.filter((x) => x.clientKey !== h.clientKey), ...(bill.lines.length ? [{ ...bill, heldAt: Date.now() }] : [])]);
    const { heldAt, ...rest } = h;
    setBill(rest);
    setDialog(null);
  };

  const pay = async (payment) => {
    try {
      const invoice = await api.post('/invoices', {
        clientKey: bill.clientKey,
        customerId: bill.customerId || null,
        items: lines.map(({ productId, name, qty, unitPrice, discountPct, taxRate }) => ({ productId, name, qty, unitPrice, discountPct, taxRate })),
        discount: bill.discount,
        shipping: bill.shipping,
        note: bill.note,
        payment,
        expectedTotal: totals.total,
      });
      setBill(newBill());
      setDialog(null);
      setDone(invoice);
      // The sale is saved; a failed refresh must not look like a failed sale.
      Promise.all([refreshProducts(), refreshCustomers()]).catch(() => {});
    } catch (err) {
      if (err.status === 409) load();
      throw err;
    }
  };

  const customer = customers.find((c) => c.id === bill.customerId);
  const itemCount = `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`;

  return (
    <div className="sell">
      <section className="shelf" aria-label="Products">
        <div className="joined scan">
          <input
            ref={scan}
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); setUnknown(''); }}
            onKeyDown={onScanKey}
            placeholder="Scan or search"
            aria-label="Scan or search for a product"
            role="combobox"
            aria-expanded={matches.length > 0}
            aria-controls="tiles"
            aria-activedescendant={matches[active] ? `tile-${matches[active].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <button onClick={() => setDialog('camera')}>Use camera</button>
        </div>
        {unknown && (
          <div className="notice" role="alert">
            <span>Nothing in stock matches <b>{unknown}</b>.</span>
            {isOwner && <button onClick={() => setDialog('product')}>Add as new product</button>}
            {canChangePrices && <button onClick={() => setDialog('oneoff')}>Bill once</button>}
          </div>
        )}
        {categories.length > 0 && (
          <div className="filterbar" role="group" aria-label="Category">
            {['', ...categories].map((c) => (
              <button key={c} className={category === c && !needle ? 'on' : ''} aria-pressed={category === c && !needle} onClick={() => { setCategory(c); setQuery(''); }}>{c || 'Everything'}</button>
            ))}
          </div>
        )}
        {products.length === 0 ? (
          <Empty title="No products yet">
            {isOwner ? (
              <>
                <p>Add your products first, then sell them here.</p>
                <button className="primary" onClick={() => setDialog('product')}>Add a product</button>
              </>
            ) : <p>An owner needs to add products first.</p>}
          </Empty>
        ) : tiles.length === 0 ? (
          <Empty title="Nothing matches"><p>Try part of the name, the SKU or the barcode.</p></Empty>
        ) : (
          <>
            <div className="tiles" id="tiles" role="listbox" aria-label="Products">
              {tiles.map((p, i) => (
                <button
                  key={p.id}
                  id={`tile-${p.id}`}
                  role="option"
                  aria-selected={Boolean(needle) && i === active}
                  className={p.trackStock && p.stock <= 0 && !settings.allowNegativeStock ? 'tile out' : 'tile'}
                  onClick={() => add(p)}
                >
                  <span className="tile-name">{p.name}</span>
                  {inBill.has(p.id) && <span className="tile-count">{number(inBill.get(p.id), settings.locale)}<span className="sr"> on this bill</span></span>}
                  <Price value={p.price} format={format} />
                  <span className={p.trackStock && p.stock <= p.lowStock ? 'tile-stock low' : 'tile-stock'}>
                    {!p.trackStock ? p.unit : p.stock <= 0 ? 'Out of stock' : `${number(p.stock, settings.locale)} ${p.unit}`}
                  </span>
                </button>
              ))}
            </div>
            {found.length > tiles.length && <p className="muted">Showing {tiles.length} of {found.length}. Search to find the rest.</p>}
          </>
        )}
      </section>

      <section className="bill" id="bill" aria-label="Bill">
        <div className="bill-head">
          <h2>{lines.length ? itemCount : 'New bill'}</h2>
          {held.length > 0 && <button onClick={() => setDialog('held')}>On hold ({held.length})</button>}
          <button onClick={hold} disabled={!lines.length}>Hold</button>
          <button onClick={() => setBill(newBill())} disabled={!lines.length}>Clear</button>
        </div>
        <ul className="lines">
          {lines.map((l, i) => (
            <li key={l.key}>
              <div className="line-name">
                {l.name}
                {l.missing && <small className="low">No longer in stock records. Remove it to continue.</small>}
                {l.short && <small className="low">Only {number(l.stock, settings.locale)} {l.unit} left</small>}
              </div>
              <b className="num">{money(totals.lines[i].total)}</b>
              <button className="link line-price" aria-expanded={editing === l.key} aria-label={`Edit ${l.name}`} onClick={() => setEditing(editing === l.key ? null : l.key)}>
                {money(l.unitPrice)}{l.discountPct > 0 && `, ${l.discountPct}% off`}
              </button>
              <span className="stepper">
                <button onClick={() => (l.qty > 1 ? patchLine(l.key, { qty: round(l.qty - 1, 3) }) : removeLine(l.key))} aria-label={`One less ${l.name}`}>−</button>
                <NumberInput value={l.qty} onChange={(qty) => patchLine(l.key, { qty })} aria-label={`Quantity of ${l.name}`} />
                <button onClick={() => patchLine(l.key, { qty: round(l.qty + 1, 3) })} aria-label={`One more ${l.name}`}>+</button>
              </span>
              {editing === l.key && (
                <div className="line-edit">
                  {canChangePrices && (
                    <>
                      <Field label="Price each"><NumberInput value={l.unitPrice} onChange={(unitPrice) => patchLine(l.key, { unitPrice, priceChanged: true })} /></Field>
                      <Field label="Discount %"><NumberInput max={100} value={l.discountPct} onChange={(v) => patchLine(l.key, { discountPct: Math.min(v, 100) })} /></Field>
                    </>
                  )}
                  <button className="danger-text" onClick={() => removeLine(l.key)}>Remove</button>
                </div>
              )}
            </li>
          ))}
          {!lines.length && <li className="lines-empty">Scan an item or tap a product to start.</li>}
        </ul>
        {canChangePrices && <button className="link one-off" onClick={() => { setUnknown(''); setDialog('oneoff'); }}>Add one-off item</button>}

        <div className="bill-foot">
          <div className="joined">
            <select aria-label="Customer" value={customer ? bill.customerId : ''} onChange={(e) => patch({ customerId: e.target.value })}>
              <option value="">Walk-in customer</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone && `, ${c.phone}`}</option>)}
            </select>
            <button onClick={() => setDialog('customer')}>New customer</button>
          </div>
          <details open={showExtras} onToggle={(e) => setShowExtras(e.currentTarget.open)}>
            <summary>{canChangePrices ? 'Discount, shipping, note' : 'Shipping, note'}</summary>
            <div className="grid two">
              {canChangePrices && (
                <div className="field">
                  <label className="label" htmlFor="discount">Discount on bill</label>
                  <div className="joined">
                    <NumberInput id="discount" value={bill.discount.value} onChange={(value) => patch({ discount: { ...bill.discount, value: bill.discount.type === 'percent' ? Math.min(value, 100) : value } })} />
                    <select aria-label="Discount type" value={bill.discount.type} onChange={(e) => patch({ discount: { type: e.target.value, value: 0 } })}>
                      <option value="percent">%</option>
                      <option value="amount">{settings.currency}</option>
                    </select>
                  </div>
                </div>
              )}
              <Field label="Shipping"><NumberInput value={bill.shipping} onChange={(shipping) => patch({ shipping })} /></Field>
            </div>
            <Field label="Note on invoice"><input value={bill.note} maxLength={500} onChange={(e) => patch({ note: e.target.value })} /></Field>
          </details>
          <dl className="sums">
            <div><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
            {totals.discount > 0 && <div><dt>Discount</dt><dd>−{money(totals.discount)}</dd></div>}
            {totals.taxLines.map((t) => (
              <div key={t.rate}><dt>{settings.taxInclusive && 'Includes '}{settings.taxLabel} {t.rate}%</dt><dd>{money(t.tax)}</dd></div>
            ))}
            {totals.shipping > 0 && <div><dt>Shipping</dt><dd>{money(totals.shipping)}</dd></div>}
          </dl>
          <div className="checkout">
            <div className="tag total"><span>Total</span><Price value={totals.total} format={format} /></div>
            <button className="primary big" disabled={!canPay} onClick={() => setDialog('pay')}>Take payment <kbd>F9</kbd></button>
          </div>
        </div>
      </section>
      {lines.length > 0 && <a className="bill-jump" href="#bill"><span>{itemCount}</span><Price value={totals.total} format={format} /></a>}

      {dialog === 'camera' && (
        <CameraScanner keepOpen onClose={() => setDialog(null)} onScan={(code) => {
          enterCode(code);
          if (findCode(code)) notify(`${findCode(code).name} added`);
          else setDialog(null);
        }} />
      )}
      {dialog === 'product' && <ProductForm barcode={unknown} onClose={() => setDialog(null)} onSaved={(p) => p && add(p)} />}
      {dialog === 'customer' && <CustomerForm onClose={() => setDialog(null)} onSaved={(customerId) => patch({ customerId })} />}
      {dialog === 'oneoff' && (
        <OneOff onClose={() => setDialog(null)} name={unknown} onAdd={(line) => {
          setBill((b) => ({ ...b, lines: [...b.lines, { ...line, key: newId(), productId: null, discountPct: 0 }] }));
          setUnknown('');
          setDialog(null);
        }} />
      )}
      {dialog === 'held' && (
        <Modal title="Bills on hold" onClose={() => setDialog(null)}>
          <ul className="rows">
            {held.map((h) => (
              <li key={h.clientKey}>
                <span>{customers.find((c) => c.id === h.customerId)?.name ?? 'Walk-in customer'}<small>{h.lines.length} {h.lines.length === 1 ? 'item' : 'items'}, {dateTime(h.heldAt, settings)}</small></span>
                <button onClick={() => resume(h)}>Resume</button>
                <button className="link" onClick={() => setHeld((all) => all.filter((x) => x !== h))}>Discard</button>
              </li>
            ))}
          </ul>
          {!held.length && <p>Nothing on hold.</p>}
        </Modal>
      )}
      {dialog === 'pay' && <PayDialog total={totals.total} customer={customer} onPay={pay} onClose={() => setDialog(null)} />}
      {done && <DoneDialog invoice={done} onClose={() => { setDone(null); setTimeout(() => scan.current?.focus()); }} />}
    </div>
  );
}

function OneOff({ name, onAdd, onClose }) {
  const { settings } = useApp();
  const [form, setForm] = useState({ name, qty: 1, unitPrice: 0, taxRate: null });
  const num = (key) => ({ value: form[key], onChange: (v) => setForm({ ...form, [key]: v }) });
  return (
    <Modal title="One-off item" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onAdd({ ...form, name: form.name.trim(), priceChanged: true }); }}>
        <Field label="Description" hint="Billed once and not kept in stock"><input required pattern=".*\S.*" maxLength={200} autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <div className="grid three">
          <Field label="Quantity"><NumberInput {...num('qty')} /></Field>
          <Field label={`Price (${settings.currency})`}><NumberInput {...num('unitPrice')} /></Field>
          <Field label={`${settings.taxLabel} %`}><NumberInput {...num('taxRate')} allowEmpty max={100} placeholder={String(settings.taxRate)} /></Field>
        </div>
        <div className="actions"><button className="primary">Add to bill</button></div>
      </form>
    </Modal>
  );
}

function PayDialog({ total, customer, onPay, onClose }) {
  const { settings, company, format, money, fail } = useApp();
  const [method, setMethod] = useState(settings.paymentMethods[0]);
  const [amount, setAmount] = useState(total);
  const [run, busy] = useAction(fail);
  const change = round(amount - total, company.decimals);
  const blocked = change < 0 && !customer;
  // Round notes someone is likely to hand over.
  const notes = [...new Set([10, 100, 500, 1000, 5000].map((n) => Math.ceil(total / n) * n))].filter((n) => n > total).slice(0, 3);
  return (
    <Modal title="Take payment" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => onPay(amount > 0 ? { method, amount } : null)); }}>
        <div className="tag"><span>To pay</span><Price value={total} format={format} /></div>
        <fieldset className="choices">
          <legend className="label">Paid by</legend>
          {settings.paymentMethods.map((m) => (
            <label key={m}><input type="radio" name="method" checked={m === method} onChange={() => setMethod(m)} /><span>{m}</span></label>
          ))}
        </fieldset>
        <Field label={`Amount received (${settings.currency})`}><NumberInput className="large" autoFocus value={amount} onChange={setAmount} /></Field>
        <div className="chips">
          <button type="button" onClick={() => setAmount(total)}>Exact</button>
          {notes.map((n) => <button type="button" key={n} onClick={() => setAmount(n)}>{money(n)}</button>)}
          <button type="button" onClick={() => setAmount(0)}>Pay later</button>
        </div>
        <p className={`change ${blocked ? 'low' : ''}`} aria-live="polite">
          {change > 0 && <>Change to give <b>{money(change)}</b></>}
          {change < 0 && (customer ? <>{customer.name} will owe <b>{money(-change)}</b></> : 'Choose a customer on the bill to sell on credit.')}
        </p>
        <button className="primary big" disabled={busy || blocked}>{busy ? 'Saving…' : 'Complete sale'}</button>
      </form>
    </Modal>
  );
}

function DoneDialog({ invoice, onClose }) {
  const { company, settings, format, fail } = useApp();
  const [run, busy] = useAction(fail);
  const change = round(invoice.tendered - invoice.paid, invoice.decimals);
  const owed = round(invoice.total - invoice.paid, invoice.decimals);
  return (
    <Modal title={`${settings.invoiceTitle} ${invoice.number} saved`} onClose={onClose}>
      <div className="tag"><span>{change > 0 ? 'Change to give' : owed > 0 ? 'Balance due' : 'Paid'}</span><Price value={change > 0 ? change : owed > 0 ? owed : invoice.total} format={format} /></div>
      <div className="actions spread">
        <Link to={`/invoices/${invoice.id}`}>Open invoice</Link>
        <button disabled={busy} onClick={() => run(() => downloadInvoice(invoice, company))}>Download PDF</button>
        <button disabled={busy} onClick={() => run(() => printInvoice(invoice, company))}>Print</button>
        <button className="primary" autoFocus onClick={onClose}>New bill</button>
      </div>
    </Modal>
  );
}
