import { useState } from 'react';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { Field, Modal, useAction } from './ui.jsx';

export default function CustomerForm({ customer, onClose, onSaved }) {
  const { refreshCustomers, settings, fail, notify } = useApp();
  const [form, setForm] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    taxNo: customer?.taxNo ?? '',
  });
  const [run, busy] = useAction(fail);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const saved = customer ? await api.put(`/customers/${customer.id}`, form) : await api.post('/customers', form);
      await refreshCustomers();
      notify(customer ? 'Customer saved' : 'Customer added');
      onSaved?.(saved.id);
      onClose();
    });
  };
  return (
    <Modal title={customer ? 'Edit customer' : 'New customer'} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Name"><input {...bind('name')} required maxLength={200} autoFocus /></Field>
        <div className="grid two">
          <Field label="Phone"><input {...bind('phone')} type="tel" maxLength={60} /></Field>
          <Field label="Email"><input {...bind('email')} type="email" maxLength={200} /></Field>
        </div>
        <Field label="Address"><textarea {...bind('address')} rows={3} maxLength={400} /></Field>
        <Field label={`${settings.taxLabel} number`}><input {...bind('taxNo')} maxLength={60} /></Field>
        <div className="actions"><button className="primary" disabled={busy}>{customer ? 'Save customer' : 'Add customer'}</button></div>
      </form>
    </Modal>
  );
}
