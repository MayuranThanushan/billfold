import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { returnValue, round } from '../../shared/totals.js';
import { Badge, Check, Field, Modal, NumberInput, Price, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { amountDue, date, dateTime, invoiceState, money, number, paymentRows } from '../lib/format.js';
import { newId } from '../lib/id.js';
import { downloadInvoice, printInvoice } from '../lib/pdf.js';

export default function InvoiceDetail() {
  const { id } = useParams();
  const { company, settings, isOwner, fail, notify, confirm, refreshProducts, refreshCustomers } = useApp();
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [returning, setReturning] = useState(false);
  const [run, busy] = useAction(fail);

  useEffect(() => {
    setInvoice(null);
    setError('');
    api.get(`/invoices/${id}`).then(setInvoice).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <section className="sheet"><p>{error}</p><Link to="/invoices">All invoices</Link></section>;
  if (!invoice) return <section className="sheet"><p className="muted">Loading…</p></section>;

  const fmt = (v) => money(v, { ...settings, currency: invoice.currency, decimals: invoice.decimals });
  const due = amountDue(invoice);
  const active = invoice.status === 'active';
  const canReturn = active && (isOwner || settings.staffCanRefund) && invoice.items.some((i) => i.returnedQty < i.qty);
  const { payments, change } = paymentRows(invoice);
  const voidIt = async () => {
    const ok = await confirm({
      title: `Void ${invoice.number}?`,
      body: `The items go back into stock and the sale leaves your reports.${invoice.paid ? ` Remember to refund ${fmt(invoice.paid)}.` : ''} This cannot be undone.`,
      action: 'Void invoice',
    });
    if (ok) run(async () => {
      setInvoice(await api.post(`/invoices/${id}/void`));
      notify('Invoice voided');
      Promise.all([refreshProducts(), refreshCustomers()]).catch(() => {});
    });
  };

  return (
    <section className="invoice">
      <div className="sheet">
        <Link to="/invoices">All invoices</Link>
        <div className="head"><h1>{invoice.number}</h1><Badge state={invoiceState(invoice)} /></div>
        <dl className="facts">
          <div><dt>Date</dt><dd>{dateTime(invoice.createdAt, settings)}</dd></div>
          <div><dt>Customer</dt><dd>{invoice.customer?.name ?? 'Walk-in customer'}{invoice.customer?.phone && <small>{invoice.customer.phone}</small>}</dd></div>
          <div><dt>Served by</dt><dd>{invoice.cashier}</dd></div>
          {invoice.dueAt && due > 0 && active && <div><dt>Payment due</dt><dd>{date(invoice.dueAt, settings)}</dd></div>}
        </dl>
        <div className="scroll">
          <table className="ledger">
            <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Disc.</th><th className="num">{invoice.taxLabel}</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {invoice.items.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}{i.sku && <small>{i.sku}</small>}</td>
                  <td className="num">{number(i.qty, settings.locale)} {i.unit}{i.returnedQty > 0 && <small>{number(i.returnedQty, settings.locale)} returned</small>}</td>
                  <td className="num">{fmt(i.unitPrice)}</td><td className="num">{i.discountPct ? `${i.discountPct}%` : ''}</td><td className="num">{i.taxRate}%</td><td className="num">{fmt(i.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {invoice.note && <p className="after"><b>Note</b><br />{invoice.note}</p>}
        {invoice.returns.length > 0 && (
          <>
            <h2 className="after">Returns</h2>
            <ul className="rows">
              {invoice.returns.map((r) => (
                <li key={r.id}>
                  <span>
                    {r.items.map((i) => `${number(i.qty, settings.locale)} × ${i.name}`).join(', ')}
                    <small>{dateTime(r.createdAt, settings)}, {r.user}. {r.restocked ? 'Back in stock.' : 'Not put back in stock.'} {r.note}</small>
                  </span>
                  <span className="num">{fmt(r.value)}{r.refund > 0 && <small>{fmt(r.refund)} refunded, {r.method}</small>}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <aside className="sheet">
        <div className="stack">
          {active && due > 0 && <button className="pay big" onClick={() => setPaying(true)}>Record payment</button>}
          <button disabled={busy} onClick={() => run(() => printInvoice(invoice, company))}>Print</button>
          <button disabled={busy} onClick={() => run(() => downloadInvoice(invoice, company))}>Download PDF</button>
          {canReturn && <button onClick={() => setReturning(true)}>Return items</button>}
          {isOwner && active && !invoice.returned && <button className="danger-text" disabled={busy} onClick={voidIt}>Void invoice</button>}
        </div>
        <dl className="sums">
          <div><dt>Subtotal</dt><dd>{fmt(invoice.subtotal)}</dd></div>
          {invoice.discount > 0 && <div><dt>Discount{invoice.discountPct ? ` (${invoice.discountPct}%)` : ''}</dt><dd>−{fmt(invoice.discount)}</dd></div>}
          {invoice.taxLines.map((t) => <div key={t.rate}><dt>{invoice.taxInclusive && 'Includes '}{invoice.taxLabel} {t.rate}%</dt><dd>{fmt(t.tax)}</dd></div>)}
          {invoice.shipping > 0 && <div><dt>Shipping</dt><dd>{fmt(invoice.shipping)}</dd></div>}
          <div className="grand"><dt>Total</dt><dd><Price value={invoice.total} format={{ ...settings, currency: invoice.currency, decimals: invoice.decimals }} /></dd></div>
          {invoice.returned > 0 && <div><dt>Returned</dt><dd>−{fmt(invoice.returned)}</dd></div>}
          {payments.map((p) => <div key={p.id}><dt>{p.amount < 0 ? `${p.method} refund` : p.method}, {date(p.createdAt, settings)}</dt><dd>{fmt(p.amount)}</dd></div>)}
          {change > 0 && <div><dt>Change given</dt><dd>{fmt(change)}</dd></div>}
          {due > 0 && <div className="strong"><dt>Balance due</dt><dd>{fmt(due)}</dd></div>}
        </dl>
      </aside>
      {returning && <Return invoice={invoice} due={due} fmt={fmt} onClose={() => setReturning(false)} onDone={(next) => {
        setInvoice(next);
        setReturning(false);
        notify('Return recorded');
        Promise.all([refreshProducts(), refreshCustomers()]).catch(() => {});
      }} />}
      {paying && <Pay due={due} currency={invoice.currency} onClose={() => setPaying(false)} onPay={async (body) => {
        setInvoice(await api.post(`/invoices/${id}/payments`, body));
        setPaying(false);
        notify('Payment recorded');
        refreshCustomers().catch(() => {});
      }} />}
    </section>
  );
}

function Pay({ due, currency, onPay, onClose }) {
  const { settings, fail } = useApp();
  const [form, setForm] = useState({ method: settings.paymentMethods[0], amount: due });
  const [run, busy] = useAction(fail);
  return (
    <Modal title="Record payment" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => onPay(form)); }}>
        <div className="grid two">
          <Field label={`Amount (${currency})`}><NumberInput autoFocus max={due} value={form.amount} onChange={(amount) => setForm({ ...form, amount })} /></Field>
          <Field label="Paid by"><select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{settings.paymentMethods.map((m) => <option key={m}>{m}</option>)}</select></Field>
        </div>
        <div className="actions"><button className="primary" disabled={busy || !(form.amount > 0)}>Record payment</button></div>
      </form>
    </Modal>
  );
}

function Return({ invoice, due, fmt, onClose, onDone }) {
  const { settings, fail } = useApp();
  const [clientKey] = useState(newId);
  const [qty, setQty] = useState({});
  const [method, setMethod] = useState(settings.paymentMethods[0]);
  const [restock, setRestock] = useState(true);
  const [note, setNote] = useState('');
  const [run, busy] = useAction(fail);
  const items = invoice.items
    .map((i) => ({ ...i, left: round(i.qty - i.returnedQty, 6), now: qty[i.id] ?? 0 }))
    .filter((i) => i.left > 0);
  const { decimals } = invoice;
  const value = round(items.reduce((a, i) => a + returnValue(i.gross, i.qty, i.returnedQty, i.now, decimals), 0), decimals);
  const refund = Math.max(0, round(value - due, decimals));
  const chosen = items.filter((i) => i.now > 0);

  const submit = (e) => {
    e.preventDefault();
    run(async () => onDone(await api.post(`/invoices/${invoice.id}/returns`, {
      clientKey, method, restock, note, items: chosen.map((i) => ({ itemId: i.id, qty: i.now })),
    })));
  };
  return (
    <Modal title="Return items" onClose={onClose}>
      <form onSubmit={submit}>
        <ul className="rows">
          {items.map((i) => (
            <li key={i.id}>
              <span>{i.name}<small>{number(i.left, settings.locale)} {i.unit} can be returned</small></span>
              <NumberInput className="cell" max={i.left} value={i.now} aria-label={`Quantity of ${i.name} to return`} onChange={(v) => setQty({ ...qty, [i.id]: Math.min(v, i.left) })} />
              <button type="button" onClick={() => setQty({ ...qty, [i.id]: i.left })}>All</button>
            </li>
          ))}
        </ul>
        <Check label="Put items back in stock" checked={restock} onChange={setRestock} />
        <div className="grid two">
          <Field label="Refund by"><select value={method} disabled={!refund} onChange={(e) => setMethod(e.target.value)}>{settings.paymentMethods.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Reason"><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <dl className="sums">
          <div><dt>Value of items</dt><dd>{fmt(value)}</dd></div>
          {due > 0 && <div><dt>Taken off what they owe</dt><dd>{fmt(Math.min(value, due))}</dd></div>}
          <div className="strong"><dt>Money to give back</dt><dd>{fmt(refund)}</dd></div>
        </dl>
        <button className="primary big" disabled={busy || !chosen.length}>Record return</button>
      </form>
    </Modal>
  );
}
