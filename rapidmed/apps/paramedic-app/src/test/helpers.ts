import 'fake-indexeddb/auto';
import type { LoginResponse, OutboxEntry, PostEntriesRequest, PostEntriesResponse } from '@rapidmed/contracts';
import { type Db, openStore } from '../lib/store.js';
import { saveOnlineSignIn, type Unlocked } from '../lib/vault.js';

/** A fresh tablet database for one test. */
export function freshDb(): Promise<Db> {
  return openStore(`test-${crypto.randomUUID()}`);
}

export function login(username: string, userId: string = crypto.randomUUID()): LoginResponse {
  return {
    access_token: `token-${username}`,
    token_type: 'Bearer',
    expires_at: new Date(Date.now() + 12 * 3_600_000).toISOString(),
    user: { user_id: userId, username, display_name: username, role: 'paramedic', hospital_id: null, ambulance_id: 'amb-01' },
  };
}

/** Signs a crew member in with a signal. Few PBKDF2 rounds, so tests run fast. */
export function signedIn(db: Db, username = 'paramedic1', password = 'rapidmed-demo'): Promise<Unlocked> {
  return saveOnlineSignIn(db, login(username), password, { iterations: 1000 });
}

/**
 * A stand-in for POST /entries that keeps the engine's rules: per tablet and person,
 * entries at or below ack_seq are skipped, the rest stored in order.
 */
export class FakeEngine {
  readonly stored: OutboxEntry[] = [];
  private readonly acks = new Map<string, number>();
  online = true;
  /** Store the batch, then lose the answer (the request timed out on the way back). */
  loseNextAnswer = false;

  async receive(body: PostEntriesRequest, token: string): Promise<PostEntriesResponse> {
    const { NetworkError } = await import('../api.js');
    if (!this.online) throw new NetworkError();
    const key = `${body.device_id}/${token}`;
    const ack = this.acks.get(key) ?? body.entries[0]!.seq - 1;
    const fresh = body.entries.filter((e) => e.seq > ack);
    this.stored.push(...fresh);
    const answer = { ack_seq: fresh.at(-1)?.seq ?? ack, applied: fresh.length, skipped: body.entries.length - fresh.length };
    this.acks.set(key, answer.ack_seq);
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new NetworkError();
    }
    return answer;
  }
}
