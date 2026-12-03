import { type FormEvent, useState } from 'react';
import type { Db } from '../lib/store.js';
import { checkPassword, type Unlocked } from '../lib/vault.js';

/**
 * Shown after 5 minutes without a touch (R-5). Saved entries keep sending while locked.
 * Another crew member can sign in instead; this person can unlock again later, even offline.
 */
export function LockScreen(props: { db: Db; session: Unlocked; pending: number; onUnlock: () => void; onSwitchUser: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const right = await checkPassword(props.db, props.session.user.user_id, password);
    setBusy(false);
    if (right) props.onUnlock();
    else setError('Wrong password.');
  }

  return (
    <main className="screen narrow">
      <h1 className="brand">Locked</h1>
      <p>
        <strong>{props.session.user.display_name}</strong>, enter your password to go on.
      </p>
      {props.pending > 0 && <p className="muted">{props.pending} saved entries keep sending while the tablet is locked.</p>}
      <form onSubmit={submit} className="stack">
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary big" disabled={busy}>
          Unlock
        </button>
        <button type="button" onClick={props.onSwitchUser}>
          Another crew member
        </button>
      </form>
    </main>
  );
}
