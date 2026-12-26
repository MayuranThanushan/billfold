import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { round } from '../../shared/totals.js';
import { Badge, Field, Modal, NumberInput, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { date, dateTime, invoiceState, money, number, paymentRows } from '../lib/format.js';
import { downloadInvoice, printInvoice } from '../lib/pdf.js';

export default function InvoiceDetail() {
  const { id } = useParams();
  const { company, settings, isOwner, fail, notify, confirm, refreshProducts, refreshCustomers } = useApp();
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [run, busy] = useAction(fail);

  useEffect(() => {
    setInvoice(null);
    setError('');
    api.get(`/invoices/${id}`).then(setInvoice).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <section className="sheet"><p>{error}</p><Link to="/invoices">All invoices</Link></section>;
  if (!invoice) return <section className="sheet"><p className="muted">Loading…</p></section>;

  const fmt = (v) => money(v, { ...settings, currency: invoice.currency, decimals: invoice.decimals });
  const due = round(invoice.total - invoice.paid, invoice.decimals);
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
    <section className="sheet narrow">
      <Link to="/invoices">All invoices</Link>
      <div className="head">
        <h1>{invoice.number} <Badge state={invoiceState(invoice)} /></h1>
        <div className="actions">
          {isOwner && invoice.status === 'active' && <button className="danger-text" disabled={busy} onClick={voidIt}>Void</button>}
          <button disabled={busy} onClick={() => run(() => downloadInvoice(invoice, company))}>Download PDF</button>
          <button disabled={busy} onClick={() => run(() => printInvoice(invoice, company))}>Print</button>
          {invoice.status === 'active' && due > 0 && <button className="primary" onClick={() => setPaying(true)}>Record payment</button>}
        </div>
      </div>
      <dl className="facts">
        <div><dt>Date</dt><dd>{dateTime(invoice.createdAt, settings)}</dd></div>
        <div><dt>Customer</dt><dd>{invoice.customer?.name ?? 'Walk-in customer'}{invoice.customer?.phone && <small>{invoice.customer.phone}</small>}</dd></div>
        <div><dt>Served by</dt><dd>{invoice.cashier}</dd></div>
        {invoice.dueAt && due > 0 && invoice.status === 'active' && <div><dt>Payment due</dt><dd>{date(invoice.dueAt, settings)}</dd></div>}
      </dl>
      <div className="scroll">
        <table className="ledger">
          <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Disc.</th><th className="num">{invoice.taxLabel}</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {invoice.items.map((i, n) => (
              <tr key={n}><td>{i.name}{i.sku && <small>{i.sku}</small>}</td><td className="num">{number(i.qty, settings.locale)} {i.unit}</td><td className="num">{fmt(i.unitPrice)}</td><td className="num">{i.discountPct ? `${i.discountPct}%` : ''}</td><td className="num">{i.taxRate}%</td><td className="num">{fmt(i.total)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="sums right">
        <div><dt>Subtotal</dt><dd>{fmt(invoice.subtotal)}</dd></div>
        {invoice.discount > 0 && <div><dt>Discount{invoice.discountPct ? ` (${invoice.discountPct}%)` : ''}</dt><dd>−{fmt(invoice.discount)}</dd></div>}
        {invoice.taxLines.map((t) => <div key={t.rate}><dt>{invoice.taxInclusive && 'Includes '}{invoice.taxLabel} {t.rate}%</dt><dd>{fmt(t.tax)}</dd></div>)}
        {invoice.shipping > 0 && <div><dt>Shipping</dt><dd>{fmt(invoice.shipping)}</dd></div>}
        <div className="grand"><dt>Total</dt><dd>{fmt(invoice.total)}</dd></div>
        {payments.map((p) => <div key={p.id} className="muted"><dt>{p.method}, {date(p.createdAt, settings)}</dt><dd>{fmt(p.amount)}</dd></div>)}
        {change > 0 && <div className="muted"><dt>Change given</dt><dd>{fmt(change)}</dd></div>}
        {due > 0 && <div className="strong"><dt>Balance due</dt><dd>{fmt(due)}</dd></div>}
      </dl>
      {invoice.note && <p><b>Note</b><br />{invoice.note}</p>}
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
