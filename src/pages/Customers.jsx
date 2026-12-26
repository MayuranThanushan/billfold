import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CustomerForm from '../components/CustomerForm.jsx';
import { Empty, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';

export default function Customers() {
  const { customers, money, isOwner, refreshCustomers, fail, notify, confirm } = useApp();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [run] = useAction(fail);
  useEffect(() => {
    refreshCustomers().catch((e) => fail(e.message));
  }, [refreshCustomers, fail]);

  const needle = query.trim().toLowerCase();
  const rows = customers.filter((c) => [c.name, c.phone, c.email].some((v) => v.toLowerCase().includes(needle)));
  const owed = customers.reduce((a, c) => a + c.due, 0);
  const remove = async (c) => {
    const ok = await confirm({
      title: `Remove ${c.name}?`,
      body: `${c.due > 0 ? `They still owe ${money(c.due)}. ` : ''}Their past invoices stay in your records.`,
      action: 'Remove customer',
    });
    if (ok) run(async () => {
      await api.del(`/customers/${c.id}`);
      await refreshCustomers();
      notify('Customer removed');
    });
  };

  return (
    <section className="sheet">
      <div className="head">
        <h1>Customers</h1>
        <div className="actions">{owed > 0 && <span>Owed to you <b>{money(owed)}</b></span>}<button className="primary" onClick={() => setEditing({})}>Add customer</button></div>
      </div>
      <div className="filters"><input type="search" placeholder="Search name, phone or email" aria-label="Search customers" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      {!rows.length ? (
        <Empty title={customers.length ? 'Nobody matches' : 'No customers yet'}><p>{customers.length ? 'Try a different search.' : 'Add customers to put their name on invoices and sell on credit.'}</p></Empty>
      ) : (
        <div className="scroll">
          <table className="ledger">
            <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th className="num">Billed</th><th className="num">Owes</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td><td>{c.phone}</td><td>{c.email}</td>
                  <td className="num">{money(c.billed)}</td>
                  <td className="num">{c.due > 0 ? <b>{money(c.due)}</b> : ''}</td>
                  <td className="row-actions">
                    <Link to={`/invoices?customer=${c.id}`}>Invoices</Link>
                    <button className="link" onClick={() => setEditing(c)}>Edit</button>
                    {isOwner && <button className="link low" onClick={() => remove(c)}>Remove</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <CustomerForm customer={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </section>
  );
}
