import { useEffect, useState } from 'react';
import { Field, useAction } from '../components/ui.jsx';
import { useApp } from '../context.jsx';
import { api } from '../lib/api.js';

export default function Auth() {
  const { load } = useApp();
  const [mode, setMode] = useState('login');
  const [allowSignup, setAllowSignup] = useState(false);
  const [form, setForm] = useState({ company: '', name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [run, busy] = useAction(setError);
  const isNew = mode === 'signup';

  useEffect(() => {
    api.get('/config').then((c) => setAllowSignup(c.allowSignup)).catch((e) => setError(e.message));
  }, []);

  const bind = (key) => ({ value: form[key], required: true, onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const submit = (e) => {
    e.preventDefault();
    setError('');
    run(async () => {
      if (isNew) {
        const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
        await api.post('/signup', { ...form, timezone: timeZone });
      } else await api.post('/login', { email: form.email, password: form.password });
      await load();
    });
  };

  return (
    <main className="auth">
      <p className="wordmark" aria-hidden="true">Billfold</p>
      <form className="sheet" onSubmit={submit}>
        <h1>{isNew ? 'Set up your company' : 'Sign in'}</h1>
        {isNew && (
          <>
            <Field label="Company name"><input {...bind('company')} autoComplete="organization" maxLength={120} /></Field>
            <Field label="Your name"><input {...bind('name')} autoComplete="name" maxLength={120} /></Field>
          </>
        )}
        <Field label="Email"><input {...bind('email')} type="email" autoComplete="username" /></Field>
        <Field label="Password" hint={isNew ? 'At least 8 characters' : ''}>
          <input {...bind('password')} type="password" minLength={isNew ? 8 : undefined} autoComplete={isNew ? 'new-password' : 'current-password'} />
        </Field>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="primary big" disabled={busy}>{isNew ? 'Create company' : 'Sign in'}</button>
        {allowSignup && (
          <button type="button" className="link" onClick={() => { setMode(isNew ? 'login' : 'signup'); setError(''); }}>
            {isNew ? 'I already have an account' : 'Set up a new company'}
          </button>
        )}
      </form>
    </main>
  );
}
