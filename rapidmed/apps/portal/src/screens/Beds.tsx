import type { BedType, HospitalCapacity, LoginResponse } from '@rapidmed/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getCapacity, NetworkError, updateCapacity } from '../api.js';
import { useLive } from '../hooks/live-context.js';
import { BED_NAMES, relative } from '../lib/format.js';
import { shouldReloadBeds } from '../lib/live.js';

/**
 * A hospital's beds (US-06): how many of each type are available, how many are held
 * for crews on their way, and how many are free. The hospital's coordinator sets
 * "available"; a supervisor sees it read-only. Live events keep it up to date.
 */
export function Beds({ session, hospitalId, onExpired }: { session: LoginResponse; hospitalId: string; onExpired: () => void }) {
  const canEdit = session.user.role === 'coordinator' && session.user.hospital_id === hospitalId;
  const [capacity, setCapacity] = useState<HospitalCapacity | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<BedType, string>>>({});
  const [saving, setSaving] = useState<BedType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const explain = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setError(e instanceof NetworkError ? 'No connection to RapidMed. Showing the last numbers received.' : e instanceof Error ? e.message : 'Could not load.');
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      setCapacity(await getCapacity(hospitalId, session.access_token));
      setNow(Date.now());
      setError(null);
    } catch (e) {
      explain(e);
    }
  }, [hospitalId, session.access_token, explain]);

  useEffect(() => {
    setCapacity(null);
    setDrafts({});
    void load();
  }, [load]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);

  useLive(
    (type, data) => {
      if (!shouldReloadBeds(type, data, hospitalId)) return;
      clearTimeout(reloadTimer.current);
      reloadTimer.current = setTimeout(() => void load(), 250);
    },
    () => void load(),
  );

  async function save(bedType: BedType) {
    const available = Number(drafts[bedType]);
    if (!Number.isInteger(available) || available < 0 || available > 10_000) {
      setError('Enter a whole number from 0 to 10000.');
      return;
    }
    setSaving(bedType);
    try {
      setCapacity(await updateCapacity(hospitalId, { bed_type: bedType, available }, session.access_token));
      setDrafts((current) => ({ ...current, [bedType]: undefined }));
      setNow(Date.now());
      setError(null);
    } catch (e) {
      explain(e);
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="panel" aria-label="Beds">
      <div className="panel-head">
        <h2>Beds</h2>
        {capacity && <span className="muted">{capacity.name}{canEdit ? '' : ' · read only'}</span>}
      </div>
      {capacity?.over_committed && (
        <p className="notice" role="alert">
          More beds are held for crews than are available. Crews on their way still count on them: free a bed or tell
          dispatch.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {capacity && (
        <table className="beds">
          <thead>
            <tr>
              <th>Bed type</th>
              <th>Available</th>
              <th>Held for crews</th>
              <th>Free</th>
              <th>Last change</th>
              {canEdit && <th aria-label="Save" />}
            </tr>
          </thead>
          <tbody>
            {capacity.beds.map((bed) => {
              const free = bed.available - bed.held;
              const draft = drafts[bed.bed_type];
              const changed = draft !== undefined && draft !== String(bed.available);
              return (
                <tr key={bed.bed_type} className={free < 0 ? 'over' : free === 0 ? 'full' : undefined}>
                  <td>{BED_NAMES[bed.bed_type]}</td>
                  <td>
                    {canEdit ? (
                      <input
                        type="number"
                        min={0}
                        max={10_000}
                        inputMode="numeric"
                        value={draft ?? String(bed.available)}
                        aria-label={`${BED_NAMES[bed.bed_type]}: available`}
                        onChange={(e) => setDrafts((current) => ({ ...current, [bed.bed_type]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && changed) void save(bed.bed_type);
                        }}
                      />
                    ) : (
                      bed.available
                    )}
                  </td>
                  <td>{bed.held}</td>
                  <td>
                    <strong>{free}</strong>
                  </td>
                  <td className="muted">
                    {bed.updated_at ? `${relative(bed.updated_at, now)}${bed.updated_by ? ` by ${bed.updated_by}` : ''}` : 'Not set yet'}
                  </td>
                  {canEdit && (
                    <td>
                      <button className="primary" disabled={!changed || saving !== null} onClick={() => void save(bed.bed_type)}>
                        {saving === bed.bed_type ? 'Saving…' : 'Save'}
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
