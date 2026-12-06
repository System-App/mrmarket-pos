// PIN and recovery-key hashing with PBKDF2-SHA256 (Web Crypto).

const ITERATIONS = 150_000;
const enc = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

export function randomHex(bytes = 16): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a);
}

export async function pbkdf2(secret: string, saltHex: string, iterations = ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return toHex(bits);
}

export interface SecretHash {
  salt: string;
  hash: string;
  iterations: number;
}

export async function hashSecret(secret: string): Promise<SecretHash> {
  const salt = randomHex(16);
  return { salt, hash: await pbkdf2(secret, salt), iterations: ITERATIONS };
}

/** Constant-time comparison of two hex strings. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySecret(secret: string, stored: SecretHash): Promise<boolean> {
  const hash = await pbkdf2(secret, stored.salt, stored.iterations);
  return safeEqual(hash, stored.hash);
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

/** PINs too easy to guess are refused. */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true; // 0000, 111111
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  return asc.includes(pin) || desc.includes(pin);
}

// Recovery keys avoid look-alike characters (0/O, 1/I/L).
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRecoveryKey(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += KEY_ALPHABET[b % KEY_ALPHABET.length];
  return s.match(/.{4}/g)!.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return toHex(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
}
