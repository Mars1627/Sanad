import type { AuditRecord, LoginResponse } from '@rapidmed/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, listAuditRecords } from '../api.js';

const RANGE_OPTIONS = [
  { label: 'Last 24 hours', days: 1 },
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
];

/**
 * Supervisor break-glass review panel (US-13, QAS-5 — owner: Marwan).
 * Displays tamper-evident hash-chained access records, newest first.
 */
export function BreakGlassReview({ session, onExpired }: { session: LoginResponse; onExpired: () => void }) {
  const [days, setDays] = useState(7);
  const [flaggedOnly, setFlaggedOnly] = useState(true);
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const to = new Date(Date.now() + 60_000).toISOString();
    const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    try {
      const res = await listAuditRecords({ from, to, flagged_only: flaggedOnly }, session.access_token);
      setRecords(res.records);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not load audit records.');
    } finally {
      setLoading(false);
    }
  }, [days, flaggedOnly, session.access_token, onExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="panel">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Break-glass review</h2>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Date range">
          {RANGE_OPTIONS.map((opt) => (
            <option key={opt.days} value={opt.days}>
              {opt.label}
            </option>
          ))}
        </select>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6, fontWeight: 500 }}>
          <input
            type="checkbox"
            checked={flaggedOnly}
            onChange={(e) => setFlaggedOnly(e.target.checked)}
            style={{ minHeight: 'auto', width: 18, height: 18 }}
          />
          Break-glass only
        </label>
        <button type="button" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
        <span className="muted" style={{ marginLeft: 'auto' }}>
          {records.length} {records.length === 1 ? 'record' : 'records'}
        </span>
      </div>

      {error && <p className="error">{error}</p>}

      {!error && !loading && records.length === 0 && (
        <p className="muted">No matching patient-history accesses in this period.</p>
      )}

      {records.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '2px solid var(--line)' }}>
                <th style={{ padding: '8px 6px' }}>#</th>
                <th style={{ padding: '8px 6px' }}>Time</th>
                <th style={{ padding: '8px 6px' }}>Paramedic</th>
                <th style={{ padding: '8px 6px' }}>Ambulance</th>
                <th style={{ padding: '8px 6px' }}>Patient</th>
                <th style={{ padding: '8px 6px' }}>Access</th>
                <th style={{ padding: '8px 6px' }}>Reason</th>
                <th style={{ padding: '8px 6px' }}>Hash</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.seq} style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '8px 6px' }}>{r.seq}</td>
                  <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString()}</td>
                  <td style={{ padding: '8px 6px' }}>{r.user_id}</td>
                  <td style={{ padding: '8px 6px' }}>{r.ambulance_id ?? '–'}</td>
                  <td style={{ padding: '8px 6px', fontWeight: 600 }}>{r.patient_ref}</td>
                  <td style={{ padding: '8px 6px' }}>
                    {r.access === 'break_glass' ? (
                      <span
                        style={{
                          color: '#fff',
                          background: 'var(--red)',
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: '0.8rem',
                          fontWeight: 700,
                        }}
                      >
                        Break-glass
                      </span>
                    ) : (
                      <span>Consent</span>
                    )}
                  </td>
                  <td style={{ padding: '8px 6px' }}>{r.reason ?? <span className="muted">–</span>}</td>
                  <td style={{ padding: '8px 6px', fontFamily: 'monospace', fontSize: '0.82rem' }} title={r.hash}>
                    {r.hash.slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
