import { useApp } from '../app-state.js';
import { clock } from '../lib/format.js';

/** Tells the crew, in one line, whether everything has reached the engine. */
export function SyncBadge() {
  const { sync, online, renewSignIn } = useApp();
  const waiting = `${sync.pending} ${sync.pending === 1 ? 'entry' : 'entries'}`;

  if (sync.state === 'needs_sign_in') {
    return (
      <div className="badge bad" role="status">
        Sign in again to send {waiting}
        <button className="small" onClick={renewSignIn}>
          Sign in
        </button>
      </div>
    );
  }
  if (sync.state === 'refused') {
    return (
      <div className="badge bad" role="status">
        Sending stopped: {sync.message}
      </div>
    );
  }
  if (sync.pending === 0) {
    return (
      <div className="badge ok" role="status">
        ✓ All sent{sync.lastSentAt ? ` · ${clock(sync.lastSentAt)}` : ''}
      </div>
    );
  }
  return (
    <div className="badge warn" role="status">
      {sync.state === 'sending' ? `Sending ${waiting}…` : `${waiting} saved here, waiting for a signal`}
      {!online && <span className="muted"> · no signal</span>}
    </div>
  );
}
