import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { env } from '../config/env';
import { smallProductPhoto } from './product-thumb';
import { CONTENT_TYPES, parseKey, productThumbKey, thumbKey } from './storage-keys';

/**
 * Issue #13: a link's expiry is rounded up to a fixed window, so asking again within the window
 * gives the very same link and the browser's cache can answer. A link is valid for at least one
 * TTL and at most two.
 */
export function windowedExpiry(ttlSeconds: number, nowMs = Date.now()): number {
  const now = Math.floor(nowMs / 1000);
  return (Math.floor(now / ttlSeconds) + 2) * ttlSeconds;
}

interface Driver {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  read(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
}

/** Development and tests: files on local disk, served by FilesController behind a signature. */
class LocalDriver implements Driver {
  constructor(private readonly dir: string) {}

  async put(key: string, body: Buffer): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.file(key), body);
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await stat(this.file(key))).isFile();
    } catch {
      return false;
    }
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.file(key));
    } catch {
      return null;
    }
  }

  /** Size and modified time, without reading the bytes. Null when the file is not there. */
  async stat(key: string): Promise<{ size: number; mtime: Date; filePath: string } | null> {
    const filePath = this.file(key);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return null;
      return { size: info.size, mtime: info.mtime, filePath };
    } catch {
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    const expires = windowedExpiry(ttlSeconds);
    const signature = signFile(key, expires);
    return `${env().PUBLIC_API_URL}/api/v1/files/${key}?expires=${expires}&signature=${signature}`;
  }

  private file(key: string): string {
    if (!parseKey(key)) throw new Error('Invalid storage key');
    return path.join(this.dir, key);
  }
}

/** Production: a private S3-compatible bucket; links are presigned and short-lived. */
class S3Driver implements Driver {
  private readonly client: S3Client;

  constructor(private readonly bucket: string) {
    const e = env();
    this.client = new S3Client({
      region: e.STORAGE_REGION,
      ...(e.STORAGE_ENDPOINT ? { endpoint: e.STORAGE_ENDPOINT, forcePathStyle: true } : {}),
      ...(e.STORAGE_KEY && e.STORAGE_SECRET
        ? { credentials: { accessKeyId: e.STORAGE_KEY, secretAccessKey: e.STORAGE_SECRET } }
        : {}),
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return res.Body ? Buffer.from(await res.Body.transformToByteArray()) : null;
    } catch {
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  signedUrl(key: string, ttlSeconds: number): Promise<string> {
    // Issue #13: signed at the start of the window, so the link stays the same within it.
    const expires = windowedExpiry(ttlSeconds);
    const signingDate = new Date((expires - 2 * ttlSeconds) * 1000);
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: 2 * ttlSeconds,
      signingDate,
    });
  }
}

/** HMAC over key and expiry, with a key derived from the access-token secret. */
export function signFile(key: string, expires: number): string {
  return createHmac('sha256', `files:${env().JWT_ACCESS_SECRET}`)
    .update(`${key}:${expires}`)
    .digest('base64url');
}

export function verifyFileSignature(key: string, expires: number, signature: string): boolean {
  if (!Number.isInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(signFile(key, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Issue 165: a list of hundreds of pictures without a small copy does not ask the storage about
 * each one again on every visit. Copies made by the backfill job show after this long.
 */
const NO_THUMB_MS = 10 * 60 * 1000;

/** Private file storage for product pictures and, later, task photos (spec section 12). */
@Injectable()
export class StorageService {
  private readonly driver: Driver;

  constructor() {
    const e = env();
    if (e.STORAGE_DRIVER === 's3') {
      if (!e.STORAGE_BUCKET) throw new Error('STORAGE_BUCKET is required when STORAGE_DRIVER=s3');
      this.driver = new S3Driver(e.STORAGE_BUCKET);
    } else {
      this.driver = new LocalDriver(e.STORAGE_LOCAL_DIR);
    }
  }

  put(key: string, body: Buffer, contentType: string): Promise<void> {
    return this.driver.put(key, body, contentType);
  }

  exists(key: string): Promise<boolean> {
    return this.driver.exists(key);
  }

  /** Videos get a longer link (6 hours): players keep asking for parts while they play. */
  signedUrl(key: string, ttlSeconds?: number): Promise<string> {
    return this.driver.signedUrl(key, ttlSeconds ?? env().SIGNED_URL_TTL_SECONDS);
  }

  /** Only the local driver serves files through the API. */
  readLocal(key: string): Promise<Buffer | null> {
    return this.driver instanceof LocalDriver ? this.driver.read(key) : Promise.resolve(null);
  }

  /**
   * Where a local file sits, without reading it. The key is checked first, so the path cannot
   * leave the storage directory. Null on S3 (those links are not served here) and when missing.
   */
  localStat(key: string): Promise<{ size: number; mtime: Date; filePath: string } | null> {
    return this.driver instanceof LocalDriver ? this.driver.stat(key) : Promise.resolve(null);
  }

  /**
   * Stores a product picture and, when it can be made, the small copy beside it. The original
   * bytes are what `body` is; the copy is a new file.
   */
  async storeProductPhoto(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.put(key, body, contentType);
    const smallKey = productThumbKey(key);
    if (!smallKey) return;
    const small = await smallProductPhoto(body);
    if (!small) return;
    await this.put(smallKey, small, CONTENT_TYPES.webp);
    this.thumbs.add(smallKey);
    this.noThumb.delete(smallKey);
  }

  /**
   * A link to the small copy of a product picture, or null when that copy was never written.
   * The grid uses null to show the original instead.
   */
  async productThumbUrl(key: string): Promise<string | null> {
    const small = productThumbKey(key);
    if (!small) return null;
    if (!this.thumbs.has(small)) {
      if ((this.noThumb.get(small) ?? 0) > Date.now()) return null;
      if (!(await this.exists(small))) {
        this.noThumb.set(small, Date.now() + NO_THUMB_MS);
        return null;
      }
      this.thumbs.add(small);
      this.noThumb.delete(small);
    }
    return this.signedUrl(small);
  }

  /**
   * Decided 2026-12-12: removes a stored file. Only for files kept for a limited time (photos of
   * unregistered barcodes); a file that is already gone is fine.
   */
  remove(key: string): Promise<void> {
    return this.driver.remove(key);
  }

  /** A stored file's bytes, from either driver (the avatar backfill reads originals). */
  read(key: string): Promise<Buffer | null> {
    return this.driver.read(key);
  }

  /** Profile pictures whose small copy is known to exist (it never goes away once written). */
  private readonly thumbs = new Set<string>();

  /** Small copies that were not there, and until when that answer is kept. */
  private readonly noThumb = new Map<string, number>();

  /**
   * Issue #13: a link to a profile picture, to its small copy when there is one, else to the
   * original as uploaded.
   */
  async avatarUrl(key: string): Promise<string> {
    const small = thumbKey(key);
    if (small && (this.thumbs.has(small) || (await this.exists(small)))) {
      this.thumbs.add(small);
      return this.signedUrl(small);
    }
    return this.signedUrl(key);
  }
}
