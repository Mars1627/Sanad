import type { PostEntriesRequest, PostEntriesResponse } from '@rapidmed/contracts';
import { ApiError, NetworkError } from '../api.js';
import { markAcked, pendingBatch, stream } from './outbox.js';
import type { Db } from './store.js';
import type { Unlocked } from './vault.js';

/**
 * Sends the outbox to the engine, oldest entry first (ADR-003, QAS-1).
 *
 * - One batch of up to 100 entries at a time, in number order. The engine answers
 *   ack_seq, and every entry up to it counts as stored. A lost answer is harmless:
 *   the same batch goes again and the engine skips what it already has.
 * - No signal: tries again after 1, 2, 4, 8 and then every 15 seconds, and at once
 *   when the browser says the signal is back, so a reconnect is seen within 15 s
 *   (QAS-1 asks for everything sent within 30 s of reconnecting).
 * - Only one tab sends a person's entries at a time (Web Locks).
 */

export type SyncState = 'idle' | 'waiting' | 'sending' | 'needs_sign_in' | 'refused';

export interface SyncStatus {
  state: SyncState;
  /** Entries not yet stored by the engine. */
  pending: number;
  lastSentAt: string | null;
  /** Why the engine refused, when state is 'refused'. */
  message: string | null;
}

export interface SyncOptions {
  db: Db;
  deviceId: string;
  /** The person whose entries to send, while they are signed in. */
  session: () => Unlocked | null;
  send: (body: PostEntriesRequest, token: string) => Promise<PostEntriesResponse>;
  onStatus?: (status: SyncStatus) => void;
  /** Set false in tests to drive runs by hand. */
  timers?: boolean;
}

export const BATCH_SIZE = 100;
export const MAX_RETRY_MS = 15_000;

export function retryDelayMs(failures: number): number {
  return Math.min(MAX_RETRY_MS, 1000 * 2 ** Math.max(0, failures - 1));
}

export class SyncEngine {
  private status: SyncStatus = { state: 'idle', pending: 0, lastSentAt: null, message: null };
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private readonly onOnline = () => this.kick();

  constructor(private readonly options: SyncOptions) {}

  start(): void {
    this.stopped = false;
    if (this.options.timers !== false) {
      globalThis.addEventListener?.('online', this.onOnline);
      this.tickTimer = setInterval(() => this.kick(), MAX_RETRY_MS);
    }
    this.kick();
  }

  stop(): void {
    this.stopped = true;
    globalThis.removeEventListener?.('online', this.onOnline);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  current(): SyncStatus {
    return this.status;
  }

  /** Try now (after a new entry, a reconnect, or an unlock). */
  kick(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.runUntilQuiet().finally(() => {
      this.running = null;
    });
  }

  /** Runs until nothing more can be sent now. Tests await this directly. */
  async runUntilQuiet(): Promise<void> {
    do {
      this.again = false;
      await withLock(`rapidmed-sync-${this.options.session()?.user.user_id ?? 'none'}`, () => this.drain());
    } while (this.again && !this.stopped);
  }

  private async drain(): Promise<void> {
    const session = this.options.session();
    if (!session) return;
    const { db, deviceId } = this.options;
    const userId = session.user.user_id;

    for (;;) {
      const batch = await pendingBatch(db, session, BATCH_SIZE);
      if (batch.length === 0) {
        this.failures = 0;
        return this.update({ state: 'idle', pending: 0, message: null });
      }
      await this.update({ state: 'sending', message: null });
      try {
        const answer = await this.options.send({ device_id: deviceId, entries: batch }, session.token);
        if (answer.ack_seq < batch[0]!.seq) {
          return this.update({ state: 'refused', message: `The engine did not store entry ${batch[0]!.seq}.` });
        }
        await markAcked(db, userId, answer.ack_seq);
        this.failures = 0;
        await this.update({ lastSentAt: new Date().toISOString() });
      } catch (error) {
        if (error instanceof NetworkError || (error instanceof ApiError && (error.status >= 500 || error.status === 429))) {
          this.failures++;
          this.scheduleRetry();
          return this.update({ state: 'waiting', message: null });
        }
        if (error instanceof ApiError && error.status === 401) return this.update({ state: 'needs_sign_in', message: null });
        return this.update({ state: 'refused', message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  private scheduleRetry(): void {
    if (this.options.timers === false || this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.kick(), retryDelayMs(this.failures));
  }

  private async update(change: Partial<SyncStatus>): Promise<void> {
    const session = this.options.session();
    const pending = session ? await pendingOf(this.options.db, session.user.user_id) : 0;
    this.status = { ...this.status, ...change, pending };
    this.options.onStatus?.(this.status);
  }
}

async function pendingOf(db: Db, userId: string): Promise<number> {
  const s = await stream(db, userId);
  return s.next_seq - 1 - s.ack_seq;
}

/** Runs `work` while holding a lock shared by every tab, or skips it if another tab holds it. */
async function withLock(name: string, work: () => Promise<void>): Promise<void> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return work();
  await locks.request(name, { ifAvailable: true }, async (lock) => {
    if (lock) await work();
  });
}
