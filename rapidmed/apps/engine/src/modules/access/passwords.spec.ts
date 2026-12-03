import { hashPassword, verifyPassword } from './passwords.js';

describe('passwords', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('rapidmed-demo');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('rapidmed-demo', stored)).toBe(true);
    expect(await verifyPassword('rapidmed-demO', stored)).toBe(false);
  });

  it('salts every hash, so two users with the same password get different hashes', async () => {
    expect(await hashPassword('same')).not.toEqual(await hashPassword('same'));
  });

  it('refuses a stored value it does not understand', async () => {
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
  });
});
