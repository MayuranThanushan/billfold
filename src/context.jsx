import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './components/ui.jsx';
import { api, setSignedOutHandler } from './lib/api.js';
import { money, readableAccent } from './lib/format.js';
import { newId } from './lib/id.js';

const Context = createContext(null);
export const useApp = () => useContext(Context);
const PAPER = '#fbf8ee';

export function AppProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = loading, null = signed out
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState(null);
  const [question, setQuestion] = useState(null);

  const notify = useCallback((message, kind = 'good') => setToast({ message, kind, id: newId() }), []);
  const fail = useCallback((message) => notify(message, 'bad'), [notify]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.kind === 'bad' ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshProducts = useCallback(async () => {
    const rows = await api.get('/products');
    setProducts(rows);
    return rows;
  }, []);
  const refreshCustomers = useCallback(async () => setCustomers(await api.get('/customers')), []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const next = await api.get('/session');
      await Promise.all([refreshProducts(), refreshCustomers()]);
      setSession(next);
    } catch (err) {
      if (err.status === 401) setSession(null);
      else setLoadError(err.message);
    }
  }, [refreshProducts, refreshCustomers]);

  useEffect(() => {
    setSignedOutHandler(() => setSession(null));
    load();
  }, [load]);

  const accent = session?.company.settings.accent;
  useEffect(() => {
    const root = document.documentElement.style;
    if (!accent) return;
    const { fill, on, text } = readableAccent(accent, PAPER);
    root.setProperty('--accent', fill);
    root.setProperty('--on-accent', on);
    root.setProperty('--accent-text', text);
  }, [accent]);

  const value = useMemo(() => {
    const company = session?.company;
    const format = company && { ...company.settings, decimals: company.decimals };
    return {
      session,
      user: session?.user,
      company,
      settings: company?.settings,
      isOwner: session?.user.role === 'owner',
      money: (v) => money(v, format),
      products,
      customers,
      refreshProducts,
      refreshCustomers,
      load,
      loadError,
      notify,
      fail,
      confirm: (options) => new Promise((resolve) => setQuestion({ ...options, resolve })),
      logout: async () => {
        await api.post('/logout');
        setSession(null);
      },
    };
  }, [session, products, customers, refreshProducts, refreshCustomers, load, loadError, notify, fail]);

  const answer = (yes) => {
    question.resolve(yes);
    setQuestion(null);
  };

  return (
    <Context.Provider value={value}>
      {children}
      {question && (
        <Modal title={question.title} onClose={() => answer(false)}>
          <p>{question.body}</p>
          <div className="actions">
            <button onClick={() => answer(false)}>Cancel</button>
            <button className="danger" onClick={() => answer(true)}>{question.action}</button>
          </div>
        </Modal>
      )}
      {toast && <Toast key={toast.id} {...toast} onClose={() => setToast(null)} />}
    </Context.Provider>
  );
}

// A popover sits in the browser's top layer, so it shows above open dialogs.
function Toast({ message, kind, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current.matches(':popover-open')) ref.current.showPopover();
  }, []);
  return (
    <div ref={ref} popover="manual" className={`toast ${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>
      <span>{message}</span>
      <button className="icon" onClick={onClose} aria-label="Dismiss">×</button>
    </div>
  );
}
