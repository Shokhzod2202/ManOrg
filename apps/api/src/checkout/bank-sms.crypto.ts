import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** SHA-256 hex. Used for the webhook secret and for deduplicating a message. */
export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Same length, compared without leaking which byte differed. */
export function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** 32-byte key from the server secret. The webhook secret is never the key. */
export function bankSmsKey(material: string): Buffer {
  return createHash('sha256').update(`manorg-bank-sms-v1\0${material}`).digest();
}

/** AES-256-GCM. The result is not the secret and is safe to store. */
export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

/** Null when the ciphertext was not made with this key (for example after a key change). */
export function decryptSecret(payload: string, key: Buffer): string | null {
  try {
    const buf = Buffer.from(payload, 'base64url');
    if (buf.length < 12 + 16 + 1) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** HMAC-SHA256 hex of the raw request body, the value a phone puts in the signature header. */
export function signBody(secret: string, raw: Buffer): string {
  return createHmac('sha256', secret).update(raw).digest('hex');
}

export function newWebhookSecret(): string {
  return randomBytes(32).toString('base64url');
}
