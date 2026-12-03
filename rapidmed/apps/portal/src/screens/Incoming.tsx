import type { IncomingResponse, LoginResponse } from '@rapidmed/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getIncoming, NetworkError } from '../api.js';
import { PatientCard } from '../components/PatientCard.js';
import { useLiveEvents } from '../hooks/useLiveEvents.js';
import { clock } from '../lib/format.js';
import { shouldReload } from '../lib/live.js';

/**
 * Incoming patients for one hospital (US-07): each ambulance on its way, how urgent,
 * when it arrives and the latest vital signs, kept up to date by live events.
 */
export function Incoming({ session, hospitalId, onExpired }: { session: LoginResponse; hospitalId: string; onExpired: () => void }) {
  const [list, setList] = useState<IncomingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const incidentIds = useMemo(() => new Set(list?.patients.map((p) => p.incident_id) ?? []), [list]);
  const shown = useRef(incidentIds);
  shown.current = incidentIds;

  const load = useCallback(async () => {
    try {
      const fresh = await getIncoming(hospitalId, session.access_token);
      setList(fresh);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setError(e instanceof NetworkError ? 'No connection to RapidMed. Showing the last list received.' : e instanceof Error ? e.message : 'Could not load.');
    }
  }, [hospitalId, session.access_token, onExpired]);

  // Several events in a burst (a crew's batch of entries) cause one reload.
  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void load(), 250);
  }, [load]);

  useEffect(() => {
    setList(null);
    void load();
  }, [load]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);

  const live = useLiveEvents(
    (type, data) => {
      if (shouldReload(type, data, hospitalId, shown.current)) reloadSoon();
    },
    () => void load(),
  );

  const patients = list?.patients ?? [];
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Incoming patients</h2>
        <span className={`live ${live.state}`}>
          {live.state === 'live' ? '● Live' : live.state === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
        </span>
        {list && <span className="muted">Updated {clock(list.generated_at, true)}</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {list && patients.length === 0 && <p className="muted">No ambulance is on its way to this hospital.</p>}
      {patients.map((patient) => (
        <PatientCard key={patient.reservation_id} patient={patient} now={now} />
      ))}
    </section>
  );
}
