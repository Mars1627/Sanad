import type { OutboxEntry } from '@rapidmed/contracts';
import { buildCases, casesToPurge } from './cases.js';

const incident = '11111111-1111-4111-8111-111111111111';
let seq = 0;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 10, minute)).toISOString();
function entry(e: Partial<OutboxEntry> & Pick<OutboxEntry, 'kind' | 'payload'>, minute: number): OutboxEntry {
  seq++;
  return { entry_id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`, seq, incident_id: incident, recorded_at: at(minute), ...e } as OutboxEntry;
}

describe('buildCases', () => {
  it('rebuilds a case from its entries, newest reading first, with what is sent and what is corrected', () => {
    seq = 0;
    const first = entry({ kind: 'vitals', payload: { values: { heart_rate: 250 } } }, 1);
    const entries = [
      entry({ kind: 'incident_opened', payload: {} }, 0),
      first,
      entry({ kind: 'triage', payload: { level: 2 } }, 2),
      entry({ kind: 'vitals', payload: { values: { heart_rate: 125 }, supersedes: first.entry_id } }, 3),
    ];
    const [view] = buildCases(entries, 2);
    expect(view).toMatchObject({ incident_id: incident, opened_at: at(0), triage_level: 2, waiting: 2 });
    expect(view!.readings.map((r) => [r.values.heart_rate, r.sent, r.corrected])).toEqual([
      [125, false, false],
      [250, true, true],
    ]);
  });

  it('purges a case 24 hours after handover, and only when nothing is waiting', () => {
    seq = 0;
    const entries = [entry({ kind: 'incident_opened', payload: {} }, 0), entry({ kind: 'handover', payload: { hospital_id: 'h-01' } }, 30)];
    const nextDay = new Date(Date.UTC(2026, 11, 9, 11, 0));
    expect(casesToPurge(buildCases(entries, 2), nextDay)).toHaveLength(1);
    expect(casesToPurge(buildCases(entries, 1), nextDay)).toHaveLength(0);
    expect(casesToPurge(buildCases(entries, 2), new Date(Date.UTC(2026, 11, 8, 12, 0)))).toHaveLength(0);
  });
});
