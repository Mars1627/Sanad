import type { LoginResponse } from '@rapidmed/contracts';
import { type FormEvent, useState } from 'react';
import { ApiError, NetworkError, signInOnline } from '../api.js';

export function SignIn({ onSignedIn }: { onSignedIn: (session: LoginResponse) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await signInOnline(username, password);
      if (session.user.role !== 'paramedic') {
        setError('This app is for paramedics. Coordinators and supervisors use the web portal.');
        return;
      }
      onSignedIn(session);
    } catch (e) {
      if (e instanceof NetworkError) setError('No connection. Signing in needs a signal.');
      else if (e instanceof ApiError) setError(e.message);
      else setError('Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen narrow">
      <h1 className="brand">RapidMed</h1>
      <p className="muted">Paramedic sign-in</p>
      <form onSubmit={submit} className="stack">
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary big" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
