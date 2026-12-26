import { useState } from 'react';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';
import CameraScanner from './CameraScanner.jsx';
import { Check, Field, Modal, NumberInput, useAction } from './ui.jsx';

// EAN-13 in the "2" range, which is reserved for a shop's own labels.
function inStoreBarcode() {
  const digits = [2, ...crypto.getRandomValues(new Uint8Array(11)).map((b) => b % 10)];
  const sum = digits.reduce((a, d, i) => a + d * (i % 2 ? 3 : 1), 0);
  return digits.join('') + ((10 - (sum % 10)) % 10);
}

export default function ProductForm({ product, barcode, onClose, onSaved }) {
  const { products, settings, refreshProducts, notify, fail } = useApp();
  const [form, setForm] = useState({
    name: product?.name ?? '',
    sku: product?.sku ?? '',
    barcode: product?.barcode ?? barcode ?? '',
    category: product?.category ?? '',
    unit: product?.unit ?? settings.units[0],
    price: product?.price ?? 0,
    cost: product?.cost ?? 0,
    taxRate: product?.taxRate ?? null,
    trackStock: product?.trackStock ?? true,
    lowStock: product?.lowStock ?? 0,
    ...(!product && { stock: 0 }),
  });
  const [scanning, setScanning] = useState(false);
  const [run, busy] = useAction(fail);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const bind = (key) => ({ value: form[key], onChange: (e) => set(key)(e.target.value) });
  const num = (key) => ({ value: form[key], onChange: set(key) });
  const units = [...new Set([...settings.units, form.unit])];
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))].sort();

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const saved = product ? await api.put(`/products/${product.id}`, form) : await api.post('/products', form);
      const rows = await refreshProducts();
      notify(product ? 'Product saved' : 'Product added');
      onSaved?.(rows.find((p) => p.id === saved.id));
      onClose();
    });
  };

  return (
    <Modal title={product ? 'Edit product' : 'New product'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <Field label="Name"><input {...bind('name')} required maxLength={200} autoFocus /></Field>
        <div className="grid two">
          <div className="field">
            <label className="label" htmlFor="barcode">Barcode</label>
            <div className="joined">
              <input
                id="barcode"
                {...bind('barcode')}
                maxLength={64}
                // Scanners press Enter; that should not submit a half-filled form.
                onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              />
              <button type="button" onClick={() => setScanning(true)}>Camera</button>
              <button type="button" onClick={() => set('barcode')(inStoreBarcode())}>Create</button>
            </div>
          </div>
          <Field label="SKU"><input {...bind('sku')} maxLength={64} /></Field>
        </div>
        <div className="grid two">
          <Field label="Category">
            <input {...bind('category')} list="categories" maxLength={80} />
            <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Unit"><select {...bind('unit')}>{units.map((u) => <option key={u}>{u}</option>)}</select></Field>
        </div>
        <div className="grid three">
          <Field label={`Selling price (${settings.currency})`} hint={settings.taxInclusive ? `Includes ${settings.taxLabel}` : `Before ${settings.taxLabel}`}>
            <NumberInput {...num('price')} required />
          </Field>
          <Field label={`Cost price (${settings.currency})`} hint="Used for profit"><NumberInput {...num('cost')} /></Field>
          <Field label={`${settings.taxLabel} %`} hint="Blank uses the default">
            <NumberInput {...num('taxRate')} allowEmpty max={100} placeholder={String(settings.taxRate)} />
          </Field>
        </div>
        <Check label="Keep count of stock" checked={form.trackStock} onChange={set('trackStock')} />
        {form.trackStock && (
          <div className="grid two">
            {!product && <Field label="Quantity in stock now"><NumberInput {...num('stock')} /></Field>}
            <Field label="Warn when stock falls to"><NumberInput {...num('lowStock')} /></Field>
          </div>
        )}
        <div className="actions"><button className="primary" disabled={busy}>{product ? 'Save product' : 'Add product'}</button></div>
      </form>
      {scanning && <CameraScanner onClose={() => setScanning(false)} onScan={(code) => { set('barcode')(code); setScanning(false); }} />}
    </Modal>
  );
}
