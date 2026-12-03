import { CircuitBreaker } from './circuit-breaker.js';

describe('CircuitBreaker (ADR-004 (d))', () => {
  it('opens on the third failure in a row, not before', () => {
    const breaker = new CircuitBreaker(3, () => 1000);
    expect(breaker.recordFailure()).toBe(false);
    expect(breaker.recordFailure()).toBe(false);
    expect(breaker.allowsCalls()).toBe(true);
    expect(breaker.recordFailure()).toBe(true);
    expect(breaker.state).toBe('open');
    expect(breaker.allowsCalls()).toBe(false);
    expect(breaker.openSince).toBe(1000);
  });

  it('counts failures in a row only: a success in between starts again', () => {
    const breaker = new CircuitBreaker(3);
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.state).toBe('closed');
  });

  it('reports the opening once, and closes on the first success', () => {
    const breaker = new CircuitBreaker(3);
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    expect(breaker.recordFailure()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.state).toBe('closed');
    expect(breaker.openSince).toBeNull();
  });
});
