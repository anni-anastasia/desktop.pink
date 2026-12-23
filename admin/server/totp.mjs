// One-time codes: RFC 6238 with SHA-1, 6 digits and 30 seconds, because that is what all apps support.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD = 30_000;

export const stepOf = (time) => Math.floor(time / PERIOD);

export function base32(bytes) {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map((b) => ALPHABET[Number.parseInt(b.padEnd(5, '0'), 2)]).join('');
}

export function fromBase32(text) {
  let bits = '';
  for (const c of text) {
    const n = ALPHABET.indexOf(c);
    if (n < 0) throw new Error('Not base32');
    bits += n.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
}

export const newSecret = () => base32(randomBytes(20));

export function codeAt(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const n = mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff;
  return String(n % 10 ** digits).padStart(digits, '0');
}

// Returns the step the code belongs to, or null. Steps up to "last" are used up.
export function findStep(secret, code, time, last = -1) {
  if (!/^\d{6}$/.test(code)) return null;
  const now = stepOf(time);
  let found = null;
  for (const step of [now - 1, now, now + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)) && step > last) found = step;
  }
  return found;
}

export const otpauth = (secret) =>
  `otpauth://totp/desktop.pink:admin?secret=${secret}&issuer=desktop.pink&algorithm=SHA1&digits=6&period=30`;
