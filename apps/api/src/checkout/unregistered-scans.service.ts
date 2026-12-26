import { Injectable, Logger } from '@nestjs/common';
import { AuditService, actorFor } from '../audit/audit.service';
import { ClientService } from '../client/client.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type Prisma } from '../generated/prisma/client';
import { barcodeForms, validGtin } from '../market/gtin';
import { NotificationsService } from '../notifications/notifications.service';
import { CONTENT_TYPES, newKey, sniffImage } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import { type UnregisteredScanInput } from './checkout.schemas';
import { settingsFor } from './core';

/**
 * Decided 2026-12-12 (owner): a barcode a shopper scans that matches no product of the store is
 * reported to the store's admins by itself, with a photo of the barcode and what the scan read,
 * so they can register the product later. The shopper is never asked and sees nothing more than
 * the usual message. Repeat scans of one barcode make one report with a count; admins hear about
 * a report once, and again only when a new scan opens it after it was closed.
 */

/** Reports a shopper may add to a store in an hour; scans past it are left out quietly. */
export const SCANS_PER_HOUR = 30;
/** The same shopper scanning the same barcode again within this time counts once. */
export const SAME_SHOPPER_MS = 10 * 60_000;
/** Photos kept per report, newest first. */
export const PHOTOS_KEPT = 3;
/** Largest photo taken; the phone sends a small JPEG of the scan frame (about 20 to 60 KB). */
export const MAX_SCAN_PHOTO_BYTES = 300 * 1024;
/** Photos of a closed report are removed this long after it was closed. */
export const CLOSED_PHOTO_DAYS = 30;
/** Photos of a report nobody scanned for this long are removed; sightings are kept as long. */
export const QUIET_DAYS = 90;

const DAY_MS = 24 * 60 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
/**
 * Decided 2026-12-15 (owner: guest mode): guests report unknown barcodes too. Their sightings are
 * kept under this one id, so together they share one shopper's limit per store and hour.
 */
export const GUEST_SHOPPER = '00000000-0000-4000-8000-00000000c0de';

/** One report per item: a shop barcode with or without leading zeros is the same barcode. */
export function reportCode(raw: string): string {
  const code = raw.trim();
  return /^\d{8,14}$/.test(code) && validGtin(code) ? code.replace(/^0+/, '') || code : code;
}

/** What the phone says it read and sent, kept only where it has the expected shape. */
export interface ScanRead {
  raw: string;
  format: string | null;
  source: 'camera' | 'typed' | 'app';
  /** The forms the phone looked the code up under. */
  forms: string[];
  /** The forms the server looks a code up under. */
  serverForms: string[];
  sent: Record<string, string | number> | null;
  answer: { status: number | null; code: string | null; message: string | null } | null;
  /** Sent by a guest without an account (decided 2026-12-15, owner: guest mode). */
  guest?: true;
}

/** Text of at most `max` characters, with control characters left out. */
const short = (v: unknown, max: number) =>
  typeof v === 'string' && v.length <= max
    ? [...v].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('')
    : null;

/** Reads the phone's `details` field (JSON); anything unexpected is left out. */
export function readDetails(
  details: string | undefined,
): Pick<ScanRead, 'forms' | 'sent' | 'answer'> {
  let d: unknown;
  try {
    d = details ? JSON.parse(details) : null;
  } catch {
    d = null;
  }
  const o = d && typeof d === 'object' && !Array.isArray(d) ? (d as Record<string, unknown>) : {};
  const forms = Array.isArray(o.forms)
    ? o.forms
        .map((f) => short(f, 64))
        .filter((f): f is string => !!f)
        .slice(0, 20)
    : [];
  let sent: Record<string, string | number> | null = null;
  if (o.sent && typeof o.sent === 'object' && !Array.isArray(o.sent)) {
    sent = {};
    for (const [k, v] of Object.entries(o.sent as Record<string, unknown>).slice(0, 5)) {
      if (!/^\w{1,32}$/.test(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) sent[k] = v;
      else if (short(v, 100) !== null) sent[k] = short(v, 100)!;
    }
  }
  const a = o.answer && typeof o.answer === 'object' ? (o.answer as Record<string, unknown>) : null;
  const answer = a
    ? {
        status: typeof a.status === 'number' && Number.isInteger(a.status) ? a.status : null,
        code: short(a.code, 64),
        message: short(a.message, 300),
      }
    : null;
  return { forms, sent, answer };
}

@Injectable()
export class UnregisteredScansService {
  private readonly logger = new Logger(UnregisteredScansService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // The shopper's phone
  // ---------------------------------------------------------------------------------------------

  /**
   * Takes a report from the shopper's phone. Always answers the same, whether or not it was kept,
   * so the phone shows nothing and the limits cannot be probed.
   */
  /**
   * A client's report, or with no user (decided 2026-12-15, owner: guest mode) a guest's: the
   * store must take guests, the report is kept without a person and marked as a guest's.
   */
  async report(
    userId: string | null,
    storeId: string,
    input: UnregisteredScanInput,
    photo: Express.Multer.File | undefined,
  ): Promise<{ received: true }> {
    if (!UUID.test(storeId)) throw Errors.notFound('Store');
    const raw = input.code.trim();
    const removed: string[] = [];
    const shopper = userId ?? GUEST_SHOPPER;
    if (!userId && !(await this.clients.openToGuests(storeId))) throw Errors.notFound('Store');
    await this.db.run({ organizationId: storeId, userId }, async (tx) => {
      if (userId) {
        const profile = await tx.clientProfile.findUnique({ where: { userId } });
        if (!profile) {
          throw Errors.forbidden('This is for client accounts. Sign up as a client to shop.');
        }
        const sc = await tx.storeClient.findFirst({
          where: { organizationId: storeId, userId, leftAt: null },
          select: { id: true },
        });
        if (!sc) throw Errors.notFound('Store');
      }
      // Decided 2026-12-12 (owner): an admin turned the reports off; nothing is kept.
      if (!(await settingsFor(tx, storeId)).unregisteredReports) return;
      // The store has the barcode (the phone's list was old, or it was just registered).
      if (await this.clients.findByCode(tx, storeId, raw)) return;
      const now = new Date();
      const lastHour = await tx.unregisteredScanSighting.count({
        where: {
          organizationId: storeId,
          userId: shopper,
          at: { gte: new Date(now.getTime() - 3600_000) },
        },
      });
      if (lastHour >= SCANS_PER_HOUR) return;

      const read: ScanRead = {
        raw,
        format: input.format ?? null,
        source: input.source,
        ...readDetails(input.details),
        serverForms: barcodeForms(raw),
        ...(userId ? {} : { guest: true as const }),
      };
      const code = reportCode(raw);
      const json = read as unknown as Prisma.InputJsonObject;
      const created =
        (
          await tx.unregisteredScan.createMany({
            data: [
              {
                organizationId: storeId,
                code,
                lastRead: json,
                lastUserId: userId,
                firstSeenAt: now,
                lastSeenAt: now,
              },
            ],
            skipDuplicates: true,
          })
        ).count === 1;
      const row = await tx.unregisteredScan.findUniqueOrThrow({
        where: { organizationId_code: { organizationId: storeId, code } },
      });
      const reopened = !created && row.status !== 'open';
      const again =
        !created &&
        !reopened &&
        (await tx.unregisteredScanSighting.count({
          where: {
            reportId: row.id,
            userId: shopper,
            at: { gte: new Date(now.getTime() - SAME_SHOPPER_MS) },
          },
        })) > 0;
      // The same shopper holding the same item again: counted once, a photo kept only if none.
      if (again && row.photoKeys.length) return;

      let photoKeys = row.photoKeys;
      const pic = this.photo(photo);
      if (pic && (!again || !row.photoKeys.length)) {
        const key = newKey(storeId, 'scan', pic.ext);
        await this.storage.put(key, pic.buffer, CONTENT_TYPES[pic.ext]);
        photoKeys = [key, ...row.photoKeys].slice(0, PHOTOS_KEPT);
        removed.push(...row.photoKeys.slice(PHOTOS_KEPT - 1));
      }
      if (again) {
        await tx.unregisteredScan.update({ where: { id: row.id }, data: { photoKeys } });
        return;
      }
      const updated = await tx.unregisteredScan.update({
        where: { id: row.id },
        data: {
          photoKeys,
          ...(created
            ? {}
            : {
                scanCount: reopened ? 1 : { increment: 1 },
                lastSeenAt: now,
                lastRead: json,
                lastUserId: userId,
              }),
          ...(reopened
            ? {
                status: 'open',
                round: { increment: 1 },
                firstSeenAt: now,
                productId: null,
                resolvedAt: null,
                resolvedById: null,
              }
            : {}),
        },
      });
      await tx.unregisteredScanSighting.create({
        data: {
          organizationId: storeId,
          reportId: row.id,
          userId: shopper,
          source: input.source,
          at: now,
        },
      });
      if (created || reopened) {
        await this.notifications.notify(tx, {
          organizationId: storeId,
          userIds: await this.notifications.adminsAndManagers(tx, storeId),
          type: 'checkout.unregistered_scan',
          payload: { reportId: row.id, code: raw },
          dedupeKey: `unregistered_scan:${row.id}:${updated.round}`,
        });
      }
    });
    await this.removeFiles(removed);
    return { received: true };
  }

  /** A picture the phone sent, checked by its first bytes; anything else is left out. */
  private photo(file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length || file.size > MAX_SCAN_PHOTO_BYTES) return null;
    const ext = sniffImage(file.buffer);
    return ext ? { buffer: file.buffer, ext } : null;
  }

  // ---------------------------------------------------------------------------------------------
  // The store's admins
  // ---------------------------------------------------------------------------------------------

  /**
   * Reports, newest scan first. An open report whose barcode the store has registered since is
   * marked registered as it is read, with the product it now finds.
   */
  list(user: AuthUser, org: OrgContext, status: 'open' | 'closed') {
    return this.run(user, org, async (tx) => {
      const storeId = org.organizationId;
      const rows = await tx.unregisteredScan.findMany({
        where: {
          organizationId: storeId,
          status: status === 'open' ? 'open' : { in: ['registered', 'dismissed'] },
        },
        orderBy: status === 'open' ? { lastSeenAt: 'desc' } : { resolvedAt: 'desc' },
        take: 100,
      });
      const out = [];
      for (const r of rows) {
        let row = r;
        if (r.status === 'open') {
          const hit = await this.clients.findByCode(tx, storeId, readOf(r.lastRead).raw || r.code);
          if (hit) {
            row = await tx.unregisteredScan.update({
              where: { id: r.id },
              data: { status: 'registered', productId: hit.productId, resolvedAt: new Date() },
            });
            if (status === 'open') continue;
          }
        }
        out.push(row);
      }
      const people = [
        ...new Set(
          out.flatMap((r) => [r.lastUserId, r.resolvedById]).filter((x): x is string => !!x),
        ),
      ];
      const products = out.map((r) => r.productId).filter((x): x is string => !!x);
      const [names, items] = await Promise.all([
        tx.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
        tx.product.findMany({
          where: { id: { in: products }, organizationId: storeId },
          select: { id: true, name: true },
        }),
      ]);
      const name = new Map(names.map((u) => [u.id, u.name]));
      const item = new Map(items.map((p) => [p.id, p.name]));
      const reports = [];
      for (const r of out) {
        const read = readOf(r.lastRead);
        reports.push({
          id: r.id,
          code: read.raw || r.code,
          status: r.status as 'open' | 'registered' | 'dismissed',
          scanCount: r.scanCount,
          firstSeenAt: r.firstSeenAt,
          lastSeenAt: r.lastSeenAt,
          read: {
            format: read.format,
            source: read.source,
            forms: read.forms,
            serverForms: read.serverForms,
            sent: read.sent,
            answer: read.answer,
            guest: read.guest === true,
          },
          photos: await Promise.all(r.photoKeys.map((k) => this.storage.signedUrl(k))),
          lastShopper: r.lastUserId
            ? { userId: r.lastUserId, name: name.get(r.lastUserId) ?? '' }
            : null,
          product: r.productId ? { id: r.productId, name: item.get(r.productId) ?? '' } : null,
          resolvedAt: r.resolvedAt,
          resolvedBy: r.resolvedById ? (name.get(r.resolvedById) ?? null) : null,
        });
      }
      return { reports };
    });
  }

  /** The admin decides the barcode needs no product (a bag, a box label, a misread). */
  dismiss(user: AuthUser, org: OrgContext, id: string) {
    return this.run(user, org, async (tx) => {
      const r = await tx.unregisteredScan.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!r) throw Errors.notFound('Report');
      if (r.status !== 'open') {
        throw Errors.conflict('NOT_OPEN', 'This report was already closed.');
      }
      await tx.unregisteredScan.update({
        where: { id },
        data: { status: 'dismissed', resolvedAt: new Date(), resolvedById: user.userId },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'unregistered_scan.dismiss',
        entity: 'unregistered_scan',
        entityId: id,
        before: { status: 'open' },
        after: { status: 'dismissed' },
      });
      return { report: { id, status: 'dismissed' as const } };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Retention (a daily job)
  // ---------------------------------------------------------------------------------------------

  /**
   * Photos of a report closed more than CLOSED_PHOTO_DAYS ago, or not scanned for QUIET_DAYS, are
   * removed, and so are sightings older than QUIET_DAYS. The report itself (barcode, count, what
   * was read) stays. Returns how many photos were removed.
   */
  async removeOld(now = new Date()): Promise<number> {
    const closedBefore = new Date(now.getTime() - CLOSED_PHOTO_DAYS * DAY_MS);
    const quietBefore = new Date(now.getTime() - QUIET_DAYS * DAY_MS);
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({ where: { type: 'contractor' }, select: { id: true } }),
    );
    let removed = 0;
    for (const o of orgs) {
      const keys = await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        await tx.unregisteredScanSighting.deleteMany({
          where: { organizationId: o.id, at: { lt: quietBefore } },
        });
        const rows = await tx.unregisteredScan.findMany({
          where: {
            organizationId: o.id,
            photoKeys: { isEmpty: false },
            OR: [
              { status: { not: 'open' }, resolvedAt: { lt: closedBefore } },
              { lastSeenAt: { lt: quietBefore } },
            ],
          },
          select: { id: true, photoKeys: true },
        });
        if (!rows.length) return [];
        await tx.unregisteredScan.updateMany({
          where: { id: { in: rows.map((r) => r.id) } },
          data: { photoKeys: [] },
        });
        return rows.flatMap((r) => r.photoKeys);
      });
      await this.removeFiles(keys);
      removed += keys.length;
    }
    return removed;
  }

  private async removeFiles(keys: string[]) {
    for (const key of keys) {
      await this.storage.remove(key).catch((e: unknown) => {
        this.logger.warn(`Could not remove ${key}: ${String(e)}`);
      });
    }
  }

  private run<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
    return this.db.run(dbContext(user, org), fn);
  }
}

/** The stored read, with defaults for anything missing. */
function readOf(v: unknown): ScanRead {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<ScanRead>;
  return {
    raw: typeof o.raw === 'string' ? o.raw : '',
    format: typeof o.format === 'string' ? o.format : null,
    source: o.source === 'typed' || o.source === 'app' ? o.source : 'camera',
    forms: Array.isArray(o.forms) ? o.forms : [],
    serverForms: Array.isArray(o.serverForms) ? o.serverForms : [],
    sent: o.sent ?? null,
    answer: o.answer ?? null,
    ...(o.guest === true ? { guest: true as const } : {}),
  };
}
