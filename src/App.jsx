import { useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { Field, Modal, useAction } from './components/ui.jsx';
import { AppProvider, useApp } from './context.jsx';
import { api } from './lib/api.js';
import Auth from './pages/Auth.jsx';
import Customers from './pages/Customers.jsx';
import InvoiceDetail from './pages/InvoiceDetail.jsx';
import Invoices from './pages/Invoices.jsx';
import Reports from './pages/Reports.jsx';
import Sell from './pages/Sell.jsx';
import Settings from './pages/Settings.jsx';
import Stock from './pages/Stock.jsx';

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { session, company, user, isOwner, logout, load, loadError, fail } = useApp();
  const [changingPassword, setChangingPassword] = useState(false);
  if (loadError && !session) {
    return (
      <main className="splash">
        <p>{loadError}</p>
        <button className="primary" onClick={load}>Try again</button>
      </main>
    );
  }
  if (session === undefined) return <main className="splash"><p>Opening your books…</p></main>;
  if (!session) return <Auth />;

  const tabs = [
    ['/', 'Sell'],
    ['/stock', 'Stock'],
    ['/invoices', 'Invoices'],
    ['/customers', 'Customers'],
    isOwner && ['/reports', 'Reports'],
    isOwner && ['/settings', 'Settings'],
  ].filter(Boolean);

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">{company.name}</strong>
        <div className="account">
          <span>{user.name}</span>
          <button className="link" onClick={() => setChangingPassword(true)}>Password</button>
          <button className="link" onClick={() => logout().catch((e) => fail(e.message))}>Sign out</button>
        </div>
      </header>
      <nav className="tabs" aria-label="Main">
        {tabs.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>
        ))}
      </nav>
      <main className="page">
        <Routes>
          <Route path="/" element={<Sell key={user.id} />} />
          <Route path="/stock" element={<Stock />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/invoices/:id" element={<InvoiceDetail />} />
          <Route path="/customers" element={<Customers />} />
          {isOwner && <Route path="/reports" element={<Reports />} />}
          {isOwner && <Route path="/settings" element={<Settings />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {changingPassword && <PasswordDialog onClose={() => setChangingPassword(false)} />}
    </div>
  );
}

function PasswordDialog({ onClose }) {
  const { notify, fail } = useApp();
  const [form, setForm] = useState({ current: '', next: '' });
  const [run, busy] = useAction(fail);
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await api.put('/password', form);
      notify('Password changed. Other devices have been signed out.');
      onClose();
    });
  };
  return (
    <Modal title="Change password" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Current password">
          <input type="password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        </Field>
        <Field label="New password" hint="At least 8 characters">
          <input type="password" autoComplete="new-password" required minLength={8} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        </Field>
        <div className="actions"><button className="primary" disabled={busy}>Change password</button></div>
      </form>
    </Modal>
  );
}
