import { newDataKey, newKdfParams, open, passwordKey, seal, unwrapDataKey, wrapDataKey } from './crypto.js';

describe('per-user encryption', () => {
  it('seals and opens a value, with a new random IV every time', async () => {
    const key = await newDataKey();
    const a = await seal(key, { heart_rate: 120 });
    const b = await seal(key, { heart_rate: 120 });
    expect(a.data).not.toBe(b.data);
    expect(await open(key, a)).toEqual({ heart_rate: 120 });
  });

  it('opens the wrapped data key only with the right password', async () => {
    const kdf = newKdfParams(1000);
    const dataKey = await newDataKey();
    const wrapped = await wrapDataKey(dataKey, await passwordKey('right password', kdf));

    const opened = await unwrapDataKey(wrapped, await passwordKey('right password', kdf));
    expect(await open(opened, await seal(dataKey, 'vital signs'))).toBe('vital signs');
    await expect(unwrapDataKey(wrapped, await passwordKey('wrong password', kdf))).rejects.toThrow();
  });

  it("cannot open one crew member's data with another's key", async () => {
    const mine = await newDataKey();
    const theirs = await newDataKey();
    await expect(open(theirs, await seal(mine, 'private'))).rejects.toThrow();
  });
});
