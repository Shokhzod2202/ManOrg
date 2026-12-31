import { memberPrice } from './membership';
import { type Prisma } from '../generated/prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { Errors } from '../common/errors';
import { type Tx } from '../database/prisma-client';
import {
  addStock,
  defaultLocation,
  restorationPlan,
  shelfFromMovements,
  takeStock,
} from '../market/stock-ledger';

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md): the rules both sides of Handheld Checkout
 * share. Prices come from the server, coupon money is an append-only ledger, and stock and sales
 * move only when a purchase is paid. Every function runs inside the store's row-level security
 * context (app.organization_id = the store).
 */

/** member: decided 2026-12-30, the shelf price less the client's membership percent. */
export type PriceSource = 'app' | 'sale' | 'member' | 'shelf' | 'scale';
export interface ClientPrice {
  price: number;
  source: PriceSource;
  /** The shelf price when the client pays less (to show it crossed out). */
  was: number | null;
}

/**
 * The price a client pays now for each product (CL-8): an app price or a running sale, whichever
 * is lower, else the shelf price. Null: the store has no price for it (CL-9).
 */
export async function clientPrices(
  tx: Tx,
  organizationId: string,
  productIds: string[],
  now = new Date(),
  /** The client's membership percent here (memberRate); offers never add up, the lowest wins. */
  memberBp = 0,
): Promise<Map<string, ClientPrice | null>> {
  const ids = [...new Set(productIds)];
  const live = { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
  const [shelf, sales, app] = await Promise.all([
    tx.productPrice.findMany({
      where: { organizationId, productId: { in: ids }, effectiveFrom: { lte: now } },
      select: { productId: true, unitPrice: true },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    }),
    tx.productSale.findMany({
      where: { organizationId, productId: { in: ids }, ...live },
      select: { productId: true, salePrice: true },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    }),
    tx.appPrice.findMany({
      where: { organizationId, productId: { in: ids }, ...live },
      select: { productId: true, price: true },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);
  const out = new Map<string, ClientPrice | null>();
  for (const id of ids) {
    const s = shelf.find((r) => r.productId === id)?.unitPrice ?? null;
    const sale = sales.find((r) => r.productId === id)?.salePrice ?? null;
    const a = app.find((r) => r.productId === id)?.price ?? null;
    const offers: { price: number; source: PriceSource }[] = [];
    if (a !== null && a > 0) offers.push({ price: a, source: 'app' });
    if (sale !== null && sale > 0) offers.push({ price: sale, source: 'sale' });
    if (s !== null && s > 0 && memberBp > 0)
      offers.push({ price: memberPrice(s, memberBp), source: 'member' });
    const best = offers.sort((x, y) => x.price - y.price)[0];
    if (best && (s === null || best.price < s)) {
      out.set(id, { ...best, was: s });
    } else if (s !== null && s > 0) {
      out.set(id, { price: s, source: 'shelf', was: null });
    } else {
      out.set(id, null);
    }
  }
  return out;
}

/** The store's checkout settings (defaults until the admin saves them). */
/**
 * Decided 2026-12-21 (owner): a client within this many metres of a store's pin is inside it and
 * is connected automatically. Each store's admin can set its own, from 20 to 500 m.
 */
export const JOIN_RADIUS_DEFAULT_M = 40;
export const JOIN_RADIUS_MIN_M = 20;
export const JOIN_RADIUS_MAX_M = 500;

export async function settingsFor(tx: Tx, organizationId: string) {
  const row = await tx.checkoutSettings.findUnique({ where: { organizationId } });
  return (
    row ?? {
      id: null,
      organizationId,
      bankName: '',
      accountNumber: '',
      accountHolder: '',
      autoApproveTransfers: false,
      autoApproveCoupons: false,
      passMinutes: 30,
      basketHours: 12,
      pointsEnabled: false,
      pointsRateBp: 100,
      unregisteredReports: true,
      scanAnywhere: false,
      joinRadiusM: JOIN_RADIUS_DEFAULT_M,
      transferDiscountBp: 0,
      pickupEnabled: false,
      askEnabled: false,
      payLaterEnabled: false,
      payLaterMax: 30_000,
      payLaterDays: 1,
      membershipEnabled: false,
      membershipPrice: 5000,
      membershipDays: 30,
      membershipDiscountBp: 500,
      version: 0,
    }
  );
}

export const hasBankAccount = (s: { bankName: string; accountNumber: string }) =>
  s.bankName.trim() !== '' && s.accountNumber.trim() !== '';

/**
 * The coupon group the store is in now, or null when it keeps its own balance (HC-13). Readable in
 * the store's own context and in a client's context.
 */
export async function couponGroupOf(tx: Tx, organizationId: string): Promise<string | null> {
  const row = await tx.couponGroupStore.findFirst({
    where: { organizationId, removedAt: null },
    select: { groupId: true },
  });
  return row?.groupId ?? null;
}

/**
 * Serialises coupon money for one client, so two phones paying at once cannot both spend the
 * same balance (business rule 6). Held until the transaction ends.
 */
export async function lockClient(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon:${userId}`}))`;
}

/**
 * A client's balance usable at a store: their money in the store's coupon group plus anything
 * kept at that store alone. The transaction must be able to read the client's rows (the client's
 * own context, or a store context switched to the client with switchUser).
 */
export async function balanceAt(
  tx: Tx,
  userId: string,
  organizationId: string,
): Promise<{ balance: number; groupId: string | null }> {
  const groupId = await couponGroupOf(tx, organizationId);
  const where = groupId
    ? { userId, OR: [{ couponGroupId: groupId }, { couponGroupId: null, organizationId }] }
    : { userId, couponGroupId: null, organizationId };
  const sum = await tx.couponLedger.aggregate({ where, _sum: { amount: true } });
  return { balance: sum._sum.amount ?? 0, groupId };
}

export interface LedgerEntry {
  organizationId: string;
  userId: string;
  couponGroupId: string | null;
  amount: number;
  kind: 'top_up' | 'hold' | 'release' | 'spend' | 'refund' | 'adjust';
  actorId: string;
  purchaseId?: string;
  couponOrderId?: string;
  reason?: string | null;
}

export async function writeLedger(tx: Tx, e: LedgerEntry): Promise<void> {
  if (e.amount === 0) return;
  await tx.couponLedger.create({
    data: {
      organizationId: e.organizationId,
      userId: e.userId,
      couponGroupId: e.couponGroupId,
      amount: e.amount,
      kind: e.kind,
      actorId: e.actorId,
      purchaseId: e.purchaseId ?? null,
      couponOrderId: e.couponOrderId ?? null,
      reason: e.reason ?? null,
    },
  });
}

type PurchaseRow = {
  id: string;
  organizationId: string;
  userId: string;
  couponAmount: number;
  transferAmount: number;
  couponGroupId: string | null;
};

/**
 * A purchase becomes paid (HC-11): the held coupon part is spent and each line leaves stock as a
 * sale at its frozen price, referencing the purchase. Runs once per purchase.
 */
export async function markPaid(
  tx: Tx,
  p: PurchaseRow,
  actorId: string,
  extra: { reviewedById?: string | null; autoApproved?: boolean } = {},
): Promise<Date> {
  const now = new Date();
  const updated = await tx.clientPurchase.updateMany({
    where: { id: p.id, status: { in: ['open', 'pending_payment'] } },
    data: {
      status: 'paid',
      paidAt: now,
      reviewedById: extra.reviewedById ?? null,
      reviewedAt: extra.reviewedById ? now : null,
      autoApproved: extra.autoApproved ?? false,
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) throw Errors.conflict('ALREADY_DECIDED', 'This purchase was decided.');
  // Decided 2026-12-16 (owner): the client already left on a waiting pass (manual transfer
  // check), so the paid purchase is also checked, at the time they left.
  const left = await tx.purchasePass.findFirst({
    where: { purchaseId: p.id, usedAt: { not: null } },
    select: { usedAt: true },
  });
  if (left?.usedAt) {
    await tx.clientPurchase.update({
      where: { id: p.id },
      data: { status: 'checked', checkedAt: left.usedAt },
    });
  }
  const held = await heldAmount(tx, p.id);
  if (held > 0) {
    // The hold becomes a spend; the balance does not change.
    const base = {
      organizationId: p.organizationId,
      userId: p.userId,
      couponGroupId: p.couponGroupId,
      actorId,
      purchaseId: p.id,
    };
    await writeLedger(tx, { ...base, amount: held, kind: 'release' });
    await writeLedger(tx, { ...base, amount: -held, kind: 'spend' });
  }
  const lines = await tx.clientPurchaseLine.findMany({
    where: { purchaseId: p.id },
    select: { productId: true, quantity: true, unitPrice: true },
  });
  const price = await salePrice(tx, p.id);
  await earnPoints(tx, p, actorId);
  for (const l of lines) {
    await takeStock(tx, {
      organizationId: p.organizationId,
      productId: l.productId,
      quantity: l.quantity,
      kind: 'sale',
      actorId,
      unitPrice: price(l.unitPrice),
      refType: 'client_purchase',
      refId: p.id,
      reason: 'Handheld checkout',
    });
  }
  return now;
}

/**
 * Decided 2026-12-18 (owner): the price a purchase line is booked at in sales. With a transfer
 * discount the store took less money, so each line is booked at its share of what was paid
 * (rounded to the won). The sale and its refund use this same price, so a refund nets out.
 */
async function salePrice(tx: Tx, purchaseId: string): Promise<(unitPrice: number) => number> {
  const row = await tx.clientPurchase.findUnique({
    where: { id: purchaseId },
    select: { total: true, transferDiscount: true },
  });
  const total = row?.total ?? 0;
  const off = row?.transferDiscount ?? 0;
  if (off <= 0 || total <= 0) return (u) => u;
  return (u) => Math.round((u * (total - off)) / total);
}

/** The coupon amount still held for a purchase (holds minus releases). */
async function heldAmount(tx: Tx, purchaseId: string): Promise<number> {
  const rows = await tx.couponLedger.findMany({
    where: { purchaseId, kind: { in: ['hold', 'release'] } },
    select: { amount: true },
  });
  return -rows.reduce((s, r) => s + r.amount, 0);
}

/** Gives a held coupon part back (rejected or cancelled before payment). */
export async function releaseHold(tx: Tx, p: PurchaseRow, actorId: string): Promise<number> {
  const held = await heldAmount(tx, p.id);
  if (held > 0) {
    await writeLedger(tx, {
      organizationId: p.organizationId,
      userId: p.userId,
      couponGroupId: p.couponGroupId,
      amount: held,
      kind: 'release',
      actorId,
      purchaseId: p.id,
    });
  }
  return held;
}

/**
 * HC-12: a full refund. The sales report nets the whole sale (the movement quantity is the
 * full line, at the same prices). Stock comes back only for units that actually left the shelf
 * (quantity minus short_quantity), never more, including when an earlier refund already put
 * some back. The coupon part returns to the balance, and an unused pass stops working.
 * A transfer is paid back by hand, outside the app.
 */
export async function refundPurchase(
  tx: Tx,
  p: PurchaseRow,
  actorId: string,
  reason: string,
): Promise<void> {
  const now = new Date();
  const updated = await tx.clientPurchase.updateMany({
    where: { id: p.id, status: { in: ['paid', 'checked'] } },
    data: {
      status: 'refunded',
      refundedAt: now,
      refundedById: actorId,
      refundReason: reason,
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw Errors.conflict('NOT_REFUNDABLE', 'Only a paid purchase can be refunded.');
  }
  const lines = await tx.clientPurchaseLine.findMany({
    where: { purchaseId: p.id },
    select: { productId: true, quantity: true, unitPrice: true },
  });
  const price = await salePrice(tx, p.id);
  const locationId = await defaultLocation(tx, p.organizationId);
  const moves = await tx.stockMovement.findMany({
    where: {
      organizationId: p.organizationId,
      productId: { in: lines.map((l) => l.productId) },
      kind: 'sale',
      refId: p.id,
      refType: { in: ['client_purchase', 'client_purchase_refund'] },
    },
    select: { productId: true, quantity: true, shortQuantity: true, refType: true },
  });
  for (const l of lines) {
    const mine = moves.filter((m) => m.productId === l.productId);
    const sale = shelfFromMovements(mine.filter((m) => m.refType === 'client_purchase'));
    const prior = shelfFromMovements(mine.filter((m) => m.refType === 'client_purchase_refund'));
    // No sale movements (a purchase from before stock was wired): put the line back in full.
    const plan = mine.some((m) => m.refType === 'client_purchase')
      ? restorationPlan({
          sold: sale.sold,
          short: sale.short,
          alreadyRestored: prior.restored,
          refundUnits: l.quantity,
        })
      : { restore: l.quantity, short: 0 };
    await addStock(tx, {
      organizationId: p.organizationId,
      productId: l.productId,
      locationId,
      quantity: l.quantity,
      shortQuantity: plan.short,
      kind: 'sale',
      actorId,
      unitPrice: price(l.unitPrice),
      refType: 'client_purchase_refund',
      refId: p.id,
      reason,
    });
  }
  if (p.couponAmount > 0) {
    await writeLedger(tx, {
      organizationId: p.organizationId,
      userId: p.userId,
      couponGroupId: p.couponGroupId,
      amount: p.couponAmount,
      kind: 'refund',
      actorId,
      purchaseId: p.id,
      reason,
    });
  }
  await tx.purchasePass.updateMany({
    where: { purchaseId: p.id, usedAt: null, cancelledAt: null },
    data: { cancelledAt: now },
  });
  await reversePoints(tx, p, actorId, reason);
}

/**
 * Decided 2026-12-18 (owner): won taken off the transfer part of a purchase at the store's rate
 * (hundredths of a percent). Rounded down. The HayPay basket shows the same sum before Pay.
 */
export function transferDiscountFor(transferPart: number, rateBp: number): number {
  if (transferPart <= 0 || rateBp <= 0) return 0;
  return Math.floor((transferPart * rateBp) / 10000);
}

/**
 * Decided 2026-12-10 (owner): points for a paid purchase, when the store has them on: the rate of
 * the part paid by transfer, rounded down (coupon money was already bought, so it earns none).
 * Written once per purchase.
 */
export function pointsFor(transferAmount: number, rateBp: number): number {
  return Math.floor((transferAmount * rateBp) / 10_000);
}

async function earnPoints(tx: Tx, p: PurchaseRow, actorId: string): Promise<void> {
  const s = await settingsFor(tx, p.organizationId);
  if (!s.pointsEnabled) return;
  const amount = pointsFor(p.transferAmount, s.pointsRateBp);
  if (amount <= 0) return;
  await tx.pointLedger.create({
    data: {
      organizationId: p.organizationId,
      userId: p.userId,
      amount,
      kind: 'earn',
      purchaseId: p.id,
      actorId,
    },
  });
}

/** A refund takes back the points that purchase earned (the balance may go below zero). */
async function reversePoints(tx: Tx, p: PurchaseRow, actorId: string, reason: string) {
  const earned = await tx.pointLedger.findFirst({
    where: { purchaseId: p.id, kind: 'earn' },
    select: { amount: true },
  });
  if (!earned) return;
  await tx.pointLedger.create({
    data: {
      organizationId: p.organizationId,
      userId: p.userId,
      amount: -earned.amount,
      kind: 'reverse',
      purchaseId: p.id,
      actorId,
      reason,
    },
  });
}

/** A client's points at one store. */
export async function pointsAt(tx: Tx, userId: string, organizationId: string) {
  const sum = await tx.pointLedger.aggregate({
    where: { userId, organizationId },
    _sum: { amount: true },
  });
  return sum._sum.amount ?? 0;
}

/** PASS-2: `HP1.` and 32 random bytes; only the SHA-256 of the token is stored. */
export const PASS_PREFIX = 'HP1.';
export function newPassToken(): { code: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { code: `${PASS_PREFIX}${token}`, hash: hashPassToken(token) };
}
export function hashPassToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
/** The token inside a scanned pass, or null when the text is not a pass. */
export function passToken(code: string): string | null {
  const c = code.trim();
  if (!c.startsWith(PASS_PREFIX)) return null;
  const t = c.slice(PASS_PREFIX.length);
  return /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
}

/** A short receipt number people can read out (the end of the id). */
export const receiptNo = (id: string) => id.replace(/-/g, '').slice(-6).toUpperCase();

/**
 * Decided 2026-12-29 (owner): a deleted account's number is replaced by a marker, so the number is
 * free for a new sign-up. Nobody is shown the marker.
 */
export const DELETED_PHONE = 'deleted:';
export const shownPhone = (phone: string | null | undefined): string | null =>
  !phone || phone.startsWith(DELETED_PHONE) ? null : phone;

/** Korean mobile numbers (010…), stored as +82 (AUTH-1). Null when not one. */
export function koreanMobile(input: string): string | null {
  const d = input.replace(/[\s()-]/g, '');
  let local: string;
  if (/^\+8210\d{7,8}$/.test(d)) local = `0${d.slice(3)}`;
  else if (/^8210\d{7,8}$/.test(d)) local = `0${d.slice(2)}`;
  else if (/^010\d{7,8}$/.test(d)) local = d;
  else return null;
  if (!/^010\d{8}$/.test(local)) return null;
  return `+82${local.slice(1)}`;
}

/**
 * Decided 2026-12-10 (Shokhzod): a client hears from the store in Telegram (the store bot). The
 * notice belongs to the store, so it goes out on the store bot; types start with `client.`.
 */
export async function notifyClient(
  tx: Tx,
  storeId: string,
  userId: string,
  type: string,
  payload: Prisma.InputJsonObject,
): Promise<void> {
  // createMany: no row comes back, and staff may not read a client's notifications (RLS).
  await tx.notification.createMany({ data: [{ organizationId: storeId, userId, type, payload }] });
}

/** The points a paid purchase earned (0 when points are off). */
export async function pointsEarned(tx: Tx, purchaseId: string): Promise<number> {
  const row = await tx.pointLedger.findFirst({
    where: { purchaseId, kind: 'earn' },
    select: { amount: true },
  });
  return row?.amount ?? 0;
}

/** Products the client may add by tapping: the menu, new products and app-only sales. */
export async function shownToClients(tx: Tx, storeId: string, productId: string) {
  const now = new Date();
  const [m, n, a] = await Promise.all([
    tx.menuItem.count({
      where: {
        organizationId: storeId,
        productId,
        removedAt: null,
        product: { imageUrl: { not: '' } },
      },
    }),
    tx.newProduct.count({
      where: {
        organizationId: storeId,
        productId,
        OR: [{ until: null }, { until: { gt: now } }],
      },
    }),
    tx.appPrice.count({
      where: {
        organizationId: storeId,
        productId,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
    }),
  ]);
  return m + n + a > 0;
}
