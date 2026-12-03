import type { LoginResponse } from '@rapidmed/contracts';
import { type FormEvent, useState } from 'react';
import { ApiError, NetworkError, signIn } from '../api.js';

export function SignIn({ onSignedIn, notice }: { onSignedIn: (session: LoginResponse) => void; notice?: string | null }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await signIn(username, password);
      if (session.user.role === 'paramedic') {
        setError('Paramedics use the paramedic app on the ambulance tablet.');
        return;
      }
      onSignedIn(session);
    } catch (e) {
      if (e instanceof NetworkError) setError('No connection to RapidMed.');
      else if (e instanceof ApiError) setError(e.message);
      else setError('Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <h1 className="brand">RapidMed Portal</h1>
      <p className="muted">For hospital coordinators and dispatch supervisors</p>
      {notice && <p className="notice">{notice}</p>}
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
        <button className="primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
