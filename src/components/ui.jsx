import { useEffect, useId, useRef, useState } from 'react';

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'modal wide' : 'modal'}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="modal-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>
      {children}
    </dialog>
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export const Check = ({ label, checked, onChange }) => (
  <label className="check">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);

// Keeps what is being typed (such as "1.") while reporting a real number.
export function NumberInput({ value, onChange, allowEmpty, min = 0, ...rest }) {
  const show = (v) => (v == null ? '' : String(v));
  const [text, setText] = useState(show(value));
  const parsed = text.trim() === '' ? (allowEmpty ? null : 0) : Number(text);
  useEffect(() => {
    if (parsed !== value) setText(show(value));
    // Only follow changes that come from outside this input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      {...rest}
      type="number"
      inputMode="decimal"
      step="any"
      min={min ?? undefined}
      value={text}
      onFocus={(e) => e.target.select()}
      onBlur={() => setText(show(value))}
      onWheel={(e) => e.target.blur()}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const n = next.trim() === '' ? (allowEmpty ? null : 0) : Number(next);
        if (n === null || (Number.isFinite(n) && (min == null || n >= min))) onChange(n);
      }}
    />
  );
}

export const Empty = ({ title, children }) => (
  <div className="empty">
    <h3>{title}</h3>
    {children}
  </div>
);

export const Badge = ({ state }) => <span className={`badge ${state.key}`}>{state.label}</span>;

// Runs an async action once at a time and reports any failure.
export function useAction(onError) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async (fn) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      return await fn();
    } catch (err) {
      onError(err.message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [run, busy];
}

// Shelf-label pricing: a big whole number with raised cents. Screen readers get
// the ordinary formatted amount.
export function Price({ value, format, className = '' }) {
  const parts = new Intl.NumberFormat(format.locale, {
    style: 'currency',
    currency: format.currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: format.decimals,
    maximumFractionDigits: format.decimals,
  }).formatToParts(value);
  return (
    <span className={`price ${className}`}>
      <span className="sr">{parts.map((p) => p.value).join('')}</span>
      <span aria-hidden="true">
        {parts.map((p, i) => {
          if (p.type === 'decimal' || (p.type === 'literal' && !p.value.trim())) return null;
          return p.type === 'fraction' || p.type === 'currency' ? <sup key={i}>{p.value}</sup> : p.value;
        })}
      </span>
    </span>
  );
}
