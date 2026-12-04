import { createHash } from 'node:crypto';
import { type AkpPublicJwk, ML_DSA_65, akpThumbprint } from './akp-jwk.js';

describe('AKP key thumbprint (RFC 7638 with the members RFC 9964 names)', () => {
  const pub = Buffer.alloc(1952, 7).toString('base64url');

  it('hashes exactly {"alg","kty","pub"} in that order, with no spaces, as base64url', () => {
    const expected = createHash('sha256').update(`{"alg":"ML-DSA-65","kty":"AKP","pub":"${pub}"}`).digest('base64url');
    expect(akpThumbprint({ kty: 'AKP', alg: ML_DSA_65, pub })).toBe(expected);
    expect(expected).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('ignores the order of members and the members outside the three', () => {
    const shuffled = { pub, use: 'sig', kid: 'anything', alg: ML_DSA_65, kty: 'AKP' } as AkpPublicJwk;
    expect(akpThumbprint(shuffled)).toBe(akpThumbprint({ kty: 'AKP', alg: ML_DSA_65, pub }));
  });

  it('changes with the key', () => {
    const other = Buffer.alloc(1952, 8).toString('base64url');
    expect(akpThumbprint({ kty: 'AKP', alg: ML_DSA_65, pub: other })).not.toBe(akpThumbprint({ kty: 'AKP', alg: ML_DSA_65, pub }));
  });
});
