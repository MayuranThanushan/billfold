import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../context.jsx';
import { amountDue, dateTime, invoiceState, money } from '../lib/format.js';
import { Badge } from './ui.jsx';

export default function InvoiceTable({ rows }) {
  const { settings } = useApp();
  const navigate = useNavigate();
  return (
    <div className="scroll">
      <table className="ledger clickable">
        <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>Status</th><th className="num">Total</th><th className="num">Owed</th></tr></thead>
        <tbody>
          {rows.map((i) => {
            const fmt = (v) => money(v, { ...settings, currency: i.currency, decimals: i.decimals });
            return (
              <tr key={i.id} onClick={() => navigate(`/invoices/${i.id}`)}>
                <td><Link to={`/invoices/${i.id}`} onClick={(e) => e.stopPropagation()}>{i.number}</Link></td>
                <td className="when">{dateTime(i.createdAt, settings)}</td>
                <td>{i.customer?.name ?? <span className="muted">Walk-in</span>}</td>
                <td><Badge state={invoiceState(i)} /></td>
                <td className="num">{fmt(i.total - i.returned)}</td>
                <td className="num">{i.status === 'active' && amountDue(i) > 0 ? fmt(amountDue(i)) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
