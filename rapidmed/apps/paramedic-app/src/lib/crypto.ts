/**
 * Per-user encryption of everything the app keeps on the tablet (ADR-003, US-01, C7, R-5).
 * Only the browser's Web Cryptography API is used, so no keys or code leave the tablet.
 *
 * - Each crew member has their own random data key (AES-GCM, 256 bits).
 *   Every stored entry is encrypted with it.
 * - The data key is kept on the tablet only "wrapped": encrypted with a key made from
 *   the crew member's password (PBKDF2, SHA-256). Without the password it cannot be opened,
 *   and the password itself is never stored.
 * - The data key lives in memory only while that person is signed in.
 */

/** OWASP's 2023 advice for PBKDF2 with SHA-256. Tests pass a smaller number to run fast. */
export const PBKDF2_ITERATIONS = 600_000;

/** Encrypted bytes and the random number (IV) used for them, as base64 text for IndexedDB. */
export interface Sealed {
  iv: string;
  data: string;
}

export interface KdfParams {
  salt: string;
  iterations: number;
}

const subtle = () => globalThis.crypto.subtle;

export function newKdfParams(iterations = PBKDF2_ITERATIONS): KdfParams {
  return { salt: toBase64(globalThis.crypto.getRandomValues(new Uint8Array(16))), iterations };
}

/** The key that wraps the data key, made from the password. */
export async function passwordKey(password: string, params: KdfParams): Promise<CryptoKey> {
  const material = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(params.salt), iterations: params.iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

/** A new random data key. It can be exported only to be wrapped. */
export function newDataKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function wrapDataKey(dataKey: CryptoKey, wrappingKey: CryptoKey): Promise<Sealed> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await subtle().wrapKey('raw', dataKey, wrappingKey, { name: 'AES-GCM', iv });
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(wrapped)) };
}

/**
 * Opens the wrapped data key. Throws if the password was wrong (AES-GCM checks
 * its own tag, so a wrong key can never produce a wrong data key by accident).
 * The opened key cannot be exported again.
 */
export function unwrapDataKey(wrapped: Sealed, wrappingKey: CryptoKey): Promise<CryptoKey> {
  return subtle().unwrapKey(
    'raw',
    fromBase64(wrapped.data),
    wrappingKey,
    { name: 'AES-GCM', iv: fromBase64(wrapped.iv) },
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(dataKey: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, dataKey, plain);
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
}

export async function open<T>(dataKey: CryptoKey, sealed: Sealed): Promise<T> {
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(sealed.iv) }, dataKey, fromBase64(sealed.data));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
