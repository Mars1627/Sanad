import { type FormEvent, useState } from 'react';
import { ApiError, NetworkError, signInOnline } from '../api.js';
import { useOnline } from '../hooks/useOnline.js';
import type { StorageHealth } from '../lib/storage-check.js';
import type { Db } from '../lib/store.js';
import { saveOnlineSignIn, type Unlocked, unlockOffline, VaultError } from '../lib/vault.js';

/**
 * Sign-in for the crew (US-01). With a signal it signs in with the engine; with no
 * signal it unlocks with the password last used on this tablet (SAD O-3).
 * `renewFor`: the sign-in expired, so this person must sign in again with a signal.
 */
export function SignIn(props: { db: Db; storage: StorageHealth | null; renewFor?: string; onUnlocked: (session: Unlocked) => void; onCancel?: () => void }) {
  const online = useOnline();
  const [username, setUsername] = useState(props.renewFor ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      props.onUnlocked(await signIn());
    } catch (e) {
      if (e instanceof VaultError) setError(e.message);
      else if (e instanceof NetworkError) setError('No connection. Signing in again needs a signal.');
      else if (e instanceof ApiError) setError(e.status === 401 ? 'Wrong username or password.' : e.message);
      else setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signIn(): Promise<Unlocked> {
    try {
      const login = await signInOnline(username, password);
      if (login.user.role !== 'paramedic') throw new Error('This app is for paramedics. Coordinators and supervisors use the web portal.');
      return await saveOnlineSignIn(props.db, login, password);
    } catch (e) {
      // No signal: unlock with the sign-in saved on this tablet, if allowed.
      if (e instanceof NetworkError && !props.renewFor) return unlockOffline(props.db, username, password);
      throw e;
    }
  }

  return (
    <main className="screen narrow">
      <h1 className="brand">RapidMed</h1>
      <p className="muted">{props.renewFor ? 'Your sign-in has expired. Sign in again to send your entries.' : 'Paramedic sign-in'}</p>
      {!online && !props.renewFor && (
        <p className="notice">No signal. You can still unlock with the password you last signed in with on this tablet.</p>
      )}
      {props.storage?.warning && <p className="notice">{props.storage.warning}</p>}
      <form onSubmit={submit} className="stack">
        <label>
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            readOnly={Boolean(props.renewFor)}
            required
          />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary big" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            Not now
          </button>
        )}
      </form>
    </main>
  );
}
