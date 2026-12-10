import { vi } from 'vitest';
import { ProblemException } from '../../platform/http/problem.js';
import { SanadRateLimiter } from './rate-limiter.js';

describe('SanadRateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows up to 57 consent calls immediately and reserves the last 3 slots for break-glass', async () => {
    let now = 1_000_000;
    const limiter = new SanadRateLimiter({ limit: 60, breakGlassSlots: 3, windowMs: 60_000, now: () => now });

    // 57 consent calls start immediately.
    for (let i = 0; i < 57; i += 1) {
      await limiter.acquire('consent');
    }

    // 58th consent call must wait.
    let consent58Done = false;
    const consent58 = limiter.acquire('consent').then(() => {
      consent58Done = true;
    });
    await Promise.resolve();
    expect(consent58Done).toBe(false);
    expect(limiter.waitingCount).toBe(1);

    // 3 break-glass calls still start immediately using the 3 reserved slots.
    await limiter.acquire('break_glass');
    await limiter.acquire('break_glass');
    await limiter.acquire('break_glass');
    expect(consent58Done).toBe(false);

    // Advance the sliding window so the first 57 calls expire; consent58 now proceeds.
    now += 60_000;
    vi.advanceTimersByTime(60_000);
    await consent58;
    expect(consent58Done).toBe(true);
    limiter.destroy();
  });

  it('lets a queued break-glass call jump ahead of queued consent calls', async () => {
    let now = 1_000_000;
    const limiter = new SanadRateLimiter({ limit: 4, breakGlassSlots: 1, windowMs: 10_000, now: () => now });

    // Fill all 4 slots (3 consent + 1 break-glass).
    await limiter.acquire('consent');
    await limiter.acquire('consent');
    await limiter.acquire('consent');
    await limiter.acquire('break_glass');

    const order: string[] = [];
    const c1 = limiter.acquire('consent').then(() => order.push('consent'));
    const bg1 = limiter.acquire('break_glass').then(() => order.push('break_glass'));

    // Window slides: break-glass must be released before consent.
    now += 10_000;
    vi.advanceTimersByTime(10_000);
    await Promise.all([c1, bg1]);
    expect(order).toEqual(['break_glass', 'consent']);
    limiter.destroy();
  });

  it('rejects with 503 SANAD_UNAVAILABLE and retry_after_s when the queue is full', async () => {
    const now = 1_000_000;
    const limiter = new SanadRateLimiter({
      limit: 2,
      breakGlassSlots: 0,
      windowMs: 60_000,
      maxWaiting: 1,
      now: () => now,
    });

    await limiter.acquire('consent');
    await limiter.acquire('consent');

    // First waiter fits in the queue (maxWaiting = 1).
    const waiting = limiter.acquire('consent');
    waiting.catch(() => undefined);

    // Second waiter exceeds maxWaiting -> immediate 503 with retry_after_s.
    await expect(limiter.acquire('consent')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ProblemException);
      const problem = err as ProblemException;
      expect(problem.getStatus()).toBe(503);
      expect(problem.body.code).toBe('SANAD_UNAVAILABLE');
      expect(typeof problem.body.retry_after_s).toBe('number');
      expect(problem.body.retry_after_s).toBeGreaterThanOrEqual(1);
      return true;
    });

    limiter.destroy();
  });

  it('rejects a waiter with 503 SANAD_UNAVAILABLE if maxWaitMs expires before a slot opens', async () => {
    let now = 1_000_000;
    const limiter = new SanadRateLimiter({
      limit: 1,
      breakGlassSlots: 0,
      windowMs: 60_000,
      maxWaitMs: 5_000,
      now: () => now,
    });

    await limiter.acquire('consent');
    const pending = limiter.acquire('consent');
    const assertion = expect(pending).rejects.toMatchObject({
      body: { code: 'SANAD_UNAVAILABLE' },
    });

    now += 5_000;
    vi.advanceTimersByTime(5_000);
    await assertion;
    limiter.destroy();
  });
});
