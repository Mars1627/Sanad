import type { LiveEvent } from '@rapidmed/contracts';
import type { AppConfig } from '../../platform/config.js';
import type { Database } from '../../platform/db/database.js';
import { OutboxRelay } from './outbox-relay.js';
import type { SseHub } from './sse-hub.js';

/** A stand-in for the outbox table: rows come out oldest first, DELETE removes them. */
function fakeDatabase(rows: Array<{ event_id: string; type: string; subject_id: string; data: unknown }>) {
  const table = [...rows];
  return {
    table,
    async query(sql: string, values?: unknown[]) {
      if (sql.startsWith('SELECT')) return { rows: table.slice(0, 100) };
      const ids = new Set(values![0] as string[]);
      for (let i = table.length - 1; i >= 0; i--) if (ids.has(table[i]!.event_id)) table.splice(i, 1);
      return { rows: [] };
    },
  };
}

const incident = (id: string) => ({ type: 'incident.changed', subject_id: id, data: { incident_id: id } });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('OutboxRelay', () => {
  it('sends waiting events oldest first, then removes them', async () => {
    const db = fakeDatabase([
      { event_id: '7', ...incident(uuid(1)) },
      { event_id: '8', ...incident(uuid(2)) },
    ]);
    const sent: LiveEvent[] = [];
    const hub = { publish: (event: LiveEvent) => sent.push(event) } as unknown as SseHub;
    const relay = new OutboxRelay(db as unknown as Database, hub, { outboxPollMs: 50 } as AppConfig);

    expect(await relay.relayOnce()).toBe(2);
    expect(sent.map((e) => [e.event_id, e.type, e.subject_id])).toEqual([
      ['7', 'incident.changed', uuid(1)],
      ['8', 'incident.changed', uuid(2)],
    ]);
    expect(db.table).toEqual([]);
    expect(await relay.relayOnce()).toBe(0);
  });

  it('removes an event that breaks its contract instead of sending it (IDs only, C8)', async () => {
    const db = fakeDatabase([{ event_id: '9', type: 'incident.changed', subject_id: 'x', data: { incident_id: uuid(3), heart_rate: 120 } }]);
    const sent: LiveEvent[] = [];
    const hub = { publish: (event: LiveEvent) => sent.push(event) } as unknown as SseHub;
    const relay = new OutboxRelay(db as unknown as Database, hub, { outboxPollMs: 50 } as AppConfig);

    await relay.relayOnce();
    expect(sent).toEqual([]);
    expect(db.table).toEqual([]);
  });
});
