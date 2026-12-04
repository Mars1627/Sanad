import tls from 'node:tls';

/**
 * How the engine's own TLS connections are protected (SAD Section 4.1, ADR-005, ADR-009).
 *
 * Every TLS connection the engine opens (Sanad, Google Routes, Firebase, a database with TLS)
 * uses TLS 1.3 and a hybrid key exchange: classical X25519 or P-256 together with ML-KEM-768
 * (FIPS 203), as RFC 10024 defines. A recording of the traffic stays unreadable unless both
 * parts are broken, so patient data sent today cannot be decrypted later by a quantum computer.
 * A server that offers neither group is refused, as Sanad refuses a client that offers neither.
 */
export const HYBRID_GROUPS = ['X25519MLKEM768', 'SecP256r1MLKEM768'] as const;

export const TLS_POLICY = {
  minVersion: 'TLSv1.3',
  /** OpenSSL's list of key exchange groups, most preferred first. */
  groups: HYBRID_GROUPS.join(':'),
} as const;

/** Whether this Node.js has the hybrid groups (OpenSSL 3.5 or later, as in Node.js 24). */
export function supportsHybridGroups(): boolean {
  try {
    tls.createSecureContext({ minVersion: TLS_POLICY.minVersion, ecdhCurve: TLS_POLICY.groups });
    return true;
  } catch {
    return false;
  }
}

/**
 * Makes the policy the default for every TLS connection this process opens, including fetch().
 * Returns false, and changes nothing, when this Node.js cannot offer the hybrid groups.
 */
export function applyTlsPolicy(): boolean {
  if (!supportsHybridGroups()) return false;
  tls.DEFAULT_MIN_VERSION = TLS_POLICY.minVersion;
  tls.DEFAULT_ECDH_CURVE = TLS_POLICY.groups;
  return true;
}
