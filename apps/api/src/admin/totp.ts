import { createHmac, randomBytes } from 'node:crypto';

// Les réglages que toutes les applications connaissent (RFC 6238) : SHA-1, 30 secondes, 6 chiffres.
const PERIOD = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Un secret en base32, comme les applications le demandent. */
export function newSecret(): string {
  let bits = '';
  for (const byte of randomBytes(20)) bits += byte.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g)!.map((five) => ALPHABET[parseInt(five, 2)]).join('');
}

function decode(secret: string): Buffer {
  const bits = [...secret].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
}

export const stepAt = (time: number) => Math.floor(time / 1_000 / PERIOD);

export function codeOf(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', decode(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Le moment auquel correspond ce code. Une horloge peut avoir 30 secondes d'écart. */
export function findStep(secret: string, code: string, now = Date.now()): number | null {
  const step = stepAt(now);
  return [step, step - 1, step + 1].find((s) => codeOf(secret, s) === code) ?? null;
}

/** Ce que contient le QR code. */
export function uriOf(secret: string, email: string): string {
  const query = new URLSearchParams({ secret, issuer: 'Notifications DVGroup' });
  // Certaines applications affichent les + à la place des espaces.
  return `otpauth://totp/${encodeURIComponent(`Notifications DVGroup:${email}`)}?${query.toString().replaceAll('+', '%20')}`;
}
