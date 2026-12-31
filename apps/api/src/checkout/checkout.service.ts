import { linkDepositByHand } from './bank-sms.link';
import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { actorFor, AuditService } from '../audit/audit.service';
import { approveCouponOrder } from '../client/client.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { openMemberships, unusedPart } from './membership';
import { switchOrganization, switchUser, type Tx } from '../database/prisma-client';
import { endOfSeoulDay } from '../market/catalog.service';
import { StorageService } from '../storage/storage.service';
import { storeUnreadMessages } from './client-chat.service';
import {
  type AppPriceInput,
  type HistoryQuery,
  type PointsAdjustInput,
  type PurchasesQuery,
  type RefundDecisionInput,
  type RefundRequestsQuery,
  type ReviewInput,
  type SettingsInput,
} from './checkout.schemas';
import {
  balanceAt,
  clientPrices,
  couponGroupOf,
  hashPassToken,
  hasBankAccount,
  lockClient,
  markPaid,
  passToken,
  pointsAt,
  receiptNo,
  refundPurchase,
  releaseHold,
  settingsFor,
  writeLedger,
  notifyClient,
  pointsEarned,
  shownPhone,
} from './core';

const TZ = 'Asia/Seoul';
const startOfSeoulDay = (day: string) => zonedToUtc(day, '00:00', TZ);

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md section 2.5): Handheld Checkout in the store
 * app. Setup, join link, menu, app prices, new products, clients, transfers to approve, purchases
 * and refunds, coupon offers, adjustments and groups, and the pass check. Stores only; every
 * staff action is audited.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // HC-2: setup
  // ---------------------------------------------------------------------------------------------

  settings(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => ({
      settings: {
        ...present(await settingsFor(tx, org.organizationId)),
        located: await hasPlace(tx, org.organizationId),
      },
    }));
  }

  saveSettings(user: AuthUser, org: OrgContext, input: SettingsInput) {
    return this.run(user, org, async (tx) => {
      const before = await tx.checkoutSettings.findUnique({
        where: { organizationId: org.organizationId },
      });
      const data = {
        bankName: input.bankName,
        accountNumber: input.accountNumber,
        accountHolder: input.accountHolder,
        autoApproveTransfers: input.autoApproveTransfers,
        ...(input.autoApproveCoupons !== undefined
          ? { autoApproveCoupons: input.autoApproveCoupons }
          : {}),
        passMinutes: input.passMinutes,
        ...(input.pointsEnabled !== undefined ? { pointsEnabled: input.pointsEnabled } : {}),
        ...(input.pointsRate !== undefined
          ? { pointsRateBp: Math.round(input.pointsRate * 100) }
          : {}),
        ...(input.unregisteredReports !== undefined
          ? { unregisteredReports: input.unregisteredReports }
          : {}),
        ...(input.scanAnywhere !== undefined ? { scanAnywhere: input.scanAnywhere } : {}),
        ...(input.joinRadiusM !== undefined ? { joinRadiusM: input.joinRadiusM } : {}),
        ...(input.transferDiscount !== undefined
          ? { transferDiscountBp: Math.round(input.transferDiscount * 100) }
          : {}),
        ...(input.payLater !== undefined ? { payLaterEnabled: input.payLater } : {}),
        ...(input.payLaterMax !== undefined ? { payLaterMax: input.payLaterMax } : {}),
        ...(input.payLaterDays !== undefined ? { payLaterDays: input.payLaterDays } : {}),
        ...(input.membership !== undefined ? { membershipEnabled: input.membership } : {}),
        ...(input.membershipPrice !== undefined ? { membershipPrice: input.membershipPrice } : {}),
        ...(input.membershipDays !== undefined ? { membershipDays: input.membershipDays } : {}),
        ...(input.membershipDiscount !== undefined
          ? { membershipDiscountBp: input.membershipDiscount * 100 }
          : {}),
      };
      const row = before
        ? await tx.checkoutSettings.update({
            where: { id: before.id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.checkoutSettings.create({
            data: { organizationId: org.organizationId, ...data },
          });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'checkout_settings.update',
        entity: 'checkout_settings',
        entityId: row.id,
        before: before ? present(before) : null,
        after: present(row),
      });
      return {
        settings: { ...present(row), located: await hasPlace(tx, org.organizationId) },
      };
    });
  }

  /** Counts for the badge on More and Today: transfers waiting, auto-approved not ticked off. */
  summary(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const id = org.organizationId;
      const [p, c, np, nc, rr, po, ir] = await Promise.all([
        tx.clientPurchase.count({
          where: { organizationId: id, status: 'pending_payment', sentAt: { not: null } },
        }),
        tx.couponOrder.count({
          where: { organizationId: id, status: 'pending_payment', sentAt: { not: null } },
        }),
        tx.clientPurchase.count({
          where: {
            organizationId: id,
            autoApproved: true,
            transferCheckedAt: null,
            transferAmount: { gt: 0 },
          },
        }),
        tx.couponOrder.count({
          where: { organizationId: id, autoApproved: true, transferCheckedAt: null },
        }),
        tx.refundRequest.count({ where: { organizationId: id, status: 'pending' } }),
        tx.pickupOrder.count({ where: { organizationId: id, status: 'placed' } }),
        tx.itemRequest.count({ where: { organizationId: id, status: 'open' } }),
      ]);
      const settings = await settingsFor(tx, id);
      const owing = await tx.clientPurchase.count({
        where: { organizationId: id, status: 'pending_payment', payLaterAt: { not: null } },
      });
      const overdue = await tx.clientPurchase.count({
        where: {
          organizationId: id,
          status: 'pending_payment',
          payLaterAt: { not: null },
          sentAt: null,
          payBy: { lt: new Date(`${localDate(TZ)}T00:00:00Z`) },
        },
      });
      return {
        // Decided 2026-12-30: purchases taken to pay later, and those past their day.
        payLater: { on: settings.payLaterEnabled, owing, overdue },
        waiting: p + c,
        notChecked: np + nc,
        refundRequests: rr,
        /** Orders for pickup nobody answered yet, and whether the store takes them. */
        pickupOrders: po,
        pickup: settings.pickupEnabled,
        /** Things clients asked the store to bring in, not answered yet. */
        itemRequests: ir,
        ask: settings.askEnabled,
        unreadMessages: await storeUnreadMessages(tx, id),
        ready: hasBankAccount(settings),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-3: join link
  // ---------------------------------------------------------------------------------------------

  link(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const row = await tx.clientJoinLink.findFirst({
        where: { organizationId: org.organizationId, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      return { link: row ? presentLink(org.organizationId, row) : null };
    });
  }

  newLink(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const now = new Date();
      const old = await tx.clientJoinLink.findMany({
        where: { organizationId: org.organizationId, revokedAt: null },
        select: { id: true },
      });
      if (old.length) {
        await tx.clientJoinLink.updateMany({
          where: { id: { in: old.map((o) => o.id) } },
          data: { revokedAt: now, revokedById: user.userId },
        });
      }
      const row = await tx.clientJoinLink.create({
        data: {
          organizationId: org.organizationId,
          token: randomBytes(18).toString('base64url'),
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'client_join_link.create',
        entity: 'client_join_link',
        entityId: row.id,
        before: old.length ? { replaced: old.map((o) => o.id) } : null,
        after: { id: row.id },
      });
      return { link: presentLink(org.organizationId, row) };
    });
  }

  revokeLink(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const rows = await tx.clientJoinLink.findMany({
        where: { organizationId: org.organizationId, revokedAt: null },
        select: { id: true },
      });
      if (!rows.length) throw Errors.notFound('Link');
      await tx.clientJoinLink.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { revokedAt: new Date(), revokedById: user.userId },
      });
      for (const r of rows) {
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'client_join_link.revoke',
          entity: 'client_join_link',
          entityId: r.id,
          before: { revoked: false },
          after: { revoked: true },
        });
      }
      return { link: null };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-4: menu
  // ---------------------------------------------------------------------------------------------

  menu(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const rows = await tx.menuItem.findMany({
        where: {
          organizationId: org.organizationId,
          removedAt: null,
          product: { deletedAt: null },
        },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { productId: true },
      });
      return {
        items: await this.cards(
          tx,
          org.organizationId,
          rows.map((r) => r.productId),
        ),
      };
    });
  }

  /**
   * The menu in this order; a menu item needs a price. Decided 2026-12-10 (owner): a picture is no
   * longer needed to save; clients see the item once it has one.
   */
  saveMenu(user: AuthUser, org: OrgContext, productIds: string[]) {
    return this.run(user, org, async (tx) => {
      const ids = [...new Set(productIds)];
      const products = await tx.product.findMany({
        where: { id: { in: ids }, organizationId: org.organizationId, deletedAt: null },
        select: { id: true },
      });
      const prices = await clientPrices(tx, org.organizationId, ids);
      const problems: Record<string, string[]> = {};
      ids.forEach((id, i) => {
        const p = products.find((x) => x.id === id);
        if (!p) problems[`productIds.${i}`] = ['Unknown product.'];
        else if (!prices.get(id)) problems[`productIds.${i}`] = ['Set a price first.'];
      });
      if (Object.keys(problems).length) throw Errors.validation(problems);
      const before = await tx.menuItem.findMany({
        where: { organizationId: org.organizationId },
        select: { id: true, productId: true, removedAt: true, sortOrder: true },
      });
      const now = new Date();
      for (const row of before) {
        const at = ids.indexOf(row.productId);
        if (at < 0 && !row.removedAt) {
          await tx.menuItem.update({ where: { id: row.id }, data: { removedAt: now } });
        } else if (at >= 0 && (row.removedAt || row.sortOrder !== at)) {
          await tx.menuItem.update({
            where: { id: row.id },
            data: { removedAt: null, sortOrder: at },
          });
        }
      }
      for (const [at, productId] of ids.entries()) {
        if (!before.some((b) => b.productId === productId)) {
          await tx.menuItem.create({
            data: {
              organizationId: org.organizationId,
              productId,
              sortOrder: at,
              createdById: user.userId,
            },
          });
        }
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'checkout_menu.update',
        entity: 'organization',
        entityId: org.organizationId,
        before: {
          productIds: before
            .filter((b) => !b.removedAt)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((b) => b.productId),
        },
        after: { productIds: ids },
      });
      return { items: await this.cards(tx, org.organizationId, ids) };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-7, HC-8: app prices and new products
  // ---------------------------------------------------------------------------------------------

  appPrices(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const now = new Date();
      const rows = await tx.appPrice.findMany({
        where: {
          organizationId: org.organizationId,
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        orderBy: { startsAt: 'desc' },
        include: { product: { select: { name: true } } },
      });
      const shelf = await clientPrices(
        tx,
        org.organizationId,
        rows.map((r) => r.productId),
      );
      return {
        appPrices: rows.map((r) => ({
          id: r.id,
          productId: r.productId,
          name: r.product.name,
          price: r.price,
          from: localDate(TZ, r.startsAt),
          until: r.endsAt ? localDate(TZ, new Date(r.endsAt.getTime() - 1)) : null,
          running: r.startsAt <= now,
          nowPrice: shelf.get(r.productId)?.price ?? null,
        })),
      };
    });
  }

  addAppPrice(user: AuthUser, org: OrgContext, input: AppPriceInput) {
    return this.run(user, org, async (tx) => {
      await this.product(tx, org.organizationId, input.productId);
      const today = localDate(TZ);
      const from = input.from ?? today;
      if (input.until && input.until < from) {
        throw Errors.validation({ until: ['The last day is before the first day.'] });
      }
      const startsAt = from <= today ? new Date() : startOfSeoulDay(from);
      const row = await tx.appPrice.create({
        data: {
          organizationId: org.organizationId,
          productId: input.productId,
          price: input.price,
          startsAt,
          endsAt: input.until ? endOfSeoulDay(input.until) : null,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'app_price.create',
        entity: 'app_price',
        entityId: row.id,
        after: { productId: input.productId, price: input.price, from, until: input.until ?? null },
      });
      return { id: row.id };
    });
  }

  endAppPrice(user: AuthUser, org: OrgContext, id: string) {
    return this.run(user, org, async (tx) => {
      const row = await tx.appPrice.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!row) throw Errors.notFound('App price');
      const now = new Date();
      if (row.endsAt && row.endsAt <= now) return { ended: true };
      await tx.appPrice.update({ where: { id }, data: { endsAt: now } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'app_price.end',
        entity: 'app_price',
        entityId: id,
        before: { endsAt: row.endsAt },
        after: { endsAt: now },
      });
      return { ended: true };
    });
  }

  newProducts(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const now = new Date();
      const rows = await tx.newProduct.findMany({
        where: {
          organizationId: org.organizationId,
          OR: [{ until: null }, { until: { gt: now } }],
        },
        orderBy: { createdAt: 'desc' },
        include: { product: { select: { name: true } } },
      });
      return {
        newProducts: rows.map((r) => ({
          id: r.id,
          productId: r.productId,
          name: r.product.name,
          until: r.until ? localDate(TZ, new Date(r.until.getTime() - 1)) : null,
        })),
      };
    });
  }

  addNewProduct(
    user: AuthUser,
    org: OrgContext,
    productId: string,
    until: string | null | undefined,
  ) {
    return this.run(user, org, async (tx) => {
      await this.product(tx, org.organizationId, productId);
      const row = await tx.newProduct.create({
        data: {
          organizationId: org.organizationId,
          productId,
          until: until ? endOfSeoulDay(until) : null,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'new_product.create',
        entity: 'new_product',
        entityId: row.id,
        after: { productId, until: until ?? null },
      });
      return { id: row.id };
    });
  }

  endNewProduct(user: AuthUser, org: OrgContext, id: string) {
    return this.run(user, org, async (tx) => {
      const row = await tx.newProduct.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!row) throw Errors.notFound('New product');
      const now = new Date();
      await tx.newProduct.update({ where: { id }, data: { until: now } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'new_product.end',
        entity: 'new_product',
        entityId: id,
        before: { until: row.until },
        after: { until: now },
      });
      return { ended: true };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-5: clients
  // ---------------------------------------------------------------------------------------------

  clients(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const id = org.organizationId;
      const rows = await tx.storeClient.findMany({
        where: { organizationId: id },
        orderBy: { joinedAt: 'desc' },
      });
      const ids = rows.map((r) => r.userId);
      const [users, profiles, stats] = await Promise.all([
        tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
        tx.clientProfile.findMany({
          where: { userId: { in: ids } },
          select: { userId: true, phone: true },
        }),
        tx.clientPurchase.groupBy({
          by: ['userId'],
          where: { organizationId: id, status: { in: ['paid', 'checked'] } },
          _sum: { total: true },
          _max: { paidAt: true },
          _count: true,
        }),
      ]);
      const members = await tx.clientMembership.groupBy({
        by: ['userId'],
        where: { organizationId: id, endedAt: null, endsAt: { gt: new Date() } },
        _max: { endsAt: true },
      });
      const balances = new Map<string, number>();
      for (const c of ids) {
        balances.set(
          c,
          await this.asClient(tx, c, user.userId, async () => (await balanceAt(tx, c, id)).balance),
        );
      }
      return {
        clients: rows.map((r) => {
          const s = stats.find((x) => x.userId === r.userId);
          return {
            userId: r.userId,
            name: users.find((u) => u.id === r.userId)?.name ?? '',
            phone: shownPhone(profiles.find((p) => p.userId === r.userId)?.phone),
            joinedAt: r.joinedAt,
            left: r.leftAt !== null,
            lastPurchaseAt: s?._max.paidAt ?? null,
            purchases: s?._count ?? 0,
            totalSpent: s?._sum.total ?? 0,
            couponBalance: balances.get(r.userId) ?? 0,
            /** Decided 2026-12-30: a member of this store until then. */
            memberUntil: members.find((m) => m.userId === r.userId)?._max.endsAt ?? null,
          };
        }),
      };
    });
  }

  client(user: AuthUser, org: OrgContext, clientId: string) {
    return this.run(user, org, async (tx) => {
      const sc = await this.storeClient(tx, org.organizationId, clientId);
      const [u, profile, purchases, orders] = await Promise.all([
        tx.user.findUnique({ where: { id: clientId }, select: { name: true } }),
        tx.clientProfile.findUnique({ where: { userId: clientId }, select: { phone: true } }),
        tx.clientPurchase.findMany({
          where: { organizationId: org.organizationId, userId: clientId, status: { not: 'open' } },
          orderBy: { orderedAt: 'desc' },
          take: 100,
          select: { id: true },
        }),
        tx.couponOrder.findMany({
          where: { organizationId: org.organizationId, userId: clientId },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]);
      const { balance, ledger } = await this.asClient(tx, clientId, user.userId, async () => {
        const b = await balanceAt(tx, clientId, org.organizationId);
        const rows = await tx.couponLedger.findMany({
          where: {
            userId: clientId,
            kind: { notIn: ['hold', 'release'] },
            OR: [
              { organizationId: org.organizationId },
              ...(b.groupId ? [{ couponGroupId: b.groupId }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            organizationId: true,
            amount: true,
            kind: true,
            reason: true,
            createdAt: true,
          },
        });
        return { balance: b.balance, ledger: rows };
      });
      const list = [];
      for (const p of purchases) list.push(await this.presentPurchase(tx, p.id));
      const bankNames = await tx.clientBankName.findMany({
        where: { organizationId: org.organizationId, userId: clientId, forgottenAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, createdAt: true, createdBy: true },
      });
      const savers = await this.names(
        tx,
        bankNames.map((b) => b.createdBy),
      );
      return {
        bankNames: bankNames.map((b) => ({
          id: b.id,
          name: b.name,
          createdAt: b.createdAt,
          createdBy: savers.get(b.createdBy) ?? null,
        })),
        client: {
          userId: clientId,
          name: u?.name ?? '',
          phone: shownPhone(profile?.phone),
          joinedAt: sc.joinedAt,
          left: sc.leftAt !== null,
          couponBalance: balance,
          points: await pointsAt(tx, clientId, org.organizationId),
          membership: await this.memberOf(tx, org.organizationId, clientId),
        },
        pointHistory: await tx.pointLedger.findMany({
          where: { userId: clientId, organizationId: org.organizationId },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: { id: true, amount: true, kind: true, reason: true, createdAt: true },
        }),
        purchases: list,
        couponOrders: orders.map(presentOrder),
        couponHistory: ledger.map((l) => ({
          id: l.id,
          amount: l.amount,
          kind: l.kind,
          reason: l.reason,
          at: l.createdAt,
          here: l.organizationId === org.organizationId,
        })),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-6: transfers to approve
  // ---------------------------------------------------------------------------------------------

  transfers(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const id = org.organizationId;
      const [waiting, notChecked, orders, ordersNotChecked] = await Promise.all([
        tx.clientPurchase.findMany({
          where: { organizationId: id, status: 'pending_payment', sentAt: { not: null } },
          orderBy: { sentAt: 'asc' },
          select: { id: true },
        }),
        tx.clientPurchase.findMany({
          where: {
            organizationId: id,
            autoApproved: true,
            transferCheckedAt: null,
            transferAmount: { gt: 0 },
          },
          orderBy: { paidAt: 'desc' },
          take: 100,
          select: { id: true },
        }),
        tx.couponOrder.findMany({
          where: { organizationId: id, status: 'pending_payment', sentAt: { not: null } },
          orderBy: { sentAt: 'asc' },
        }),
        tx.couponOrder.findMany({
          where: { organizationId: id, autoApproved: true, transferCheckedAt: null },
          orderBy: { reviewedAt: 'desc' },
          take: 100,
        }),
      ]);
      const names = await this.names(
        tx,
        [...orders, ...ordersNotChecked].map((o) => o.userId),
      );
      const presentP = async (rows: { id: string }[]) => {
        const out = [];
        for (const r of rows) out.push(await this.presentPurchase(tx, r.id));
        return out;
      };
      const withName = async (
        o: Parameters<typeof presentOrder>[0] & ProofRow & { senderName: string | null },
      ) => ({
        ...presentOrder(o),
        senderName: o.senderName,
        proof: await this.proof(o),
        client: { userId: o.userId, name: names.get(o.userId) ?? '' },
      });
      return {
        purchases: await presentP(waiting),
        couponOrders: await Promise.all(orders.map(withName)),
        notChecked: {
          purchases: await presentP(notChecked),
          couponOrders: await Promise.all(ordersNotChecked.map(withName)),
        },
      };
    });
  }

  /**
   * HC-6: approve (the money arrived: the purchase is paid, stock and sales move), reject (with a
   * reason; a held coupon part comes back) or, for one approved automatically, tick it off as
   * checked against the bank.
   */
  reviewPurchase(user: AuthUser, org: OrgContext, id: string, input: ReviewInput) {
    return this.run(user, org, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, organizationId: org.organizationId, status: { not: 'open' } },
      });
      if (!p) throw Errors.notFound('Purchase');
      const now = new Date();
      let linkedSms: Awaited<ReturnType<typeof linkDepositByHand>> = null;
      if (input.decision === 'checked') {
        if (!p.autoApproved || p.transferCheckedAt) {
          throw Errors.conflict('NOT_TO_CHECK', 'This transfer has nothing to tick off.');
        }
        await tx.clientPurchase.update({
          where: { id },
          data: {
            transferCheckedAt: now,
            transferCheckedBy: user.userId,
            version: { increment: 1 },
          },
        });
      } else {
        if (p.status !== 'pending_payment' || !p.sentAt) {
          throw Errors.conflict(
            'NOT_WAITING',
            'This purchase is not waiting for a transfer check.',
          );
        }
        if (input.decision === 'approve') {
          await markPaid(tx, p, user.userId, { reviewedById: user.userId });
          linkedSms = await linkDepositByHand(tx, {
            organizationId: p.organizationId,
            kind: 'purchase',
            id: p.id,
            amount: p.transferAmount,
            sentAt: p.sentAt,
            by: user.userId,
            userId: p.userId,
            senderName: p.senderName,
          });
          await notifyClient(tx, p.organizationId, p.userId, 'client.transfer_approved', {
            purchaseId: p.id,
            amount: p.transferAmount,
            points: await pointsEarned(tx, p.id),
          });
        } else {
          await notifyClient(tx, p.organizationId, p.userId, 'client.transfer_rejected', {
            purchaseId: p.id,
            amount: p.transferAmount,
            reason: input.reason ?? null,
          });
          const done = await tx.clientPurchase.updateMany({
            where: { id, status: 'pending_payment' },
            data: {
              // Decided 2026-12-30: the items of a Pay later purchase are gone already, so a
              // transfer that did not arrive leaves it owed and the client sends it again.
              ...(p.payLaterAt ? { sentAt: null, manualCheckAt: null } : { status: 'rejected' }),
              rejectReason: input.reason!,
              reviewedById: user.userId,
              reviewedAt: now,
              version: { increment: 1 },
            },
          });
          if (done.count !== 1)
            throw Errors.conflict('ALREADY_DECIDED', 'This purchase was decided.');
          if (!p.payLaterAt) await releaseHold(tx, p, user.userId);
        }
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `client_purchase.${input.decision === 'checked' ? 'transfer_checked' : input.decision}`,
        entity: 'client_purchase',
        entityId: id,
        before: { status: p.status, transferChecked: p.transferCheckedAt !== null },
        after: {
          status:
            input.decision === 'approve'
              ? 'paid'
              : input.decision === 'reject'
                ? p.payLaterAt
                  ? 'pending_payment'
                  : 'rejected'
                : p.status,
          reason: input.reason ?? null,
          transferAmount: p.transferAmount,
          ...(linkedSms
            ? {
                bankSmsMessageId: linkedSms.messageId,
                ...(linkedSms.rememberedName
                  ? { rememberedBankName: linkedSms.rememberedName }
                  : {}),
              }
            : {}),
        },
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  reviewCouponOrder(user: AuthUser, org: OrgContext, id: string, input: ReviewInput) {
    return this.run(user, org, async (tx) => {
      const o = await tx.couponOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!o) throw Errors.notFound('Coupon order');
      const now = new Date();
      let linkedSms: Awaited<ReturnType<typeof linkDepositByHand>> = null;
      if (input.decision === 'checked') {
        if (!o.autoApproved || o.transferCheckedAt) {
          throw Errors.conflict('NOT_TO_CHECK', 'This transfer has nothing to tick off.');
        }
        await tx.couponOrder.update({
          where: { id },
          data: {
            transferCheckedAt: now,
            transferCheckedBy: user.userId,
            version: { increment: 1 },
          },
        });
      } else {
        if (o.status !== 'pending_payment' || !o.sentAt) {
          throw Errors.conflict('NOT_WAITING', 'This coupon is not waiting for a transfer check.');
        }
        if (input.decision === 'approve') {
          await approveCouponOrder(tx, o, user.userId, user.userId, false);
          linkedSms = await linkDepositByHand(tx, {
            organizationId: o.organizationId,
            kind: 'coupon',
            id: o.id,
            amount: o.price,
            sentAt: o.sentAt,
            by: user.userId,
            userId: o.userId,
            senderName: o.senderName,
          });
          await notifyClient(tx, o.organizationId, o.userId, 'client.coupon_approved', {
            couponOrderId: o.id,
            value: o.value,
          });
        } else {
          await notifyClient(tx, o.organizationId, o.userId, 'client.coupon_rejected', {
            couponOrderId: o.id,
            amount: o.price,
            reason: input.reason ?? null,
          });
          await tx.couponOrder.update({
            where: { id },
            data: {
              status: 'rejected',
              rejectReason: input.reason!,
              reviewedById: user.userId,
              reviewedAt: now,
              version: { increment: 1 },
            },
          });
        }
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `coupon_order.${input.decision === 'checked' ? 'transfer_checked' : input.decision}`,
        entity: 'coupon_order',
        entityId: id,
        before: { status: o.status },
        after: {
          status:
            input.decision === 'approve'
              ? 'approved'
              : input.decision === 'reject'
                ? 'rejected'
                : o.status,
          reason: input.reason ?? null,
          value: o.value,
          ...(linkedSms
            ? {
                bankSmsMessageId: linkedSms.messageId,
                ...(linkedSms.rememberedName
                  ? { rememberedBankName: linkedSms.rememberedName }
                  : {}),
              }
            : {}),
        },
      });
      const row = await tx.couponOrder.findUniqueOrThrow({ where: { id } });
      return { order: { ...presentOrder(row), proof: await this.proof(row) } };
    });
  }

  /**
   * Decided 2026-12-10 (owner): every transfer sent on a day (Seoul), purchases and coupons, with
   * how it was decided and the proof, so staff can look back and find a mistake.
   */
  history(user: AuthUser, org: OrgContext, q: HistoryQuery) {
    const day = q.day ?? localDate(TZ, new Date());
    const sentAt = { gte: startOfSeoulDay(day), lt: startOfSeoulDay(addDays(day, 1)) };
    return this.run(user, org, async (tx) => {
      const [purchases, orders] = await Promise.all([
        tx.clientPurchase.findMany({
          where: { organizationId: org.organizationId, transferAmount: { gt: 0 }, sentAt },
          orderBy: { sentAt: 'desc' },
          take: 300,
        }),
        tx.couponOrder.findMany({
          where: { organizationId: org.organizationId, sentAt },
          orderBy: { sentAt: 'desc' },
          take: 300,
        }),
      ]);
      const names = await this.names(
        tx,
        [...purchases, ...orders].flatMap((r) => [r.userId, r.reviewedById ?? '']).filter(Boolean),
      );
      const items = [
        ...(await Promise.all(
          purchases.map(async (p) => ({
            kind: 'purchase' as const,
            id: p.id,
            receiptNo: receiptNo(p.id),
            client: { userId: p.userId, name: names.get(p.userId) ?? '' },
            amount: p.transferAmount,
            total: p.total,
            status: p.status,
            sentAt: p.sentAt,
            reviewedAt: p.reviewedAt,
            reviewedBy: p.reviewedById ? (names.get(p.reviewedById) ?? null) : null,
            rejectReason: p.rejectReason,
            autoApproved: p.autoApproved,
            transferCheckedAt: p.transferCheckedAt,
            senderName: p.senderName,
            smsReceived: p.smsReceivedAt !== null,
            nameMismatch: p.smsNameMismatch,
            amountDiffers: p.smsAmountDiffers,
            smsDepositAmount: p.smsDepositAmount,
            proof: await this.proof(p),
          })),
        )),
        ...(await Promise.all(
          orders.map(async (o) => ({
            kind: 'coupon' as const,
            id: o.id,
            receiptNo: receiptNo(o.id),
            client: { userId: o.userId, name: names.get(o.userId) ?? '' },
            amount: o.price,
            total: o.value,
            status: o.status,
            sentAt: o.sentAt,
            reviewedAt: o.reviewedAt,
            reviewedBy: o.reviewedById ? (names.get(o.reviewedById) ?? null) : null,
            rejectReason: o.rejectReason,
            autoApproved: o.autoApproved,
            transferCheckedAt: o.transferCheckedAt,
            senderName: o.senderName,
            smsReceived: o.smsReceivedAt !== null,
            nameMismatch: o.smsNameMismatch,
            amountDiffers: o.smsAmountDiffers,
            smsDepositAmount: o.smsDepositAmount,
            proof: await this.proof(o),
          })),
        )),
      ].sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0));
      const count = (st: string[]) => items.filter((i) => st.includes(i.status)).length;
      return {
        day,
        items,
        summary: {
          waiting: count(['pending_payment']),
          approved: count(['paid', 'checked', 'approved', 'refunded']),
          rejected: count(['rejected']),
          approvedAmount: items
            .filter((i) => ['paid', 'checked', 'approved', 'refunded'].includes(i.status))
            .reduce((n, i) => n + i.amount, 0),
        },
      };
    });
  }

  /**
   * Decided 2026-12-24 (owner, decision 2): stop matching deposits from a remembered bank name.
   * The row stays, marked forgotten; audited. Admins only.
   */
  forgetBankName(user: AuthUser, org: OrgContext, clientId: string, id: string) {
    return this.run(user, org, async (tx) => {
      const row = await tx.clientBankName.findFirst({
        where: { id, organizationId: org.organizationId, userId: clientId },
      });
      if (!row) throw Errors.notFound('Bank name');
      if (row.forgottenAt) throw Errors.conflict('ALREADY_FORGOTTEN', 'This name is forgotten.');
      const now = new Date();
      await tx.clientBankName.update({
        where: { id },
        data: { forgottenAt: now, forgottenBy: user.userId },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'client_bank_name.forget',
        entity: 'client_bank_name',
        entityId: id,
        before: { name: row.name, forgottenAt: null },
        after: { name: row.name, forgottenAt: now },
      });
      return { ok: true };
    });
  }

  /**
   * Decided 2026-12-10 (owner): approve a purchase transfer that was rejected by mistake. Admins
   * only, with a reason. The coupon part is held again (refused if the balance is now short), then
   * the purchase is paid as on a normal approval: stock and sales move once.
   */
  reapprovePurchase(user: AuthUser, org: OrgContext, id: string, reason: string) {
    return this.run(user, org, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!p) throw Errors.notFound('Purchase');
      if (p.status !== 'rejected') {
        throw Errors.conflict('NOT_REJECTED', 'Only a rejected transfer can be approved again.');
      }
      if (p.couponAmount > 0) {
        await this.asClient(tx, p.userId, user.userId, async () => {
          await lockClient(tx, p.userId);
          const b = await balanceAt(tx, p.userId, org.organizationId);
          if (b.balance < p.couponAmount) {
            throw Errors.unprocessable(
              'COUPON_SHORT',
              'The client no longer has the coupon balance this purchase used.',
            );
          }
        });
        await writeLedger(tx, {
          organizationId: p.organizationId,
          userId: p.userId,
          couponGroupId: p.couponGroupId,
          amount: -p.couponAmount,
          kind: 'hold',
          actorId: user.userId,
          purchaseId: p.id,
        });
      }
      const back = await tx.clientPurchase.updateMany({
        where: { id, status: 'rejected' },
        data: { status: 'pending_payment', rejectReason: null, version: { increment: 1 } },
      });
      if (back.count !== 1) throw Errors.conflict('ALREADY_DECIDED', 'This purchase was decided.');
      await markPaid(tx, p, user.userId, { reviewedById: user.userId });
      const linkedSms = await linkDepositByHand(tx, {
        organizationId: p.organizationId,
        kind: 'purchase',
        id: p.id,
        amount: p.transferAmount,
        sentAt: p.sentAt,
        by: user.userId,
        userId: p.userId,
        senderName: p.senderName,
      });
      await notifyClient(tx, p.organizationId, p.userId, 'client.transfer_approved', {
        purchaseId: p.id,
        amount: p.transferAmount,
        points: await pointsEarned(tx, p.id),
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'client_purchase.reapprove',
        entity: 'client_purchase',
        entityId: id,
        before: { status: 'rejected', rejectReason: p.rejectReason },
        after: {
          status: 'paid',
          reason,
          transferAmount: p.transferAmount,
          ...(linkedSms
            ? {
                bankSmsMessageId: linkedSms.messageId,
                ...(linkedSms.rememberedName
                  ? { rememberedBankName: linkedSms.rememberedName }
                  : {}),
              }
            : {}),
        },
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /** Decided 2026-12-10 (owner): the same for a coupon: its value is added to the balance once. */
  reapproveCouponOrder(user: AuthUser, org: OrgContext, id: string, reason: string) {
    return this.run(user, org, async (tx) => {
      const o = await tx.couponOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!o) throw Errors.notFound('Coupon order');
      if (o.status !== 'rejected') {
        throw Errors.conflict('NOT_REJECTED', 'Only a rejected transfer can be approved again.');
      }
      const back = await tx.couponOrder.updateMany({
        where: { id, status: 'rejected' },
        data: { status: 'pending_payment', rejectReason: null, version: { increment: 1 } },
      });
      if (back.count !== 1) throw Errors.conflict('ALREADY_DECIDED', 'This coupon was decided.');
      await approveCouponOrder(tx, o, user.userId, user.userId, false);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'coupon_order.reapprove',
        entity: 'coupon_order',
        entityId: id,
        before: { status: 'rejected', rejectReason: o.rejectReason },
        after: { status: 'approved', reason, value: o.value },
      });
      const row = await tx.couponOrder.findUniqueOrThrow({ where: { id } });
      return { order: { ...presentOrder(row), proof: await this.proof(row) } };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-10, HC-12: purchases and refunds
  // ---------------------------------------------------------------------------------------------

  purchases(user: AuthUser, org: OrgContext, q: PurchasesQuery) {
    return this.run(user, org, async (tx) => {
      const rows = await tx.clientPurchase.findMany({
        where: {
          organizationId: org.organizationId,
          status: q.status ?? { not: 'open' },
          ...(q.clientId ? { userId: q.clientId } : {}),
          ...(q.day
            ? { orderedAt: { gte: startOfSeoulDay(q.day), lt: startOfSeoulDay(addDays(q.day, 1)) } }
            : {}),
        },
        orderBy: { orderedAt: 'desc' },
        take: 300,
        select: { id: true },
      });
      const out = [];
      for (const r of rows) out.push(await this.presentPurchase(tx, r.id));
      return { purchases: out };
    });
  }

  purchase(user: AuthUser, org: OrgContext, id: string) {
    return this.run(user, org, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, organizationId: org.organizationId, status: { not: 'open' } },
        select: { id: true },
      });
      if (!p) throw Errors.notFound('Purchase');
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  refund(user: AuthUser, org: OrgContext, id: string, reason: string) {
    return this.run(user, org, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!p) throw Errors.notFound('Purchase');
      await refundPurchase(tx, p, user.userId, reason);
      // A refund the client asked for is answered by this one too.
      await tx.refundRequest.updateMany({
        where: { purchaseId: id, status: 'pending' },
        data: {
          status: 'approved',
          decidedById: user.userId,
          decidedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'client_purchase.refund',
        entity: 'client_purchase',
        entityId: id,
        before: { status: p.status },
        after: {
          status: 'refunded',
          reason,
          couponReturned: p.couponAmount,
          transferToPayBack: p.transferAmount,
        },
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /** Decided 2026-12-10 (owner): refunds clients asked for, with their purchase. */
  refundRequests(user: AuthUser, org: OrgContext, q: RefundRequestsQuery) {
    return this.run(user, org, async (tx) => {
      const rows = await tx.refundRequest.findMany({
        where: { organizationId: org.organizationId, status: q.status },
        orderBy: { createdAt: q.status === 'pending' ? 'asc' : 'desc' },
        take: 200,
      });
      const names = await this.names(
        tx,
        rows.map((r) => r.decidedById).filter((x): x is string => !!x),
      );
      const out = [];
      for (const r of rows) {
        out.push({
          id: r.id,
          status: r.status,
          reason: r.reason,
          refundAccount: r.refundAccount,
          declineReason: r.declineReason,
          createdAt: r.createdAt,
          decidedAt: r.decidedAt,
          decidedBy: r.decidedById ? (names.get(r.decidedById) ?? null) : null,
          purchase: await this.presentPurchase(tx, r.purchaseId),
        });
      }
      return { requests: out };
    });
  }

  /**
   * Decided 2026-12-10 (owner): admins approve a client's refund request (the usual refund: stock
   * and coupon back, pass cancelled; the transfer part is sent back by hand to the account the
   * client gave) or decline it with a reason the client sees.
   */
  decideRefund(user: AuthUser, org: OrgContext, id: string, input: RefundDecisionInput) {
    return this.run(user, org, async (tx) => {
      const r = await tx.refundRequest.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!r) throw Errors.notFound('Refund request');
      if (r.status !== 'pending') {
        throw Errors.conflict('ALREADY_DECIDED', 'This refund request was decided.');
      }
      const now = new Date();
      if (input.decision === 'approve') {
        const p = await tx.clientPurchase.findUniqueOrThrow({ where: { id: r.purchaseId } });
        const why = input.reason ?? `Client asked: ${r.reason}`;
        await refundPurchase(tx, p, user.userId, why);
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'client_purchase.refund',
          entity: 'client_purchase',
          entityId: p.id,
          before: { status: p.status },
          after: {
            status: 'refunded',
            reason: why,
            couponReturned: p.couponAmount,
            transferToPayBack: p.transferAmount,
            refundAccount: r.refundAccount,
            refundRequestId: r.id,
          },
        });
      }
      const done = await tx.refundRequest.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: input.decision === 'approve' ? 'approved' : 'declined',
          decidedById: user.userId,
          decidedAt: now,
          declineReason: input.decision === 'decline' ? input.reason! : null,
          version: { increment: 1 },
        },
      });
      if (done.count !== 1) {
        throw Errors.conflict('ALREADY_DECIDED', 'This refund request was decided.');
      }
      await notifyClient(tx, org.organizationId, r.userId, 'client.refund_decided', {
        refundRequestId: r.id,
        purchaseId: r.purchaseId,
        approved: input.decision === 'approve',
        reason: input.reason ?? null,
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `refund_request.${input.decision}`,
        entity: 'refund_request',
        entityId: id,
        before: { status: 'pending' },
        after: {
          status: input.decision === 'approve' ? 'approved' : 'declined',
          reason: input.reason ?? null,
        },
      });
      return { purchase: await this.presentPurchase(tx, r.purchaseId) };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // HC-9, HC-13: coupons
  // ---------------------------------------------------------------------------------------------

  offers(user: AuthUser, org: OrgContext) {
    return this.run(user, org, async (tx) => {
      const rows = await tx.couponOffer.findMany({
        where: { organizationId: org.organizationId },
        orderBy: [{ active: 'desc' }, { price: 'asc' }],
      });
      return {
        offers: rows.map((r) => ({ id: r.id, price: r.price, value: r.value, active: r.active })),
        couponGroupId: await couponGroupOf(tx, org.organizationId),
      };
    });
  }

  addOffer(user: AuthUser, org: OrgContext, price: number, value: number) {
    return this.run(user, org, async (tx) => {
      const row = await tx.couponOffer.create({
        data: { organizationId: org.organizationId, price, value, createdById: user.userId },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'coupon_offer.create',
        entity: 'coupon_offer',
        entityId: row.id,
        after: { price, value },
      });
      return { offer: { id: row.id, price, value, active: true } };
    });
  }

  setOffer(user: AuthUser, org: OrgContext, id: string, active: boolean) {
    return this.run(user, org, async (tx) => {
      const row = await tx.couponOffer.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!row) throw Errors.notFound('Offer');
      await tx.couponOffer.update({ where: { id }, data: { active, version: { increment: 1 } } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'coupon_offer.update',
        entity: 'coupon_offer',
        entityId: id,
        before: { active: row.active },
        after: { active },
      });
      return { offer: { id, price: row.price, value: row.value, active } };
    });
  }

  /** HC-9: add or take away balance by hand, with a reason; never below zero. */
  adjust(user: AuthUser, org: OrgContext, clientId: string, amount: number, reason: string) {
    return this.run(user, org, async (tx) => {
      await this.storeClient(tx, org.organizationId, clientId);
      const result = await this.asClient(tx, clientId, user.userId, async () => {
        await lockClient(tx, clientId);
        const b = await balanceAt(tx, clientId, org.organizationId);
        if (b.balance + amount < 0) {
          throw Errors.unprocessable('COUPON_SHORT', 'The balance cannot go below zero.');
        }
        return b;
      });
      await writeLedger(tx, {
        organizationId: org.organizationId,
        userId: clientId,
        couponGroupId: result.groupId,
        amount,
        kind: 'adjust',
        actorId: user.userId,
        reason,
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'coupon.adjust',
        entity: 'user',
        entityId: clientId,
        before: { balance: result.balance },
        after: { balance: result.balance + amount, amount, reason },
      });
      return { balance: result.balance + amount };
    });
  }

  /**
   * Decided 2026-12-10 (owner): an admin adds or takes a client's points at this store, with a
   * reason; taking them is how points are used for now (a gift or discount at the counter). The
   * balance may not go below zero this way. Audited.
   */
  adjustPoints(user: AuthUser, org: OrgContext, clientId: string, input: PointsAdjustInput) {
    return this.run(user, org, async (tx) => {
      await this.storeClient(tx, org.organizationId, clientId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`points:${org.organizationId}:${clientId}`}))`;
      const before = await pointsAt(tx, clientId, org.organizationId);
      if (before + input.amount < 0) {
        throw Errors.unprocessable('POINTS_SHORT', 'The client does not have that many points.');
      }
      const row = await tx.pointLedger.create({
        data: {
          organizationId: org.organizationId,
          userId: clientId,
          amount: input.amount,
          kind: 'adjust',
          actorId: user.userId,
          reason: input.reason,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'points.adjust',
        entity: 'point_ledger',
        entityId: row.id,
        before: { balance: before },
        after: { balance: before + input.amount, amount: input.amount, reason: input.reason },
      });
      if (input.amount > 0)
        await notifyClient(tx, org.organizationId, clientId, 'client.points_added', {
          points: input.amount,
          balance: before + input.amount,
          reason: input.reason,
        });
      return { points: before + input.amount };
    });
  }

  /** Stores the caller owns (for making a coupon group). */
  ownedStores(user: AuthUser) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.membership.findMany({
        where: {
          userId: user.userId,
          status: 'active',
          owner: true,
          removedAt: null,
          organization: { type: 'contractor' },
        },
        select: { organization: { select: { id: true, name: true } } },
      });
      return { stores: rows.map((r) => r.organization) };
    });
  }

  groups(user: AuthUser, org: OrgContext) {
    this.assertStore(org);
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      // Read outside the store's context, so every store in the group shows.
      const mine = await tx.couponGroupStore.findFirst({
        where: { organizationId: org.organizationId, removedAt: null },
        select: { groupId: true },
      });
      if (!mine) return { group: null };
      return { group: await this.presentGroup(tx, mine.groupId, user.userId) };
    });
  }

  /** HC-13: only someone who owns every store in the group makes or changes it. */
  createGroup(user: AuthUser, org: OrgContext, name: string, storeIds: string[]) {
    this.assertStore(org);
    const ids = [...new Set([org.organizationId, ...storeIds])];
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertOwnerOfAll(tx, user.userId, ids);
      for (const s of ids) {
        await switchOrganization(tx, s);
        if (await couponGroupOf(tx, s)) {
          throw Errors.conflict('IN_A_GROUP', 'One of these stores is already in a coupon group.');
        }
      }
      await switchOrganization(tx, org.organizationId);
      const group = await tx.couponGroup.create({
        data: { organizationId: org.organizationId, name, createdById: user.userId },
      });
      for (const s of ids) {
        await switchOrganization(tx, s);
        await tx.couponGroupStore.create({
          data: { organizationId: s, groupId: group.id, addedById: user.userId },
        });
        await this.audit.record(tx, {
          organizationId: s,
          actor: actorFor(user),
          action: 'coupon_group.join',
          entity: 'coupon_group',
          entityId: group.id,
          after: { name, storeIds: ids },
        });
      }
      return { id: group.id };
    });
  }

  updateGroup(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: { name?: string; storeIds?: string[] },
  ) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const mine = await tx.couponGroupStore.findFirst({
        where: { organizationId: org.organizationId, groupId: id, removedAt: null },
      });
      if (!mine) throw Errors.notFound('Coupon group');
      const now = new Date();
      // Every store in the group now: read as the caller outside any store.
      await switchOrganization(tx, '');
      const group = await tx.couponGroup.findFirst({ where: { id } });
      const current = (
        await tx.couponGroupStore.findMany({
          where: { groupId: id, removedAt: null },
          select: { organizationId: true },
        })
      ).map((r) => r.organizationId);
      const next = input.storeIds ? [...new Set(input.storeIds)] : current;
      await this.assertOwnerOfAll(tx, user.userId, [...new Set([...current, ...next])]);
      for (const s of next.filter((x) => !current.includes(x))) {
        await switchOrganization(tx, s);
        if (await couponGroupOf(tx, s)) {
          throw Errors.conflict('IN_A_GROUP', 'One of these stores is already in a coupon group.');
        }
        await tx.couponGroupStore.create({
          data: { organizationId: s, groupId: id, addedById: user.userId },
        });
        await this.audit.record(tx, {
          organizationId: s,
          actor: actorFor(user),
          action: 'coupon_group.join',
          entity: 'coupon_group',
          entityId: id,
          after: { storeIds: next },
        });
      }
      for (const s of current.filter((x) => !next.includes(x))) {
        await switchOrganization(tx, s);
        await tx.couponGroupStore.updateMany({
          where: { organizationId: s, groupId: id, removedAt: null },
          data: { removedAt: now, removedById: user.userId },
        });
        await this.audit.record(tx, {
          organizationId: s,
          actor: actorFor(user),
          action: 'coupon_group.leave',
          entity: 'coupon_group',
          entityId: id,
          before: { storeIds: current },
          after: { storeIds: next },
        });
      }
      if (input.name !== undefined && group && input.name !== group.name) {
        await switchOrganization(tx, group.organizationId);
        await tx.couponGroup.update({
          where: { id },
          data: { name: input.name, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: group.organizationId,
          actor: actorFor(user),
          action: 'coupon_group.rename',
          entity: 'coupon_group',
          entityId: id,
          before: { name: group.name },
          after: { name: input.name },
        });
      }
      await switchOrganization(tx, '');
      return { group: await this.presentGroup(tx, id, user.userId) };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // PASS-3, PASS-4: the pass check
  // ---------------------------------------------------------------------------------------------

  /**
   * Checks a scanned pass. Valid once: the pass is marked used and the purchase checked in one
   * conditional update, so two checks at once cannot both pass. Every check is audited.
   */
  checkPass(user: AuthUser, org: OrgContext, code: string) {
    return this.run(user, org, async (tx) => {
      const token = passToken(code);
      const pass = token
        ? await tx.purchasePass.findFirst({
            where: { tokenHash: hashPassToken(token), organizationId: org.organizationId },
          })
        : null;
      const now = new Date();
      let reason: 'unknown' | 'used' | 'expired' | 'not_paid' | 'refunded' | 'replaced' | null =
        null;
      let p: Awaited<ReturnType<typeof tx.clientPurchase.findUnique>> = null;
      if (!pass) reason = 'unknown';
      else {
        p = await tx.clientPurchase.findUnique({ where: { id: pass.purchaseId } });
        if (pass.usedAt) reason = 'used';
        else if (p?.status === 'refunded') reason = 'refunded';
        else if (pass.cancelledAt) reason = 'replaced';
        else if (pass.expiresAt <= now) reason = 'expired';
        else if (p?.status !== 'paid' && !waitingCheck(p))
          reason = p?.status === 'checked' ? 'used' : 'not_paid';
      }
      // Decided 2026-12-16 (owner): a waiting pass (the store checks the transfer by hand) lets
      // the client leave; the purchase stays waiting for payment until the store decides.
      const waiting = !reason && waitingCheck(p);
      const payLater = waiting && p?.payLaterAt ? p : null;
      if (!reason && pass) {
        const used = await tx.purchasePass.updateMany({
          where: { id: pass.id, usedAt: null, cancelledAt: null },
          data: { usedAt: now, usedById: user.userId },
        });
        const checked = waiting
          ? { count: 1 }
          : await tx.clientPurchase.updateMany({
              where: { id: pass.purchaseId, status: 'paid' },
              data: { status: 'checked', checkedAt: now, version: { increment: 1 } },
            });
        if (used.count !== 1 || checked.count !== 1) reason = 'used';
      }
      const valid = reason === null;
      // Decided 2026-12-10 (owner): staff may shop at their own store; the check says so, and
      // warns (and audits) when someone checks their own pass.
      const staff = p ? await this.isStaff(tx, org.organizationId, p.userId) : false;
      const ownPass = p?.userId === user.userId;
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'purchase_pass.check',
        entity: pass ? 'client_purchase' : 'organization',
        entityId: pass?.purchaseId ?? org.organizationId,
        after: {
          valid,
          reason,
          ...(waiting && valid ? { waiting: true } : {}),
          ...(payLater && valid ? { payLater: true } : {}),
          ...(staff ? { staff } : {}),
          ...(ownPass ? { ownPass } : {}),
        },
      });
      const usedPass =
        pass && reason === 'used'
          ? await tx.purchasePass.findFirst({
              where: { purchaseId: pass.purchaseId, usedAt: { not: null } },
              select: { usedAt: true },
            })
          : null;
      const client = p ? ((await this.names(tx, [p.userId])).get(p.userId) ?? '') : null;
      return {
        valid,
        reason,
        /** Valid, but the transfer is still being checked by hand (the store decides later). */
        waiting: valid && waiting,
        /** Decided 2026-12-30: valid, and the client pays by this day. */
        payBy: valid && payLater ? (payLater.payBy?.toISOString().slice(0, 10) ?? null) : null,
        usedAt: usedPass?.usedAt ?? null,
        ownPass,
        purchase: p
          ? {
              id: p.id,
              receiptNo: receiptNo(p.id),
              itemCount: p.itemCount,
              total: p.total,
              paidAt: p.paidAt,
              transferAmount: p.transferAmount,
              senderName: p.senderName,
              client,
              staff,
              lines: valid
                ? await tx.clientPurchaseLine.findMany({
                    where: { purchaseId: p.id },
                    orderBy: { createdAt: 'asc' },
                    select: { name: true, quantity: true, unitPrice: true },
                  })
                : [],
            }
          : null,
      };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------------------------

  private assertStore(org: OrgContext) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
  }

  private run<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), fn);
  }

  /** Reads a client's own rows (their coupon money across a group) inside the store's request. */
  private async asClient<T>(tx: Tx, clientId: string, staffId: string, fn: () => Promise<T>) {
    await switchUser(tx, clientId);
    try {
      return await fn();
    } finally {
      await switchUser(tx, staffId);
    }
  }

  /** Decided 2026-12-30: whether memberships are on here, and this client's, with what would go back. */
  private async memberOf(tx: Tx, storeId: string, clientId: string) {
    const s = await settingsFor(tx, storeId);
    const open = await openMemberships(tx, storeId, clientId);
    return {
      on: s.membershipEnabled,
      days: s.membershipDays,
      until: open.at(-1)?.endsAt ?? null,
      unused: open.reduce((n, m) => n + unusedPart(m), 0),
    };
  }

  private async storeClient(tx: Tx, storeId: string, clientId: string) {
    const sc = await tx.storeClient.findFirst({
      where: { organizationId: storeId, userId: clientId },
    });
    if (!sc) throw Errors.notFound('Client');
    return sc;
  }

  private async product(tx: Tx, storeId: string, productId: string) {
    const p = await tx.product.findFirst({
      where: { id: productId, organizationId: storeId, deletedAt: null },
      select: { id: true },
    });
    if (!p) throw Errors.validation({ productId: ['Unknown product.'] });
  }

  private async assertOwnerOfAll(tx: Tx, userId: string, storeIds: string[]) {
    const owned = await tx.membership.findMany({
      where: {
        userId,
        organizationId: { in: storeIds },
        status: 'active',
        owner: true,
        removedAt: null,
        organization: { type: 'contractor' },
      },
      select: { organizationId: true },
    });
    if (owned.length !== storeIds.length) {
      throw Errors.forbidden('Only an owner of every store in the group can do this.');
    }
  }

  private async presentGroup(tx: Tx, id: string, userId: string) {
    const g = await tx.couponGroup.findUniqueOrThrow({ where: { id } });
    const stores = await tx.couponGroupStore.findMany({
      where: { groupId: id, removedAt: null },
      select: { organizationId: true, addedAt: true },
    });
    const orgs = await tx.organization.findMany({
      where: { id: { in: stores.map((s) => s.organizationId) } },
      select: { id: true, name: true },
    });
    const owned = await tx.membership.count({
      where: {
        userId,
        organizationId: { in: stores.map((s) => s.organizationId) },
        status: 'active',
        owner: true,
      },
    });
    return {
      id: g.id,
      name: g.name,
      stores: stores.map((s) => ({
        id: s.organizationId,
        name: orgs.find((o) => o.id === s.organizationId)?.name ?? '',
        addedAt: s.addedAt,
      })),
      canManage: owned === stores.length,
    };
  }

  /** Whether this person works at the store (an active membership, not removed). */
  private async isStaff(tx: Tx, storeId: string, userId: string) {
    const m = await tx.membership.findFirst({
      where: { organizationId: storeId, userId, status: 'active', removedAt: null },
      select: { id: true },
    });
    return m !== null;
  }

  private async names(tx: Tx, ids: string[]) {
    const rows = await tx.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async cards(tx: Tx, storeId: string, ids: string[]) {
    const products = await tx.product.findMany({
      where: { id: { in: ids }, organizationId: storeId },
      select: { id: true, name: true, imageUrl: true },
    });
    const prices = await clientPrices(tx, storeId, ids);
    const out = [];
    for (const id of ids) {
      const p = products.find((x) => x.id === id);
      if (!p) continue;
      out.push({
        productId: p.id,
        name: p.name,
        imageUrl: p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null,
        price: prices.get(id)?.price ?? null,
      });
    }
    return out;
  }

  /** HC-10: a purchase as the store sees it, with the payment split and the pass. */
  /**
   * Decided 2026-12-10 (owner): the client's transfer screenshot or receipt, as a short-lived
   * private link; null for transfers sent before proofs were required.
   */
  private async proof(row: ProofRow) {
    return row.proofKey
      ? { url: await this.storage.signedUrl(row.proofKey), type: row.proofType ?? 'image/jpeg' }
      : null;
  }

  private async presentPurchase(tx: Tx, id: string) {
    const p = await tx.clientPurchase.findUniqueOrThrow({ where: { id } });
    const [lines, pass, names] = await Promise.all([
      tx.clientPurchaseLine.findMany({
        where: { purchaseId: id },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          productId: true,
          name: true,
          quantity: true,
          unitPrice: true,
          priceSource: true,
          scaleLabel: true,
        },
      }),
      tx.purchasePass.findFirst({
        where: { purchaseId: id, usedAt: { not: null } },
        select: { usedAt: true, usedById: true },
      }),
      this.names(
        tx,
        [p.userId, p.reviewedById, p.refundedById, p.transferCheckedBy].filter(
          (x): x is string => !!x,
        ),
      ),
    ]);
    const usedBy = pass?.usedById
      ? (await this.names(tx, [pass.usedById])).get(pass.usedById)
      : null;
    return {
      id: p.id,
      receiptNo: receiptNo(p.id),
      // Decided 2026-12-10 (owner): a store or bakery account may also shop; a purchase by this
      // store's own staff is marked.
      client: {
        userId: p.userId,
        name: names.get(p.userId) ?? '',
        staff: await this.isStaff(tx, p.organizationId, p.userId),
      },
      status: p.status,
      total: p.total,
      itemCount: p.itemCount,
      couponAmount: p.couponAmount,
      transferAmount: p.transferAmount,
      /** Decided 2026-12-18 (owner): won the store's transfer discount took off, and its percent. */
      transferDiscount: p.transferDiscount,
      transferDiscountRate: p.transferDiscountBp / 100,
      orderedAt: p.orderedAt,
      sentAt: p.sentAt,
      paidAt: p.paidAt,
      checkedAt: p.checkedAt,
      autoApproved: p.autoApproved,
      transferCheckedAt: p.transferCheckedAt,
      reviewedBy: p.reviewedById ? (names.get(p.reviewedById) ?? null) : null,
      reviewedAt: p.reviewedAt,
      rejectReason: p.rejectReason,
      refundedAt: p.refundedAt,
      refundedBy: p.refundedById ? (names.get(p.refundedById) ?? null) : null,
      refundReason: p.refundReason,
      cancelledAt: p.cancelledAt,
      pass: pass ? { usedAt: pass.usedAt, usedBy: usedBy ?? null } : null,
      senderName: p.senderName,
      payLaterAt: p.payLaterAt,
      payBy: p.payBy?.toISOString().slice(0, 10) ?? null,
      smsReceived: p.smsReceivedAt !== null,
      nameMismatch: p.smsNameMismatch,
      amountDiffers: p.smsAmountDiffers,
      smsDepositAmount: p.smsDepositAmount,
      proof: await this.proof(p),
      lines: lines.map((l) => ({ ...l, lineTotal: l.quantity * l.unitPrice })),
    };
  }
}

interface ProofRow {
  proofKey: string | null;
  proofType: string | null;
}

/** Issue 146: without a saved place HayPay can never find a client inside this store. */
async function hasPlace(tx: Tx, organizationId: string) {
  const o = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { latitude: true, longitude: true },
  });
  return o.latitude !== null && o.longitude !== null;
}

function present(s: {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  autoApproveTransfers: boolean;
  autoApproveCoupons: boolean;
  passMinutes: number;
  pointsEnabled: boolean;
  pointsRateBp: number;
  unregisteredReports: boolean;
  scanAnywhere: boolean;
  joinRadiusM: number;
  transferDiscountBp: number;
  payLaterEnabled: boolean;
  payLaterMax: number;
  payLaterDays: number;
  membershipEnabled: boolean;
  membershipPrice: number;
  membershipDays: number;
  membershipDiscountBp: number;
  version: number;
}) {
  return {
    pointsEnabled: s.pointsEnabled,
    /** Percent of the transfer part given as points. */
    pointsRate: s.pointsRateBp / 100,
    bankName: s.bankName,
    accountNumber: s.accountNumber,
    accountHolder: s.accountHolder,
    autoApproveTransfers: s.autoApproveTransfers,
    autoApproveCoupons: s.autoApproveCoupons,
    unregisteredReports: s.unregisteredReports,
    scanAnywhere: s.scanAnywhere,
    /** Metres from the store's pin within which a client is inside and connected automatically. */
    joinRadiusM: s.joinRadiusM,
    /** Percent off the transfer part of each purchase; 0 = off. */
    transferDiscount: s.transferDiscountBp / 100,
    /** Decided 2026-12-30: known clients may take the items now and transfer by a date. */
    payLater: s.payLaterEnabled,
    payLaterMax: s.payLaterMax,
    payLaterDays: s.payLaterDays,
    /** Decided 2026-12-30: clients may buy a membership; its price in coupon money and percent. */
    membership: s.membershipEnabled,
    membershipPrice: s.membershipPrice,
    membershipDays: s.membershipDays,
    membershipDiscount: s.membershipDiscountBp / 100,
    passMinutes: s.passMinutes,
    ready: hasBankAccount(s),
    version: s.version,
  };
}

function presentLink(
  storeId: string,
  row: { id: string; token: string; createdAt: Date; lastUsedAt: Date | null },
) {
  return {
    id: row.id,
    storeId,
    token: row.token,
    /** The client app's path; the app adds its own address. */
    path: `/join/${storeId}/${row.token}`,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

function presentOrder(o: {
  id: string;
  userId: string;
  price: number;
  value: number;
  status: string;
  sentAt: Date | null;
  reviewedAt: Date | null;
  rejectReason: string | null;
  autoApproved: boolean;
  transferCheckedAt: Date | null;
  smsReceivedAt?: Date | null;
  smsNameMismatch?: boolean;
  smsAmountDiffers?: boolean;
  smsDepositAmount?: number | null;
  createdAt: Date;
}) {
  return {
    id: o.id,
    receiptNo: receiptNo(o.id),
    userId: o.userId,
    price: o.price,
    value: o.value,
    status: o.status,
    sentAt: o.sentAt,
    reviewedAt: o.reviewedAt,
    rejectReason: o.rejectReason,
    autoApproved: o.autoApproved,
    transferCheckedAt: o.transferCheckedAt,
    smsReceived: !!o.smsReceivedAt,
    nameMismatch: !!o.smsNameMismatch,
    amountDiffers: !!o.smsAmountDiffers,
    smsDepositAmount: o.smsDepositAmount ?? null,
    createdAt: o.createdAt,
  };
}

/** Decided 2026-12-16 (owner): waiting for payment, with a manual transfer check asked for. */
function waitingCheck(
  p: { status: string; manualCheckAt: Date | null; payLaterAt: Date | null } | null,
): boolean {
  // Decided 2026-12-30: a purchase taken to pay later may leave too.
  return p?.status === 'pending_payment' && (p.manualCheckAt !== null || p.payLaterAt !== null);
}
