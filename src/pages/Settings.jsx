import { useEffect, useState } from 'react';
import { Check, Field, Modal, NumberInput, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import { download } from '../lib/csv.js';
import { dayKey, money } from '../lib/format.js';

const ACCENTS = [['#ffd21e', 'Tag yellow'], ['#ff6a3d', 'Tomato'], ['#5fd3a5', 'Mint'], ['#7cc4ff', 'Sky'], ['#1f3fd6', 'Cobalt'], ['#14181f', 'Black']];
const PAPERS = [['a4', 'A4'], ['a5', 'A5'], ['letter', 'US Letter'], ['80mm', 'Receipt roll, 80 mm'], ['58mm', 'Receipt roll, 58 mm']];
const LOCALES = ['en-LK', 'si-LK', 'ta-LK', 'en-IN', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'es-ES', 'pt-BR', 'ja-JP'];
const currencies = Intl.supportedValuesOf('currency');
const timezones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];
const nameOf = (type, code) => new Intl.DisplayNames('en', { type }).of(code);

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('That file could not be read.'));
  reader.readAsDataURL(file);
});

export default function Settings() {
  const { company, load, notify, fail } = useApp();
  const initial = { name: company.name, nextInvoice: company.nextInvoice, ...company.settings };
  const [edits, setEdits] = useState(null);
  const form = edits ?? initial;
  const [run, busy] = useAction(fail);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (key) => (value) => setEdits((e) => ({ ...(e ?? initial), [key]: value }));
  const bind = (key) => ({ value: form[key], onChange: (e) => set(key)(e.target.value) });
  const num = (key) => ({ value: form[key], onChange: set(key) });
  const options = (list, current) => [...new Set([current, ...list])];

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const { name, nextInvoice, ...settings } = form;
      const list = (items) => [...new Set(items.map((i) => i.trim()).filter(Boolean))];
      settings.paymentMethods = list(settings.paymentMethods);
      settings.units = list(settings.units);
      // Sales made since this page loaded have already moved the counter on.
      const current = nextInvoice === company.nextInvoice ? (await api.get('/session')).company.nextInvoice : nextInvoice;
      await api.put('/settings', { name, nextInvoice: current, settings });
      await load();
      setEdits(null);
      notify('Settings saved');
    });
  };
  const pickLogo = (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    run(async () => {
      if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Choose a PNG or JPEG image.');
      if (file.size > 500_000) throw new Error('Choose an image smaller than 500 KB.');
      set('logo')(await readFile(file));
    });
  };

  let sample = '';
  try {
    const { maximumFractionDigits: decimals } = new Intl.NumberFormat('en', { style: 'currency', currency: form.currency }).resolvedOptions();
    sample = money(1234567.5, { ...form, decimals });
  } catch { /* half-typed value */ }

  return (
    <div className="settings">
      <form className="sheet" onSubmit={save}>
        <div className="head"><h1>Settings</h1></div>
        <fieldset>
          <legend>Company</legend>
          <div className="fields">
          <Field label="Company name"><input {...bind('name')} required maxLength={120} /></Field>
          <Field label="Address"><textarea {...bind('address')} rows={3} maxLength={400} /></Field>
          <div className="grid two">
            <Field label="Phone"><input {...bind('phone')} maxLength={60} /></Field>
            <Field label="Email"><input {...bind('email')} type="email" maxLength={200} /></Field>
            <Field label="Website"><input {...bind('website')} maxLength={200} /></Field>
            <Field label="Tax registration number"><input {...bind('taxNo')} maxLength={60} /></Field>
          </div>
          <div className="logo-row">
            {form.logo ? <img src={form.logo} alt="Company logo" /> : <span className="muted">No logo</span>}
            <label className="button">{form.logo ? 'Change logo' : 'Add logo'}<input type="file" className="sr" accept="image/png,image/jpeg" onChange={pickLogo} /></label>
            {form.logo && <button type="button" onClick={() => set('logo')('')}>Remove</button>}
          </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>Money and region</legend>
          <div className="fields">
          <div className="grid two">
            <Field label="Currency" hint="Past invoices keep the currency they were made in">
              <select {...bind('currency')}>{options(currencies, form.currency).map((c) => <option key={c} value={c}>{c}, {nameOf('currency', c)}</option>)}</select>
            </Field>
            <Field label="Number and date style" hint={sample && `Looks like ${sample}`}>
              <select {...bind('locale')}>{options(LOCALES, form.locale).map((l) => <option key={l} value={l}>{nameOf('language', l)}</option>)}</select>
            </Field>
            <Field label="Time zone"><select {...bind('timezone')}>{options(timezones, form.timezone).map((t) => <option key={t}>{t}</option>)}</select></Field>
          </div>
          {form.currency !== company.settings.currency && <p className="notice">Prices are not converted. A product priced 100 {company.settings.currency} becomes 100 {form.currency}, and reports will cover {form.currency} invoices only.</p>}
          </div>
        </fieldset>

        <fieldset>
          <legend>Tax</legend>
          <div className="fields">
          <div className="grid two">
            <Field label="Tax name" hint="VAT, GST, Sales tax…"><input {...bind('taxLabel')} maxLength={20} /></Field>
            <Field label="Default rate %" hint="Each product can have its own"><NumberInput {...num('taxRate')} max={100} /></Field>
          </div>
          <Check label="Prices already include tax" checked={form.taxInclusive} onChange={set('taxInclusive')} />
          </div>
        </fieldset>

        <fieldset>
          <legend>Invoice</legend>
          <div className="fields">
          <div className="grid three">
            <Field label="Title"><input {...bind('invoiceTitle')} required maxLength={40} /></Field>
            <Field label="Paper"><select {...bind('paper')}>{PAPERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Days to pay" hint="For credit sales"><NumberInput {...num('dueDays')} max={365} /></Field>
            <Field label="Number starts with"><input {...bind('invoicePrefix')} maxLength={12} /></Field>
            <Field label="Digits"><NumberInput {...num('invoiceDigits')} min={1} max={10} /></Field>
            <Field label="Next number" hint={`${form.invoicePrefix}${String(form.nextInvoice).padStart(form.invoiceDigits, '0')}`}><NumberInput {...num('nextInvoice')} min={1} /></Field>
          </div>
          <Field label="Footer message"><input {...bind('footer')} maxLength={300} /></Field>
          <Field label="Terms"><textarea {...bind('terms')} rows={3} maxLength={1000} /></Field>
          <Check label="Show SKU under each item" checked={form.showSku} onChange={set('showSku')} />
          <Check label="Show who served the customer" checked={form.showCashier} onChange={set('showCashier')} />
          </div>
        </fieldset>

        <fieldset>
          <legend>Selling</legend>
          <div className="fields">
          <div className="grid two">
            <ListField label="Payment methods" value={form.paymentMethods} onChange={set('paymentMethods')} />
            <ListField label="Units" value={form.units} onChange={set('units')} />
          </div>
          <Check label="Cashiers can change prices, give discounts and add one-off items" checked={form.staffCanDiscount} onChange={set('staffCanDiscount')} />
          <Check label="Cashiers can take returns and give refunds" checked={form.staffCanRefund} onChange={set('staffCanRefund')} />
          <Check label="Allow selling more than is in stock" checked={form.allowNegativeStock} onChange={set('allowNegativeStock')} />
          </div>
        </fieldset>

        <fieldset>
          <legend>Colour</legend>
          <div className="fields">
          <div className="swatches">
            {ACCENTS.map(([hex, label]) => (
              <label key={hex} title={label}><input type="radio" name="accent" checked={form.accent === hex} onChange={() => set('accent')(hex)} /><span style={{ background: hex }} /><span className="sr">{label}</span></label>
            ))}
            <Field label="Your own"><input type="color" {...bind('accent')} /></Field>
          </div>
          </div>
        </fieldset>
        <div className="savebar">
          <span className="muted">{dirty ? 'You have unsaved changes' : 'Everything is saved'}</span>
          {dirty && <button type="button" onClick={() => setEdits(null)}>Undo changes</button>}
          <button className="primary" disabled={!dirty || busy}>Save settings</button>
        </div>
      </form>
      <Staff />
      <Records />
    </div>
  );
}

const ListField = ({ label, value, onChange }) => (
  <Field label={label} hint="One per line"><textarea rows={5} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} /></Field>
);

function Records() {
  const { company, settings, fail } = useApp();
  const [run, busy] = useAction(fail);
  const save = () => run(async () => {
    const data = await api.get('/export');
    const name = company.name.replace(/[^\p{L}\p{N}]+/gu, '-');
    download(`${name}-records-${dayKey(new Date(), settings.timezone)}.json`, JSON.stringify(data, null, 2), 'application/json');
  });
  return (
    <section className="sheet">
      <div className="head"><h2>Your records</h2><button disabled={busy} onClick={save}>Download all records</button></div>
      <p className="muted">One file with every product, customer, invoice, payment and return. Passwords are not included.</p>
    </section>
  );
}

function Staff() {
  const { user, fail } = useApp();
  const [people, setPeople] = useState([]);
  const [editing, setEditing] = useState(null);
  const refresh = () => api.get('/users').then(setPeople);
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
  }, [fail]);
  return (
    <section className="sheet staff">
      <div className="head"><h2>People</h2><button onClick={() => setEditing({})}>Add person</button></div>
      <ul className="rows">
        {people.map((p) => (
          <li key={p.id}>
            <span>{p.name}{p.id === user.id && ' (you)'}<small>{p.email}</small></span>
            <span className="muted">{p.active ? (p.role === 'owner' ? 'Owner' : 'Cashier') : 'Access removed'}</span>
            <button className="link" onClick={() => setEditing(p)}>Edit</button>
          </li>
        ))}
      </ul>
      <p className="muted">Cashiers can sell, take payments and manage customers. They cannot see cost prices, reports or settings, change stock, or void invoices. Returns and discounts follow the settings above.</p>
      {editing && <Person person={editing.id ? editing : null} self={editing.id === user.id} onClose={() => setEditing(null)} onSaved={refresh} />}
    </section>
  );
}

function Person({ person, self, onClose, onSaved }) {
  const { fail, notify } = useApp();
  const [form, setForm] = useState({ name: person?.name ?? '', email: person?.email ?? '', role: person?.role ?? 'cashier', active: person?.active ?? true, password: '' });
  const [run, busy] = useAction(fail);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { name, email, role, active, password } = form;
      if (person) await api.put(`/users/${person.id}`, { name, role, active, ...(password && { password }) });
      else await api.post('/users', { name, email, role, password });
      await onSaved();
      notify(person ? 'Changes saved' : `${name} can now sign in`);
      onClose();
    });
  };
  return (
    <Modal title={person ? `Edit ${person.name}` : 'Add person'} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Name"><input {...bind('name')} required maxLength={120} autoFocus /></Field>
        {!person && <Field label="Email"><input {...bind('email')} type="email" required autoComplete="off" /></Field>}
        {!self && (
          <>
            <Field label="Role"><select {...bind('role')}><option value="cashier">Cashier</option><option value="owner">Owner</option></select></Field>
            <Field label={person ? 'New password' : 'Password'} hint={person ? 'Leave blank to keep the current one' : 'At least 8 characters. Tell them in person.'}>
              <input {...bind('password')} type="password" minLength={8} required={!person} autoComplete="new-password" />
            </Field>
            {person && <Check label="Can sign in" checked={form.active} onChange={(active) => setForm({ ...form, active })} />}
          </>
        )}
        <div className="actions"><button className="primary" disabled={busy}>{person ? 'Save changes' : 'Add person'}</button></div>
      </form>
    </Modal>
  );
}
