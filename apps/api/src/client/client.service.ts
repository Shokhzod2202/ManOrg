import { HttpStatus, Injectable } from '@nestjs/common';
import { DAY_MS, memberPrice, memberRate, openMemberships } from '../checkout/membership';
import { type JoinMembershipInput } from '../checkout/membership.schemas';
import { MembershipService } from '../checkout/membership.service';
import { randomUUID } from 'node:crypto';
import { AuditService, userActor } from '../audit/audit.service';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../auth/password';
import { TokensService } from '../auth/tokens.service';
import {
  balanceAt,
  clientPrices,
  couponGroupOf,
  hasBankAccount,
  lockClient,
  markPaid,
  newPassToken,
  pointsAt,
  receiptNo,
  releaseHold,
  JOIN_RADIUS_MAX_M,
  settingsFor,
  shownToClients,
  shownPhone,
  transferDiscountFor,
  writeLedger,
} from '../checkout/core';
import { AppError, Errors } from '../common/errors';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { barcodeForms } from '../market/gtin';
import { parseScaleBarcode, scaleItemBarcodes } from '../market/scale-barcode';
import { BankSmsService } from '../checkout/bank-sms.service';
import { assertPayLater, payLaterOffer } from '../checkout/pay-later';
import { approveCouponOrder } from './coupon-approve';

export { approveCouponOrder } from './coupon-approve';
import { NotificationsService } from '../notifications/notifications.service';
import { CONTENT_TYPES, type FileExt, newKey, sniffProof } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import {
  type AddLineInput,
  type RefundRequestInput,
  type SignUpInput,
  type PhoneSignInInput,
  type StartShoppingInput,
  type UpdateMeInput,
} from './client.schemas';

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Statuses a client sees in their history (an open basket is not a purchase yet). */
const HISTORY = ['pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'];

const lineSelect = {
  id: true,
  productId: true,
  name: true,
  quantity: true,
  unitPrice: true,
  priceSource: true,
  scaleLabel: true,
  createdAt: true,
} as const;

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md): the client side of Handheld Checkout. A client
 * is an account with a client profile and no membership. Requests run as the client
 * (app.user_id); inside a store they also run in that store's context once the server has checked
 * the client is connected to it, and only that store's public catalog and the client's own rows
 * are returned.
 */
@Injectable()
export class ClientService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly tokens: TokensService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly bankSms: BankSmsService,
    private readonly memberships: MembershipService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // AUTH-1 to AUTH-4: account
  // ---------------------------------------------------------------------------------------------

  /**
   * AUTH-1: name, password and a Korean mobile number are required. Decided 2026-12-18 (owner):
   * email is optional.
   */
  async signUp(input: SignUpInput) {
    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    return this.db.run({ organizationId: null, userId: id }, async (tx) => {
      if (input.email) {
        const taken = await tx.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        });
        if (taken)
          throw Errors.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
      }
      const user = await tx.user.create({
        data: { id, name: input.name, email: input.email ?? null, passwordHash },
        select: { id: true, name: true, email: true },
      });
      try {
        await tx.clientProfile.create({ data: { userId: id, phone: input.phone } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw Errors.conflict('PHONE_TAKEN', 'An account with this phone number already exists.');
        }
        throw e;
      }
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(id),
        action: 'client.sign_up',
        entity: 'user',
        entityId: id,
        after: { ...user, phone: input.phone },
      });
      return {
        user,
        client: { phone: input.phone, phoneVerified: false },
        tokens: await this.tokens.issuePair(tx, id),
      };
    });
  }

  /**
   * Decided 2026-12-18 (owner): sign in with the mobile number and password. The number is looked
   * up through a read rule that shows only the row with exactly that number, set for this one
   * transaction. A wrong number and a wrong password give the same answer, and the password check
   * takes the same time either way, so the API never tells whether a number has an account.
   */
  async phoneSignIn(input: PhoneSignInInput) {
    const user = await this.db.run({ organizationId: null, userId: null }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.phone_sign_in', ${input.phone}, true)`;
      const profile = await tx.clientProfile.findUnique({
        where: { phone: input.phone },
        select: { userId: true },
      });
      return profile
        ? tx.user.findUnique({
            where: { id: profile.userId },
            select: { id: true, name: true, email: true, passwordHash: true, deletedAt: true },
          })
        : null;
    });
    const ok =
      user && !user.deletedAt && user.passwordHash
        ? await verifyPassword(user.passwordHash, input.password)
        : await verifyAgainstDummy(input.password);
    if (!user || !ok) throw Errors.unauthenticated('Phone number or password is incorrect.');
    return this.db.run({ organizationId: null, userId: user.id }, async (tx) => ({
      user: { id: user.id, name: user.name, email: user.email },
      tokens: await this.tokens.issuePair(tx, user.id),
    }));
  }

  /**
   * Decided 2026-12-10 (owner): a signed-in account without a client profile (a store or bakery
   * account) starts shopping: the client profile is added with its mobile number. Signing in
   * proved the password, so nobody can add shopping to another person's account. Audited.
   * Calling it again changes nothing.
   */
  async startShopping(userId: string, input: StartShoppingInput) {
    await this.db.run({ organizationId: null, userId }, async (tx) => {
      const existing = await tx.clientProfile.findUnique({ where: { userId } });
      if (existing) return;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { deletedAt: true },
      });
      if (!user || user.deletedAt) throw Errors.unauthenticated();
      try {
        await tx.clientProfile.create({ data: { userId, phone: input.phone } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw Errors.conflict('PHONE_TAKEN', 'An account with this phone number already exists.');
        }
        throw e;
      }
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(userId),
        action: 'client.start_shopping',
        entity: 'user',
        entityId: userId,
        after: { phone: input.phone },
      });
    });
    return this.me(userId);
  }

  me(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      const profile = await this.profile(tx, userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, name: true, email: true, locale: true },
      });
      return {
        ...user,
        phone: profile.phone,
        phoneVerified: profile.phoneVerifiedAt !== null,
        bankHolderName: profile.bankHolderName,
      };
    });
  }

  /** AUTH-4: name and phone; a phone change is audited with the old and new number. */
  async updateMe(userId: string, input: UpdateMeInput) {
    await this.db.run({ organizationId: null, userId }, async (tx) => {
      const profile = await this.profile(tx, userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      });
      if (input.name !== undefined && input.name !== user.name) {
        await tx.user.update({ where: { id: userId }, data: { name: input.name } });
      }
      if (input.phone !== undefined && input.phone !== profile.phone) {
        try {
          await tx.clientProfile.update({
            where: { userId },
            data: { phone: input.phone, phoneVerifiedAt: null },
          });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
            throw Errors.conflict(
              'PHONE_TAKEN',
              'An account with this phone number already exists.',
            );
          }
          throw e;
        }
      }
      if (input.bankHolderName !== undefined && input.bankHolderName !== profile.bankHolderName) {
        await tx.clientProfile.update({
          where: { userId },
          data: { bankHolderName: input.bankHolderName },
        });
      }
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(userId),
        action: 'client.update',
        entity: 'user',
        entityId: userId,
        before: { name: user.name, phone: profile.phone, bankHolderName: profile.bankHolderName },
        after: {
          name: input.name ?? user.name,
          phone: input.phone ?? profile.phone,
          bankHolderName: input.bankHolderName ?? profile.bankHolderName,
        },
      });
    });
    return this.me(userId);
  }

  // ---------------------------------------------------------------------------------------------
  // CL-2 to CL-4: stores
  // ---------------------------------------------------------------------------------------------

  /** What the join link shows before signing in: the store's name. A wrong or old link is 404. */
  async preview(storeId: string, token: string) {
    const link = await this.findLink(storeId, token);
    return this.db.run({ organizationId: storeId, userId: link.createdById }, async (tx) => {
      const o = await tx.organization.findUnique({
        where: { id: storeId },
        select: { id: true, name: true, address: true, type: true },
      });
      if (!o || o.type !== 'contractor') throw Errors.notFound('Link');
      return { store: { id: o.id, name: o.name, address: o.address } };
    });
  }

  /** CL-2: connects the client to the store; opening the link again just says so. */
  async join(userId: string, storeId: string, token: string, source: 'link' | 'qr') {
    const link = await this.findLink(storeId, token);
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      await this.profile(tx, userId);
      const o = await tx.organization.findUnique({
        where: { id: storeId },
        select: { id: true, name: true, type: true },
      });
      if (!o || o.type !== 'contractor') throw Errors.notFound('Link');
      const now = new Date();
      const existing = await tx.storeClient.findUnique({
        where: { organizationId_userId: { organizationId: storeId, userId } },
      });
      if (existing && !existing.leftAt) {
        await tx.storeClient.update({ where: { id: existing.id }, data: { lastVisitAt: now } });
        return { store: { id: o.id, name: o.name }, alreadyJoined: true };
      }
      const row = existing
        ? await tx.storeClient.update({
            where: { id: existing.id },
            data: { leftAt: null, lastVisitAt: now, source },
          })
        : await tx.storeClient.create({ data: { organizationId: storeId, userId, source } });
      await tx.clientJoinLink.update({ where: { id: link.id }, data: { lastUsedAt: now } });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'store_client.join',
        entity: 'store_client',
        entityId: row.id,
        before: existing ? { leftAt: existing.leftAt } : null,
        after: { joinLinkId: link.id, source },
      });
      return { store: { id: o.id, name: o.name }, alreadyJoined: false };
    });
  }

  /** CL-3: the client's stores, newest visit first. */
  stores(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const rows = await tx.storeClient.findMany({
        where: { userId, leftAt: null },
        orderBy: { lastVisitAt: 'desc' },
        select: { organizationId: true, joinedAt: true, lastVisitAt: true },
      });
      const orgs = await tx.organization.findMany({
        where: { id: { in: rows.map((r) => r.organizationId) } },
        select: {
          id: true,
          name: true,
          address: true,
          logoKey: true,
          latitude: true,
          longitude: true,
        },
      });
      const logos = new Map<string, string>();
      for (const o of orgs) if (o.logoKey) logos.set(o.id, await this.storage.signedUrl(o.logoKey));
      const baskets = await tx.clientPurchase.findMany({
        where: { userId, status: 'open' },
        select: { organizationId: true, itemCount: true },
      });
      return {
        stores: rows.map((r) => {
          const o = orgs.find((x) => x.id === r.organizationId);
          return {
            id: r.organizationId,
            name: o?.name ?? '',
            address: o?.address ?? null,
            // Decided 2026-12-10 (owner): shown at the very top of the client app.
            logoUrl: logos.get(r.organizationId) ?? null,
            // Decided 2026-12-15 (owner): HayPay's Stores tab shows the stores on a map.
            ...where(o),
            joinedAt: r.joinedAt,
            lastVisitAt: r.lastVisitAt,
            basketCount: baskets.find((b) => b.organizationId === r.organizationId)?.itemCount ?? 0,
          };
        }),
      };
    });
  }

  /**
   * Decided 2026-12-16 (owner): every store with a map pin, for HayPay's map, whether or not the
   * client has joined it. `usesHayPay` is a store taking HayPay clients (an active client join
   * link); the rest show as "doesn't use HayPay yet". Only public store facts are returned.
   */
  map(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const mine = new Set(
        (
          await tx.storeClient.findMany({
            where: { userId, leftAt: null },
            select: { organizationId: true },
          })
        ).map((r) => r.organizationId),
      );
      const orgs = await tx.organization.findMany({
        where: {
          type: 'contractor',
          deletedAt: null,
          latitude: { not: null },
          longitude: { not: null },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: MAP_MAX_STORES,
        select: {
          id: true,
          name: true,
          address: true,
          logoKey: true,
          latitude: true,
          longitude: true,
        },
      });
      const stores = [];
      for (const o of orgs) {
        // Join links are each store's own rows: read them in that store's context.
        await switchOrganization(tx, o.id);
        const link = await tx.clientJoinLink.findFirst({
          where: { organizationId: o.id, revokedAt: null },
          select: { id: true },
        });
        stores.push({
          id: o.id,
          name: o.name,
          address: o.address,
          logoUrl: o.logoKey ? await this.storage.signedUrl(o.logoKey) : null,
          ...where(o),
          usesHayPay: Boolean(link),
          joined: mine.has(o.id),
        });
      }
      return { stores };
    });
  }

  /**
   * Decided 2026-12-16 (owner): the store the client is standing in, when they open Scan (and,
   * since 2026-12-21, the Map tab). Decided 2026-12-21 (owner): "inside" is within the store's own
   * radius of its pin (40 m unless its admin changed it, 20 to 500 m); the nearest store the
   * client is inside wins. A store that uses HayPay connects the client automatically (no join
   * link needed: being there is the proof) and notes the time, which lets them scan there for the
   * next hours. A store that does not use HayPay yet is only named.
   */
  here(userId: string, input: { latitude: number; longitude: number }) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      // Every store whose largest possible radius reaches the client; each store's own radius
      // decides below.
      const dLat = JOIN_RADIUS_MAX_M / 111_000;
      const dLng = dLat / Math.max(0.01, Math.cos((input.latitude * Math.PI) / 180));
      const near = await tx.organization.findMany({
        where: {
          type: 'contractor',
          deletedAt: null,
          latitude: { gte: input.latitude - dLat, lte: input.latitude + dLat },
          longitude: { gte: input.longitude - dLng, lte: input.longitude + dLng },
        },
        select: { id: true, name: true, address: true, latitude: true, longitude: true },
      });
      const ranked = near
        .map((o) => ({ o, m: metersBetween(input, where(o)) }))
        .filter((x) => x.m <= JOIN_RADIUS_MAX_M)
        .sort((a, b) => a.m - b.m);
      let found: (typeof ranked)[number] | undefined;
      let settings: Awaited<ReturnType<typeof settingsFor>> | undefined;
      for (const x of ranked) {
        // The store's settings are read in its own context (RLS).
        await switchOrganization(tx, x.o.id);
        const s = await settingsFor(tx, x.o.id);
        if (x.m <= s.joinRadiusM) {
          found = x;
          settings = s;
          break;
        }
      }
      if (!found || !settings) return { store: null };
      const o = found.o;
      const store = { id: o.id, name: o.name, address: o.address, ...where(o) };
      const link = await tx.clientJoinLink.findFirst({
        where: { organizationId: o.id, revokedAt: null },
        select: { id: true },
      });
      if (!link) return { store, usesHayPay: false, newlyJoined: false, scanAnywhere: false };
      const now = new Date();
      const existing = await tx.storeClient.findUnique({
        where: { organizationId_userId: { organizationId: o.id, userId } },
      });
      let newlyJoined = false;
      if (existing && !existing.leftAt) {
        await tx.storeClient.update({
          where: { id: existing.id },
          data: { hereAt: now, lastVisitAt: now },
        });
      } else {
        // 'qr' is the in-store way of joining; the audit row says it was by location.
        const row = existing
          ? await tx.storeClient.update({
              where: { id: existing.id },
              data: { leftAt: null, hereAt: now, lastVisitAt: now, source: 'qr' },
            })
          : await tx.storeClient.create({
              data: { organizationId: o.id, userId, source: 'qr', hereAt: now },
            });
        await this.audit.record(tx, {
          organizationId: o.id,
          actor: userActor(userId),
          action: 'store_client.join',
          entity: 'store_client',
          entityId: row.id,
          before: existing ? { leftAt: existing.leftAt } : null,
          after: { source: 'location', meters: Math.round(found.m) },
        });
        newlyJoined = true;
      }
      return { store, usesHayPay: true, newlyJoined, scanAnywhere: settings.scanAnywhere };
    });
  }

  /**
   * Decided 2026-12-16 (owner): scanning needs the client inside the store (found there by
   * `here` in the last few hours), unless the store lets clients scan from anywhere.
   */
  private async assertCanScan(tx: Tx, storeId: string, storeClientId: string) {
    const settings = await settingsFor(tx, storeId);
    const row = await tx.storeClient.findUnique({
      where: { id: storeClientId },
      select: { hereAt: true },
    });
    if (mayScan(settings, row?.hereAt)) return;
    throw new AppError(
      HttpStatus.FORBIDDEN,
      'SCAN_IN_STORE',
      'This store lets you scan only inside the store. Open Scan there and allow your location.',
    );
  }

  /** CL-3: leaving keeps the store's records; the link joins again. */
  leave(userId: string, storeId: string) {
    return this.inStore(userId, storeId, async (tx, sc) => {
      await tx.storeClient.update({ where: { id: sc.id }, data: { leftAt: new Date() } });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'store_client.leave',
        entity: 'store_client',
        entityId: sc.id,
        before: { leftAt: null },
        after: { left: true },
      });
    });
  }

  /** The store page: menu, new products, app-only sales, coupon offers, bank account, balance. */
  store(userId: string, storeId: string) {
    return this.inStore(userId, storeId, (tx) => this.storePage(tx, storeId, userId));
  }

  /**
   * The store page for the store's client or, with no user (decided 2026-12-15, owner: guest
   * mode), for a guest: the same menu, new products, sales and coupon offers, without a balance,
   * points history or the bank account.
   */
  private async storePage(tx: Tx, storeId: string, userId: string | null) {
    const now = new Date();
    if (userId) {
      await tx.storeClient.updateMany({
        where: { organizationId: storeId, userId },
        data: { lastVisitAt: now },
      });
    }
    const row = await tx.organization.findUniqueOrThrow({
      where: { id: storeId },
      select: {
        id: true,
        name: true,
        address: true,
        phone: true,
        contactTelegram: true,
        latitude: true,
        longitude: true,
      },
    });
    const org = {
      id: row.id,
      name: row.name,
      address: row.address,
      phone: row.phone,
      telegram: row.contactTelegram,
      ...where(row),
    };
    const [menu, fresh, app, offers, settings] = await Promise.all([
      tx.menuItem.findMany({
        where: { organizationId: storeId, removedAt: null, product: { deletedAt: null } },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { productId: true },
      }),
      tx.newProduct.findMany({
        where: {
          organizationId: storeId,
          OR: [{ until: null }, { until: { gt: now } }],
          product: { deletedAt: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { productId: true, until: true },
      }),
      tx.appPrice.findMany({
        where: {
          organizationId: storeId,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          product: { deletedAt: null },
        },
        orderBy: { startsAt: 'desc' },
        select: { productId: true, endsAt: true },
      }),
      tx.couponOffer.findMany({
        where: { organizationId: storeId, active: true },
        orderBy: { price: 'asc' },
        select: { id: true, price: true, value: true },
      }),
      settingsFor(tx, storeId),
    ]);
    const ids = [
      ...new Set([
        ...menu.map((m) => m.productId),
        ...fresh.map((n) => n.productId),
        ...app.map((a) => a.productId),
      ]),
    ];
    const memberBp = await memberRate(tx, storeId, userId ?? null, now);
    const cards = await this.cards(tx, storeId, ids, memberBp);
    const card = (id: string) => cards.get(id);
    const appIds = [...new Set(app.map((a) => a.productId))];
    // A guest has no balance, points or coupons yet (decided 2026-12-15, owner: guest mode).
    const { balance, groupId } = userId
      ? await balanceAt(tx, userId, storeId)
      : { balance: 0, groupId: null };
    // Decided 2026-12-10 (owner): points collected at this store, when the store gives them.
    const pointRows = userId
      ? await tx.pointLedger.findMany({
          where: { userId, organizationId: storeId },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, amount: true, kind: true, reason: true, createdAt: true },
        })
      : [];
    const pointBalance = userId ? await pointsAt(tx, userId, storeId) : 0;
    const visit = userId
      ? await tx.storeClient.findUnique({
          where: { organizationId_userId: { organizationId: storeId, userId } },
          select: { hereAt: true },
        })
      : null;
    return {
      store: org,
      // Issue 146: the phone asks for the barcodes only when they would be given (guests may look).
      canScan: !userId || mayScan(settings, visit?.hereAt),
      points: {
        enabled: settings.pointsEnabled,
        rate: settings.pointsRateBp / 100,
        balance: pointBalance,
        history: pointRows,
      },
      // Decided 2026-12-18 (owner): percent off the transfer part of each purchase (0 = off).
      transferDiscount: settings.transferDiscountBp / 100,
      /** Roadmap "Pre-order and pickup": the store takes orders ahead. */
      pickup: settings.pickupEnabled,
      /** Roadmap "Store AI for shoppers": the store answers what it has. */
      ask: settings.askEnabled,
      // Decided 2026-12-30: whether this client may take the items now and pay by a date.
      payLater:
        userId && hasBankAccount(settings)
          ? await payLaterOffer(tx, storeId, userId, settings)
          : null,
      membership: await this.membershipOffer(tx, storeId, userId ?? null, settings, now),
      // Decided 2026-12-10 (owner): a menu item shows once it has a picture.
      menu: menu
        .map((m) => card(m.productId))
        .filter(isPriced)
        .filter((c) => c.imageUrl),
      newProducts: fresh.map((n) => card(n.productId)).filter(isPriced),
      appSales: appIds
        .map((id) => card(id))
        .filter(isPriced)
        .filter((c) => c.priceSource === 'app' || c.priceSource === 'member'),
      couponOffers: offers,
      // The bank account is for paying, which needs an account (guest mode).
      bank:
        userId && hasBankAccount(settings)
          ? {
              bankName: settings.bankName,
              accountNumber: settings.accountNumber,
              accountHolder: settings.accountHolder,
            }
          : null,
      coupon: { balance, couponGroupId: groupId },
    };
  }

  /**
   * Decided 2026-12-30: the store's membership as this client sees it. A member sees until when; the
   * others see what they would really have saved here in the last 30 days, from their own
   * purchases, never an example.
   */
  private async membershipOffer(
    tx: Tx,
    storeId: string,
    userId: string | null,
    settings: Awaited<ReturnType<typeof settingsFor>>,
    now: Date,
  ) {
    const open = userId ? await openMemberships(tx, storeId, userId, now) : [];
    if (!settings.membershipEnabled && !open.length) return null;
    const lines =
      userId && !open.length
        ? await tx.clientPurchaseLine.findMany({
            where: {
              userId,
              organizationId: storeId,
              priceSource: 'shelf',
              purchase: {
                status: { in: ['paid', 'checked'] },
                paidAt: { gte: new Date(now.getTime() - 30 * DAY_MS) },
              },
            },
            select: { unitPrice: true, quantity: true },
          })
        : [];
    const bp = settings.membershipDiscountBp;
    return {
      on: settings.membershipEnabled,
      price: settings.membershipPrice,
      days: settings.membershipDays,
      discount: bp / 100,
      until: open.at(-1)?.endsAt ?? null,
      /** The percent this member has now; kept as bought. */
      myDiscount:
        Math.max(0, ...open.filter((m) => m.startsAt <= now).map((m) => m.discountBp)) / 100,
      wouldHaveSaved: lines.reduce(
        (n, l) => n + (l.unitPrice - memberPrice(l.unitPrice, bp)) * l.quantity,
        0,
      ),
    };
  }

  /** Buys the membership, and the open basket takes the member prices at once. */
  joinMembership(userId: string, storeId: string, seen: JoinMembershipInput) {
    return this.inStore(userId, storeId, async (tx) => {
      await this.memberships.join(tx, userId, storeId, seen);
      const basket = await this.openBasket(tx, userId, storeId, false);
      if (basket) {
        const lines = await tx.clientPurchaseLine.findMany({
          where: { purchaseId: basket.id, scaleLabel: null },
        });
        const prices = await clientPrices(
          tx,
          storeId,
          lines.map((l) => l.productId),
          new Date(),
          await memberRate(tx, storeId, userId),
        );
        for (const l of lines) {
          const p = prices.get(l.productId);
          if (!p || p.price === l.unitPrice) continue;
          await tx.clientPurchaseLine.update({
            where: { id: l.id },
            data: { unitPrice: p.price, priceSource: p.source },
          });
        }
        await this.recount(tx, basket.id);
      }
      return this.storePage(tx, storeId, userId);
    });
  }

  /** CL-5, CL-6, CL-9: what a scanned barcode is in this store, with the client's price. */
  lookup(userId: string, storeId: string, code: string) {
    return this.inStore(userId, storeId, async (tx, sc) => {
      await this.assertCanScan(tx, storeId, sc.id);
      return this.lookupIn(tx, storeId, code, await memberRate(tx, storeId, userId));
    });
  }

  private async lookupIn(tx: Tx, storeId: string, code: string, memberBp = 0) {
    const hit = await this.findByCode(tx, storeId, code);
    if (!hit) throw Errors.notFound('Product');
    const card = (await this.cards(tx, storeId, [hit.productId], memberBp)).get(hit.productId)!;
    if (hit.scale) {
      return {
        ...card,
        price: hit.scale.price,
        priceSource: 'scale' as const,
        was: null,
        priced: true,
        unitsPerScan: 1,
        scale: hit.scale,
      };
    }
    return { ...card, unitsPerScan: hit.unitsPerScan, scale: null };
  }

  /**
   * CL-5, CL-9. Decided 2026-12-12 (owner: a product in the system was sometimes "not sold"): every
   * barcode of the store with its client price, so the phone matches a scan by itself at once and
   * asks the server only about a code it does not know. Weighed labels are not listed; the phone
   * asks the server for those. Adding still goes through the server, which prices every line.
   */
  scanCatalog(userId: string, storeId: string) {
    return this.inStore(userId, storeId, async (tx, sc) => {
      await this.assertCanScan(tx, storeId, sc.id);
      return this.catalogIn(tx, storeId, await memberRate(tx, storeId, userId));
    });
  }

  private async catalogIn(tx: Tx, storeId: string, memberBp = 0) {
    const rows = await tx.productBarcode.findMany({
      where: { organizationId: storeId, product: { deletedAt: null } },
      select: {
        barcode: true,
        unitsPerScan: true,
        product: { select: { id: true, name: true, packQuantity: true, packUnit: true } },
      },
      orderBy: { barcode: 'asc' },
    });
    const prices = await clientPrices(
      tx,
      storeId,
      rows.map((r) => r.product.id),
      new Date(),
      memberBp,
    );
    const items = new Map<
      string,
      {
        productId: string;
        name: string;
        pack: string | null;
        price: number | null;
        barcodes: { code: string; unitsPerScan: number }[];
      }
    >();
    for (const r of rows) {
      const p = r.product;
      let item = items.get(p.id);
      if (!item) {
        item = {
          productId: p.id,
          name: p.name,
          pack: p.packQuantity && p.packUnit ? `${Number(p.packQuantity)} ${p.packUnit}` : null,
          price: prices.get(p.id)?.price ?? null,
          barcodes: [],
        };
        items.set(p.id, item);
      }
      item.barcodes.push({ code: r.barcode, unitsPerScan: r.unitsPerScan });
    }
    // Decided 2026-12-12 (owner): whether the phone reports codes the store does not have.
    const { unregisteredReports } = await settingsFor(tx, storeId);
    return { items: [...items.values()], reportUnknown: unregisteredReports };
  }

  // ---------------------------------------------------------------------------------------------
  // Guest mode (decided 2026-12-15, owner): anyone can look at a store and scan without an account
  // ---------------------------------------------------------------------------------------------

  /** The store page for a guest (no balance, points or bank account). */
  guestStore(storeId: string) {
    return this.asGuest(storeId, (tx) => this.storePage(tx, storeId, null));
  }

  /** Barcodes and client prices (sales included, as a member sees them) for a guest's phone. */
  guestScanCatalog(storeId: string) {
    return this.asGuest(storeId, (tx) => this.catalogIn(tx, storeId));
  }

  /** What a scanned barcode is in this store, for a guest (scale labels too). */
  guestLookup(storeId: string, code: string) {
    return this.asGuest(storeId, (tx) => this.lookupIn(tx, storeId, code));
  }

  /**
   * Runs in a store's context for a guest. Only a store that takes clients is open to guests: a
   * store organization that is not deleted and has a client join link that is not turned off.
   * Anything else is 404, so the answer does not tell which organizations exist.
   */
  private async asGuest<T>(storeId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const reader = await this.openToGuests(storeId);
    if (!reader) throw Errors.notFound('Store');
    // As preview(): the organization row is only readable with a person set, so the read runs as
    // the link's creator. Nothing personal is read: storePage is given no user.
    return this.db.run({ organizationId: storeId, userId: reader }, fn);
  }

  /**
   * Whether a store takes guests: a store (contractor), not deleted, with an active client join
   * link. Returns the link's creator (a store member) to read the store as, or null.
   */
  async openToGuests(storeId: string): Promise<string | null> {
    if (!UUID.test(storeId)) return null;
    const link = await this.db.run({ organizationId: storeId, userId: null }, (tx) =>
      tx.clientJoinLink.findFirst({
        where: { organizationId: storeId, revokedAt: null },
        select: { createdById: true },
      }),
    );
    if (!link) return null;
    const o = await this.db.run({ organizationId: storeId, userId: link.createdById }, (tx) =>
      tx.organization.findUnique({
        where: { id: storeId },
        select: { type: true, deletedAt: true },
      }),
    );
    return o && o.type === 'contractor' && !o.deletedAt ? link.createdById : null;
  }

  // ---------------------------------------------------------------------------------------------
  // CL-5 to CL-11: the basket (a client_purchases row in status open)
  // ---------------------------------------------------------------------------------------------

  basket(userId: string, storeId: string) {
    return this.inStore(userId, storeId, async (tx) => {
      const b = await this.openBasket(tx, userId, storeId, false);
      return { basket: b ? await this.presentBasket(tx, b.id) : emptyBasket(storeId) };
    });
  }

  /**
   * CL-5, CL-7: by barcode (scale labels too) or a product shown on the store page. Decided
   * 2026-12-12: with a scan key the phone may send the same scan again after a lost answer; a key
   * this basket already took answers with the basket and adds nothing.
   */
  addLine(userId: string, storeId: string, input: AddLineInput, scanKey?: string) {
    return this.inStore(userId, storeId, async (tx, sc) => {
      // A product added from the store page is not a scan; only scans need the client inside.
      if ('code' in input) await this.assertCanScan(tx, storeId, sc.id);
      if (scanKey) {
        const open = await this.openBasket(tx, userId, storeId, false);
        const seen = open
          ? await tx.clientPurchase.findFirst({
              where: { id: open.id, scanKeys: { has: scanKey } },
              select: { id: true },
            })
          : null;
        if (seen) return { basket: await this.presentBasket(tx, seen.id) };
      }
      let productId: string;
      let quantity: number;
      let scale: { label: string; price: number } | null = null;
      if ('code' in input) {
        const hit = await this.findByCode(tx, storeId, input.code);
        if (!hit) throw Errors.notFound('Product');
        productId = hit.productId;
        quantity = hit.scale ? 1 : hit.unitsPerScan;
        if (hit.scale) scale = { label: input.code.trim(), price: hit.scale.price };
      } else {
        productId = input.productId;
        quantity = input.quantity;
        if (!(await shownToClients(tx, storeId, productId))) {
          throw Errors.notFound('Product');
        }
      }
      const product = await tx.product.findFirst({
        where: { id: productId, organizationId: storeId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!product) throw Errors.notFound('Product');
      let unitPrice: number;
      let source: string;
      if (scale) {
        if (scale.price <= 0) throw noPrice();
        unitPrice = scale.price;
        source = 'scale';
      } else {
        const memberBp = await memberRate(tx, storeId, userId);
        const p = (await clientPrices(tx, storeId, [productId], new Date(), memberBp)).get(
          productId,
        );
        if (!p) throw noPrice();
        unitPrice = p.price;
        source = p.source;
      }
      const basket = (await this.openBasket(tx, userId, storeId, true))!;
      // Decided 2026-12-10 (owner): each weighed pack is its own line, even with the same label,
      // because every pack has its own weight and price. Only items sold by the piece merge.
      const same = scale
        ? null
        : await tx.clientPurchaseLine.findFirst({
            where: { purchaseId: basket.id, productId, scaleLabel: null },
          });
      if (same) {
        await tx.clientPurchaseLine.update({
          where: { id: same.id },
          data: {
            quantity: Math.min(999, same.quantity + quantity),
            unitPrice,
            priceSource: source,
          },
        });
      } else {
        await tx.clientPurchaseLine.create({
          data: {
            organizationId: storeId,
            userId,
            purchaseId: basket.id,
            productId,
            name: product.name,
            quantity,
            unitPrice,
            priceSource: source,
            scaleLabel: scale?.label ?? null,
          },
        });
      }
      if (scanKey) {
        const row = await tx.clientPurchase.findUniqueOrThrow({
          where: { id: basket.id },
          select: { scanKeys: true },
        });
        await tx.clientPurchase.update({
          where: { id: basket.id },
          data: { scanKeys: [...row.scanKeys, scanKey].slice(-SCAN_KEYS_KEPT) },
        });
      }
      await this.recount(tx, basket.id);
      return { basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /** CL-10 */
  setQuantity(userId: string, storeId: string, lineId: string, quantity: number) {
    return this.inStore(userId, storeId, async (tx) => {
      const basket = await this.openBasket(tx, userId, storeId, false);
      const line = basket
        ? await tx.clientPurchaseLine.findFirst({ where: { id: lineId, purchaseId: basket.id } })
        : null;
      if (!basket || !line) throw Errors.notFound('Line');
      // Decided 2026-12-10 (owner): a weighed pack cannot be multiplied; scan the next pack.
      if (line.scaleLabel && quantity > line.quantity) {
        throw Errors.validation({
          quantity: ['A weighed item cannot be added with +. Scan the next pack instead.'],
        });
      }
      await tx.clientPurchaseLine.update({ where: { id: line.id }, data: { quantity } });
      await this.recount(tx, basket.id);
      return { basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /** CL-10: a line leaves the basket (only an open basket's lines are ever removed). */
  removeLine(userId: string, storeId: string, lineId: string) {
    return this.inStore(userId, storeId, async (tx) => {
      const basket = await this.openBasket(tx, userId, storeId, false);
      const line = basket
        ? await tx.clientPurchaseLine.findFirst({ where: { id: lineId, purchaseId: basket.id } })
        : null;
      if (!basket || !line) throw Errors.notFound('Line');
      await tx.clientPurchaseLine.delete({ where: { id: line.id } });
      await this.recount(tx, basket.id);
      return { basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /**
   * CL-10: Cancel all (decided 2026-12-12, owner): every line leaves the open basket at once, so a
   * client who changes their mind starts again with an empty basket. Nothing was paid or held yet.
   */
  clearBasket(userId: string, storeId: string) {
    return this.inStore(userId, storeId, async (tx) => {
      const basket = await this.openBasket(tx, userId, storeId, false);
      if (!basket) return { basket: emptyBasket(storeId) };
      await tx.clientPurchaseLine.deleteMany({ where: { purchaseId: basket.id } });
      await this.recount(tx, basket.id);
      return { basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /**
   * CL-12, CL-15: Pay freezes the basket. Prices are checked again first: if any changed since it
   * was added, nothing is paid and the client sees the new basket (pricesChanged: true). The coupon
   * part is spent at once when it covers everything, otherwise held until the transfer is
   * approved.
   */
  pay(userId: string, storeId: string, couponAmount: number, payLater = false) {
    return this.inStore(userId, storeId, async (tx) => {
      const basket = await this.openBasket(tx, userId, storeId, false);
      if (!basket) throw Errors.unprocessable('EMPTY_BASKET', 'The basket is empty.');
      const lines = await tx.clientPurchaseLine.findMany({ where: { purchaseId: basket.id } });
      if (!lines.length) throw Errors.unprocessable('EMPTY_BASKET', 'The basket is empty.');
      // Decided 2026-12-12: an item the store deleted after it was scanned is not paid for.
      const gone = await tx.product.findFirst({
        where: {
          id: { in: lines.map((l) => l.productId) },
          organizationId: storeId,
          deletedAt: { not: null },
        },
        select: { name: true },
      });
      if (gone) {
        throw Errors.unprocessable(
          'ITEM_GONE',
          `${gone.name} is no longer sold in the app. Remove it, then pay.`,
        );
      }
      const prices = await clientPrices(
        tx,
        storeId,
        lines.filter((l) => !l.scaleLabel).map((l) => l.productId),
        new Date(),
        await memberRate(tx, storeId, userId),
      );
      let changed = false;
      for (const l of lines) {
        if (l.scaleLabel) continue;
        const p = prices.get(l.productId);
        if (!p) throw noPrice();
        if (p.price !== l.unitPrice) {
          changed = true;
          await tx.clientPurchaseLine.update({
            where: { id: l.id },
            data: { unitPrice: p.price, priceSource: p.source },
          });
        }
      }
      const { total } = await this.recount(tx, basket.id);
      if (changed) {
        return { pricesChanged: true, basket: await this.presentBasket(tx, basket.id) };
      }
      if (couponAmount > total) {
        throw Errors.validation({ couponAmount: ['The coupon part is more than the total.'] });
      }
      const settings = await settingsFor(tx, storeId);
      // Decided 2026-12-18 (owner): the store's transfer discount comes off the transfer part only;
      // the coupon part is already discounted. Rounded down, so the store never gives more.
      const discountBp = settings.transferDiscountBp;
      const discount = transferDiscountFor(total - couponAmount, discountBp);
      const transfer = total - couponAmount - discount;
      if (transfer > 0 && !hasBankAccount(settings)) {
        throw Errors.unprocessable(
          'NO_BANK_ACCOUNT',
          'This store does not take transfers yet. Ask staff.',
        );
      }
      let groupId: string | null = null;
      if (couponAmount > 0) {
        await lockClient(tx, userId);
        const b = await balanceAt(tx, userId, storeId);
        groupId = b.groupId;
        if (b.balance < couponAmount) {
          throw Errors.unprocessable('COUPON_SHORT', 'Your coupon balance is not enough.');
        }
      }
      // Decided 2026-12-30: take the items now, transfer by a date. Nothing to transfer is just paid.
      let payBy: string | null = null;
      if (payLater && transfer > 0) {
        await lockClient(tx, userId);
        payBy = await assertPayLater(tx, storeId, userId, settings, transfer);
      }
      const now = new Date();
      const done = await tx.clientPurchase.updateMany({
        where: { id: basket.id, status: 'open' },
        data: {
          status: 'pending_payment',
          ...(payBy ? { payLaterAt: now, payBy: new Date(`${payBy}T00:00:00Z`) } : {}),
          couponAmount,
          transferAmount: transfer,
          transferDiscountBp: discount > 0 ? discountBp : 0,
          transferDiscount: discount,
          couponGroupId: groupId,
          orderedAt: now,
          version: { increment: 1 },
        },
      });
      if (done.count !== 1) throw Errors.versionConflict();
      const row = {
        id: basket.id,
        organizationId: storeId,
        userId,
        couponAmount,
        transferAmount: transfer,
        couponGroupId: groupId,
      };
      if (couponAmount > 0) {
        await writeLedger(tx, {
          organizationId: storeId,
          userId,
          couponGroupId: groupId,
          amount: -couponAmount,
          kind: 'hold',
          actorId: userId,
          purchaseId: basket.id,
        });
      }
      if (transfer === 0) await markPaid(tx, row, userId);
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'client_purchase.pay',
        entity: 'client_purchase',
        entityId: basket.id,
        before: { status: 'open' },
        after: {
          status: transfer === 0 ? 'paid' : 'pending_payment',
          total,
          couponAmount,
          transfer,
          transferDiscount: discount,
          transferDiscountRate: discount > 0 ? discountBp / 100 : 0,
          ...(payBy ? { payLater: true, payBy } : {}),
        },
      });
      if (payBy) {
        await this.notifyStaff(tx, storeId, 'checkout.pay_later', {
          purchaseId: basket.id,
          amount: transfer,
          payBy,
        });
      }
      return { pricesChanged: false, purchase: await this.presentPurchase(tx, basket.id) };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // CL-14, CL-18, PASS-1: purchases
  // ---------------------------------------------------------------------------------------------

  purchases(userId: string, status?: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const rows = await tx.clientPurchase.findMany({
        where: { userId, status: status ? status : { in: HISTORY } },
        orderBy: { orderedAt: 'desc' },
        take: 200,
        select: { id: true },
      });
      const out = [];
      for (const r of rows) out.push(await this.presentPurchase(tx, r.id));
      return { purchases: out };
    });
  }

  purchase(userId: string, id: string) {
    // Read in the store's context, so a purchase waiting for a transfer shows the bank account.
    return this.inPurchase(userId, id, async (tx) => ({
      purchase: await this.presentPurchase(tx, id),
    }));
  }

  /**
   * CL-14: "I have sent it". With automatic approval on, the purchase is paid at once.
   * Decided 2026-12-10 (owner): only with a screenshot or receipt of the transfer.
   * Decided 2026-12-16 (owner): when the store confirms transfers from its bank SMS, the sender
   * name alone is enough; the SMS with that name and amount confirms it. A screenshot is asked
   * for only when that fails (manualCheck).
   */
  async sent(
    userId: string,
    id: string,
    file: Express.Multer.File | undefined,
    senderName: string,
  ) {
    const proof = file?.buffer?.length ? checkProof(file) : null;
    const out = await this.inPurchase(userId, id, async (tx, p) => {
      if (p.status !== 'pending_payment' || p.sentAt) {
        throw Errors.conflict('NOT_WAITING', 'This purchase is not waiting for your transfer.');
      }
      const smsConfirms = await confirmsBySms(tx, p.organizationId);
      if (!proof && !smsConfirms) checkProof(undefined);
      const now = new Date();
      const key = proof ? await this.saveProof(p.organizationId, proof) : null;
      await tx.clientPurchase.update({
        where: { id },
        data: {
          sentAt: now,
          proofKey: key,
          proofType: proof?.type ?? null,
          senderName,
          version: { increment: 1 },
        },
      });
      const settings = await settingsFor(tx, p.organizationId);
      await this.audit.record(tx, {
        organizationId: p.organizationId,
        actor: userActor(userId),
        action: 'client_purchase.sent',
        entity: 'client_purchase',
        entityId: id,
        before: { sentAt: null },
        after: { sentAt: now, transferAmount: p.transferAmount, proof: key, senderName },
      });
      await this.bankSms.matchOpen(tx, p.organizationId, p.createdAt);
      const stillPending = await tx.clientPurchase.findFirst({
        where: { id, status: 'pending_payment' },
        select: { id: true },
      });
      if (stillPending && settings.autoApproveTransfers) {
        await markPaid(tx, p, userId, { autoApproved: true });
        await this.audit.record(tx, {
          organizationId: p.organizationId,
          actor: userActor(userId),
          action: 'client_purchase.auto_approve',
          entity: 'client_purchase',
          entityId: id,
          before: { status: 'pending_payment' },
          after: { status: 'paid', autoApproved: true, checked: false },
        });
      } else if (stillPending && proof) {
        // Without a screenshot the bank SMS is expected to confirm it; the store is told only
        // when the client asks for a manual check.
        await this.notifyStaff(tx, p.organizationId, 'checkout.transfer', {
          purchaseId: id,
          amount: p.transferAmount,
        });
      }
      return { purchase: await this.presentPurchase(tx, id) };
    });
    await this.rememberSender(userId, senderName);
    return out;
  }

  /**
   * Decided 2026-12-16 (owner): SMS confirmation has not come; the client corrects the name their
   * bank showed. The deposits the store already received are matched again with the new name and
   * the amount. Audited.
   */
  async correctSender(userId: string, id: string, senderName: string) {
    const out = await this.inPurchase(userId, id, async (tx, p) => {
      if (p.status !== 'pending_payment' || !p.sentAt || p.manualCheckAt) {
        throw Errors.conflict('NOT_WAITING', 'This purchase is not waiting for your transfer.');
      }
      if (!(await confirmsBySms(tx, p.organizationId))) {
        throw Errors.conflict('NO_SMS_CHECK', 'This store does not check transfers by bank SMS.');
      }
      if (senderName !== p.senderName) {
        await tx.clientPurchase.update({
          where: { id },
          data: { senderName, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: p.organizationId,
          actor: userActor(userId),
          action: 'client_purchase.sender_name',
          entity: 'client_purchase',
          entityId: id,
          before: { senderName: p.senderName },
          after: { senderName },
        });
      }
      await this.bankSms.matchOpen(tx, p.organizationId, p.createdAt);
      return { purchase: await this.presentPurchase(tx, id) };
    });
    await this.rememberSender(userId, senderName);
    return out;
  }

  /**
   * Decided 2026-12-16 (owner): SMS confirmation failed, so the client adds a screenshot and the
   * store checks the transfer by hand. The store's staff are notified, and the client may take a
   * waiting pass that lets them leave while the check is open. Audited.
   */
  async manualCheck(userId: string, id: string, file: Express.Multer.File | undefined) {
    const proof = checkProof(file);
    return this.inPurchase(userId, id, async (tx, p) => {
      if (p.status !== 'pending_payment' || !p.sentAt || p.manualCheckAt) {
        throw Errors.conflict('NOT_WAITING', 'This purchase is not waiting for your transfer.');
      }
      const now = new Date();
      const key = await this.saveProof(p.organizationId, proof);
      await tx.clientPurchase.update({
        where: { id },
        data: {
          manualCheckAt: now,
          proofKey: key,
          proofType: proof.type,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: p.organizationId,
        actor: userActor(userId),
        action: 'client_purchase.manual_check',
        entity: 'client_purchase',
        entityId: id,
        before: { manualCheckAt: null, proof: p.proofKey },
        after: { manualCheckAt: now, proof: key, senderName: p.senderName },
      });
      await this.notifyStaff(tx, p.organizationId, 'checkout.transfer', {
        purchaseId: id,
        amount: p.transferAmount,
        sender: p.senderName,
        manualCheck: true,
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /**
   * Decided 2026-12-10 (owner): the client asks for a refund of a paid purchase, with a reason
   * and, when part was paid by transfer, the account to send it back to. One open request per
   * purchase; the store's admins decide.
   */
  requestRefund(userId: string, id: string, input: RefundRequestInput) {
    return this.inPurchase(userId, id, async (tx, p) => {
      if (p.status !== 'paid' && p.status !== 'checked') {
        throw Errors.conflict('NOT_REFUNDABLE', 'Only a paid purchase can be refunded.');
      }
      if (p.transferAmount > 0 && !input.refundAccount) {
        throw Errors.validation({
          refundAccount: ['Type the bank and account number to send the money back to.'],
        });
      }
      const open = await tx.refundRequest.findFirst({
        where: { purchaseId: id, status: 'pending' },
        select: { id: true },
      });
      if (open) throw Errors.conflict('ALREADY_ASKED', 'You already asked for this refund.');
      const r = await tx.refundRequest.create({
        data: {
          organizationId: p.organizationId,
          userId,
          purchaseId: id,
          reason: input.reason,
          refundAccount: p.transferAmount > 0 ? (input.refundAccount ?? null) : null,
        },
      });
      await this.audit.record(tx, {
        organizationId: p.organizationId,
        actor: userActor(userId),
        action: 'refund_request.create',
        entity: 'refund_request',
        entityId: r.id,
        after: { purchaseId: id, reason: input.reason, refundAccount: r.refundAccount },
      });
      await this.notifyStaff(tx, p.organizationId, 'checkout.refund_request', {
        refundRequestId: r.id,
        purchaseId: id,
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /** The client takes back a refund request the store has not decided yet. */
  cancelRefund(userId: string, id: string) {
    return this.inPurchase(userId, id, async (tx) => {
      const r = await tx.refundRequest.findFirst({
        where: { purchaseId: id, userId, status: 'pending' },
      });
      if (!r) throw Errors.notFound('Refund request');
      await tx.refundRequest.update({
        where: { id: r.id },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: r.organizationId,
        actor: userActor(userId),
        action: 'refund_request.cancel',
        entity: 'refund_request',
        entityId: r.id,
        before: { status: 'pending' },
        after: { status: 'cancelled' },
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /** The client gives up before the transfer is sent; a held coupon part comes back. */
  cancel(userId: string, id: string) {
    return this.inPurchase(userId, id, async (tx, p) => {
      // Decided 2026-12-30: the items left the store; only the store can say they came back.
      if (p.payLaterAt) {
        throw Errors.conflict(
          'PAY_LATER',
          'You took these items to pay later. Message the store if you bring them back.',
        );
      }
      if (p.status !== 'pending_payment' || p.sentAt) {
        throw Errors.conflict(
          'NOT_CANCELLABLE',
          'Only a purchase whose transfer you have not sent can be cancelled.',
        );
      }
      await tx.clientPurchase.update({
        where: { id },
        data: { status: 'cancelled', cancelledAt: new Date(), version: { increment: 1 } },
      });
      const released = await releaseHold(tx, p, userId);
      await this.audit.record(tx, {
        organizationId: p.organizationId,
        actor: userActor(userId),
        action: 'client_purchase.cancel',
        entity: 'client_purchase',
        entityId: id,
        before: { status: 'pending_payment' },
        after: { status: 'cancelled', couponReleased: released },
      });
      return { purchase: await this.presentPurchase(tx, id) };
    });
  }

  /** After a rejected or cancelled purchase: its items go back into the basket at today's prices. */
  again(userId: string, id: string) {
    return this.inPurchase(userId, id, async (tx, p) => {
      if (!['rejected', 'cancelled'].includes(p.status)) {
        throw Errors.conflict('NOT_REOPENABLE', 'Only a rejected or cancelled purchase.');
      }
      const lines = await tx.clientPurchaseLine.findMany({ where: { purchaseId: id } });
      const basket = (await this.openBasket(tx, userId, p.organizationId, true))!;
      const prices = await clientPrices(
        tx,
        p.organizationId,
        lines.map((l) => l.productId),
        new Date(),
        await memberRate(tx, p.organizationId, userId),
      );
      let skipped = 0;
      for (const l of lines) {
        const price = l.scaleLabel
          ? { price: l.unitPrice, source: 'scale' }
          : prices.get(l.productId);
        if (!price) {
          skipped += 1;
          continue;
        }
        const same = await tx.clientPurchaseLine.findFirst({
          where: { purchaseId: basket.id, productId: l.productId, scaleLabel: l.scaleLabel },
        });
        if (same) continue;
        await tx.clientPurchaseLine.create({
          data: {
            organizationId: p.organizationId,
            userId,
            purchaseId: basket.id,
            productId: l.productId,
            name: l.name,
            quantity: l.quantity,
            unitPrice: price.price,
            priceSource: price.source,
            scaleLabel: l.scaleLabel,
          },
        });
      }
      await this.recount(tx, basket.id);
      return { skipped, basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /**
   * Roadmap "Pre-order and pickup": at the store, the ordered products go into the basket to be
   * paid as always, at today's prices. A product already in the basket is not added twice; one no
   * longer sold in the app is counted in `skipped`.
   */
  addOrdered(userId: string, storeId: string, items: { productId: string; quantity: number }[]) {
    return this.inStore(userId, storeId, async (tx) => {
      const basket = (await this.openBasket(tx, userId, storeId, true))!;
      const ids = items.map((i) => i.productId);
      const memberBp = await memberRate(tx, storeId, userId);
      const prices = await clientPrices(tx, storeId, ids, new Date(), memberBp);
      const products = await tx.product.findMany({
        where: { id: { in: ids }, organizationId: storeId, deletedAt: null },
        select: { id: true, name: true },
      });
      let skipped = 0;
      for (const i of items) {
        const price = prices.get(i.productId);
        const product = products.find((p) => p.id === i.productId);
        if (!price || !product) {
          skipped += 1;
          continue;
        }
        const same = await tx.clientPurchaseLine.findFirst({
          where: { purchaseId: basket.id, productId: i.productId, scaleLabel: null },
        });
        if (same) continue;
        await tx.clientPurchaseLine.create({
          data: {
            organizationId: storeId,
            userId,
            purchaseId: basket.id,
            productId: i.productId,
            name: product.name,
            quantity: i.quantity,
            unitPrice: price.price,
            priceSource: price.source,
          },
        });
      }
      await this.recount(tx, basket.id);
      return { skipped, basket: await this.presentBasket(tx, basket.id) };
    });
  }

  /**
   * PASS-1 to PASS-3: a fresh one-time QR pass for a paid purchase. Earlier unused passes stop
   * working; the plain code is returned once and never stored.
   */
  pass(userId: string, id: string) {
    return this.inPurchase(userId, id, async (tx, p) => {
      // Decided 2026-12-16 (owner): a waiting pass while the store checks a transfer by hand.
      // Decided 2026-12-30: and one for a purchase taken to pay later.
      const waiting =
        p.status === 'pending_payment' && (p.manualCheckAt !== null || p.payLaterAt !== null);
      if (p.status !== 'paid' && !waiting) {
        throw Errors.conflict(
          p.status === 'checked' ? 'PASS_USED' : 'NOT_PAID',
          p.status === 'checked'
            ? 'This purchase was already checked.'
            : 'This purchase is not paid.',
        );
      }
      // A pass lets one purchase leave once. A waiting purchase stays pending after its pass was
      // used, so the used pass itself says so.
      const left = waiting
        ? await tx.purchasePass.findFirst({
            where: { purchaseId: id, usedAt: { not: null } },
            select: { id: true },
          })
        : null;
      if (left) throw Errors.conflict('PASS_USED', 'This purchase was already checked.');
      const now = new Date();
      await tx.purchasePass.updateMany({
        where: { purchaseId: id, usedAt: null, cancelledAt: null },
        data: { cancelledAt: now },
      });
      const settings = await settingsFor(tx, p.organizationId);
      const { code, hash } = newPassToken();
      const expiresAt = new Date(now.getTime() + settings.passMinutes * 60_000);
      await tx.purchasePass.create({
        data: {
          organizationId: p.organizationId,
          userId,
          purchaseId: id,
          tokenHash: hash,
          expiresAt,
        },
      });
      return { code, expiresAt, purchase: await this.presentPurchase(tx, id) };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // CL-16, CL-17: coupons
  // ---------------------------------------------------------------------------------------------

  /** Each balance with the stores it works in, the client's coupon orders and history. */
  coupons(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const links = await tx.storeClient.findMany({
        where: { userId, leftAt: null },
        select: { organizationId: true },
      });
      const ledger = await tx.couponLedger.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
      const storeIds = [
        ...new Set([...links.map((l) => l.organizationId), ...ledger.map((l) => l.organizationId)]),
      ];
      const groupRows = await tx.couponGroupStore.findMany({
        where: { removedAt: null, organizationId: { in: storeIds } },
        select: { organizationId: true, groupId: true },
      });
      const groupIds = [
        ...new Set([...groupRows.map((g) => g.groupId), ...ledger.map((l) => l.couponGroupId)]),
      ].filter((g): g is string => !!g);
      const [groups, members] = await Promise.all([
        tx.couponGroup.findMany({
          where: { id: { in: groupIds } },
          select: { id: true, name: true },
        }),
        tx.couponGroupStore.findMany({
          where: { groupId: { in: groupIds }, removedAt: null },
          select: { groupId: true, organizationId: true },
        }),
      ]);
      const allStores = [...new Set([...storeIds, ...members.map((m) => m.organizationId)])];
      const orgs = await tx.organization.findMany({
        where: { id: { in: allStores } },
        select: { id: true, name: true },
      });
      const name = (id: string) => orgs.find((o) => o.id === id)?.name ?? '';
      const balances: {
        couponGroupId: string | null;
        groupName: string | null;
        stores: { id: string; name: string }[];
        balance: number;
      }[] = [];
      for (const g of groups) {
        balances.push({
          couponGroupId: g.id,
          groupName: g.name,
          stores: members
            .filter((m) => m.groupId === g.id)
            .map((m) => ({ id: m.organizationId, name: name(m.organizationId) })),
          balance: ledger.filter((l) => l.couponGroupId === g.id).reduce((s, l) => s + l.amount, 0),
        });
      }
      for (const id of storeIds) {
        const own = ledger
          .filter((l) => !l.couponGroupId && l.organizationId === id)
          .reduce((s, l) => s + l.amount, 0);
        const inGroup = groupRows.find((g) => g.organizationId === id);
        if (inGroup && own === 0) continue;
        balances.push({
          couponGroupId: null,
          groupName: null,
          stores: [{ id, name: name(id) }],
          balance: own,
        });
      }
      const orders = await tx.couponOrder.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return {
        balances,
        orders: orders.map((o) => ({
          id: o.id,
          store: { id: o.organizationId, name: name(o.organizationId) },
          price: o.price,
          value: o.value,
          status: o.status,
          sentAt: o.sentAt,
          reviewedAt: o.reviewedAt,
          rejectReason: o.rejectReason,
          createdAt: o.createdAt,
        })),
        history: ledger
          .filter((l) => l.kind !== 'hold' && l.kind !== 'release')
          .slice(0, 200)
          .map((l) => ({
            id: l.id,
            store: { id: l.organizationId, name: name(l.organizationId) },
            couponGroupId: l.couponGroupId,
            amount: l.amount,
            kind: l.kind,
            reason: l.reason,
            purchaseId: l.purchaseId,
            at: l.createdAt,
          })),
      };
    });
  }

  /** CL-16: the client picks an offer; it waits for their transfer. */
  orderCoupon(userId: string, storeId: string, offerId: string) {
    return this.inStore(userId, storeId, async (tx) => {
      const offer = await tx.couponOffer.findFirst({
        where: { id: offerId, organizationId: storeId, active: true },
      });
      if (!offer) throw Errors.notFound('Offer');
      const settings = await settingsFor(tx, storeId);
      if (!hasBankAccount(settings)) {
        throw Errors.unprocessable('NO_BANK_ACCOUNT', 'This store does not take transfers yet.');
      }
      const row = await tx.couponOrder.create({
        data: {
          organizationId: storeId,
          userId,
          offerId,
          price: offer.price,
          value: offer.value,
          couponGroupId: await couponGroupOf(tx, storeId),
        },
      });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'coupon_order.create',
        entity: 'coupon_order',
        entityId: row.id,
        after: { offerId, price: offer.price, value: offer.value },
      });
      return {
        order: { id: row.id, price: row.price, value: row.value, status: row.status },
        bank: {
          bankName: settings.bankName,
          accountNumber: settings.accountNumber,
          accountHolder: settings.accountHolder,
        },
      };
    });
  }

  /** Decided 2026-12-10 (owner): a coupon transfer is marked sent only with its proof. */
  async couponSent(
    userId: string,
    id: string,
    file: Express.Multer.File | undefined,
    senderName: string,
  ) {
    const proof = checkProof(file);
    const out = await this.inCouponOrder(userId, id, async (tx, o) => {
      if (o.status !== 'pending_payment' || o.sentAt) {
        throw Errors.conflict('NOT_WAITING', 'This coupon is not waiting for your transfer.');
      }
      const now = new Date();
      const key = await this.saveProof(o.organizationId, proof);
      await tx.couponOrder.update({
        where: { id },
        data: {
          sentAt: now,
          proofKey: key,
          proofType: proof.type,
          senderName,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: o.organizationId,
        actor: userActor(userId),
        action: 'coupon_order.sent',
        entity: 'coupon_order',
        entityId: id,
        before: { sentAt: null },
        after: { sentAt: now, proof: key, senderName },
      });
      const settings = await settingsFor(tx, o.organizationId);
      await this.bankSms.matchOpen(tx, o.organizationId, o.createdAt);
      const stillPending = await tx.couponOrder.findFirst({
        where: { id, status: 'pending_payment' },
        select: { id: true },
      });
      // Decided 2026-12-10 (owner): coupons have their own switch.
      if (stillPending && settings.autoApproveCoupons) {
        await approveCouponOrder(tx, o, userId, null, true);
        await this.audit.record(tx, {
          organizationId: o.organizationId,
          actor: userActor(userId),
          action: 'coupon_order.auto_approve',
          entity: 'coupon_order',
          entityId: id,
          before: { status: 'pending_payment' },
          after: { status: 'approved', autoApproved: true },
        });
      } else if (stillPending) {
        await this.notifyStaff(tx, o.organizationId, 'checkout.transfer', {
          couponOrderId: id,
          amount: o.price,
        });
      }
      const row = await tx.couponOrder.findUniqueOrThrow({ where: { id } });
      return {
        order: { id, price: row.price, value: row.value, status: row.status, sentAt: row.sentAt },
      };
    });
    await this.rememberSender(userId, senderName);
    return out;
  }

  /** Smart default (2026-12-10): the sender name used last is offered next time. */
  private async rememberSender(userId: string, senderName: string) {
    await this.db.run({ organizationId: null, userId }, (tx) =>
      tx.clientProfile.updateMany({
        where: { userId, NOT: { bankHolderName: senderName } },
        data: { bankHolderName: senderName },
      }),
    );
  }

  couponCancel(userId: string, id: string) {
    return this.inCouponOrder(userId, id, async (tx, o) => {
      if (o.status !== 'pending_payment' || o.sentAt) {
        throw Errors.conflict('NOT_CANCELLABLE', 'Only a coupon you have not paid for yet.');
      }
      await tx.couponOrder.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: o.organizationId,
        actor: userActor(userId),
        action: 'coupon_order.cancel',
        entity: 'coupon_order',
        entityId: id,
        before: { status: 'pending_payment' },
        after: { status: 'cancelled' },
      });
      return { order: { id, status: 'cancelled' } };
    });
  }

  // ---------------------------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------------------------

  private async profile(tx: Tx, userId: string) {
    const p = await tx.clientProfile.findUnique({ where: { userId } });
    if (!p || shownPhone(p.phone) === null) {
      throw Errors.forbidden('This is for client accounts. Sign up as a client to shop.');
    }
    return p;
  }

  /** Runs in the store's context after checking the client is connected to it. */
  private inStore<T>(
    userId: string,
    storeId: string,
    fn: (tx: Tx, sc: { id: string }) => Promise<T>,
  ): Promise<T> {
    if (!UUID.test(storeId)) throw Errors.notFound('Store');
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      await this.profile(tx, userId);
      const sc = await tx.storeClient.findFirst({
        where: { organizationId: storeId, userId, leftAt: null },
        select: { id: true },
      });
      if (!sc) throw Errors.notFound('Store');
      return fn(tx, sc);
    });
  }

  /** Finds the client's own purchase, then runs in its store's context. */
  /** Stores a checked transfer proof under the store's name and returns its key. */
  private async saveProof(storeId: string, proof: { buffer: Buffer; ext: FileExt; type: string }) {
    const key = newKey(storeId, 'transfer', proof.ext);
    await this.storage.put(key, proof.buffer, proof.type);
    return key;
  }

  private async inPurchase<T>(
    userId: string,
    id: string,
    fn: (
      tx: Tx,
      p: {
        id: string;
        organizationId: string;
        userId: string;
        status: string;
        sentAt: Date | null;
        couponAmount: number;
        transferAmount: number;
        couponGroupId: string | null;
        createdAt: Date;
        senderName: string | null;
        proofKey: string | null;
        manualCheckAt: Date | null;
        payLaterAt: Date | null;
      },
    ) => Promise<T>,
  ): Promise<T> {
    const storeId = await this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const row = await tx.clientPurchase.findFirst({
        where: { id, userId, status: { not: 'open' } },
        select: { organizationId: true },
      });
      if (!row) throw Errors.notFound('Purchase');
      return row.organizationId;
    });
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, userId },
        select: {
          id: true,
          organizationId: true,
          userId: true,
          status: true,
          sentAt: true,
          couponAmount: true,
          transferAmount: true,
          couponGroupId: true,
          createdAt: true,
          senderName: true,
          proofKey: true,
          manualCheckAt: true,
          payLaterAt: true,
        },
      });
      if (!p) throw Errors.notFound('Purchase');
      return fn(tx, p);
    });
  }

  private async inCouponOrder<T>(
    userId: string,
    id: string,
    fn: (tx: Tx, o: CouponOrderRow) => Promise<T>,
  ): Promise<T> {
    const storeId = await this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.profile(tx, userId);
      const row = await tx.couponOrder.findFirst({
        where: { id, userId },
        select: { organizationId: true },
      });
      if (!row) throw Errors.notFound('Coupon order');
      return row.organizationId;
    });
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      const o = await tx.couponOrder.findFirstOrThrow({ where: { id, userId } });
      return fn(tx, o);
    });
  }

  private async findLink(storeId: string, token: string) {
    if (!UUID.test(storeId) || !TOKEN.test(token)) throw Errors.notFound('Link');
    // The link is read in the store's context; the token itself is the secret.
    const link = await this.db.run({ organizationId: storeId, userId: null }, (tx) =>
      tx.clientJoinLink.findFirst({
        where: { organizationId: storeId, token, revokedAt: null },
        select: { id: true, createdById: true },
      }),
    );
    if (!link) throw Errors.notFound('Link');
    return link;
  }

  /**
   * A barcode or a scale label in this store. Decided 2026-12-12 (owner): a shop barcode is also
   * found under its other written forms (UPC-A with or without a 0 in front, UPC-E), because the
   * phone reports either form; the form as read wins when both are saved.
   */
  async findByCode(tx: Tx, storeId: string, raw: string) {
    const code = raw.trim();
    const where = (barcode: string | { in: string[] }) => ({
      organizationId: storeId,
      barcode,
      product: { deletedAt: null },
    });
    const select = { productId: true, unitsPerScan: true } as const;
    const others = barcodeForms(code).filter((f) => f !== code);
    const exact =
      (await tx.productBarcode.findFirst({ where: where(code), select })) ??
      (others.length
        ? await tx.productBarcode.findFirst({
            where: where({ in: others }),
            orderBy: { barcode: 'asc' },
            select,
          })
        : null);
    if (exact) return { productId: exact.productId, unitsPerScan: exact.unitsPerScan, scale: null };
    const scale = parseScaleBarcode(code);
    if (!scale) return null;
    const hit = await tx.productBarcode.findFirst({
      where: {
        organizationId: storeId,
        barcode: { in: scaleItemBarcodes(code) },
        product: { deletedAt: null },
      },
      select: { productId: true },
    });
    return hit ? { productId: hit.productId, unitsPerScan: 1, scale } : null;
  }

  /** Product cards as clients see them: name, picture, price now. */
  private async cards(tx: Tx, storeId: string, ids: string[], memberBp = 0) {
    const products = await tx.product.findMany({
      where: { id: { in: ids }, organizationId: storeId, deletedAt: null },
      select: { id: true, name: true, imageUrl: true, packQuantity: true, packUnit: true },
    });
    const prices = await clientPrices(tx, storeId, ids, new Date(), memberBp);
    const out = new Map<string, ProductCard>();
    for (const p of products) {
      const price = prices.get(p.id) ?? null;
      out.set(p.id, {
        productId: p.id,
        name: p.name,
        imageUrl: p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null,
        pack: p.packQuantity && p.packUnit ? `${Number(p.packQuantity)} ${p.packUnit}` : null,
        price: price?.price ?? null,
        priceSource: price?.source ?? null,
        was: price?.was ?? null,
        priced: price !== null,
      });
    }
    return out;
  }

  /** CL-11: the open basket; one untouched for the store's basket hours is emptied first. */
  private async openBasket(tx: Tx, userId: string, storeId: string, create: boolean) {
    const found = await tx.clientPurchase.findFirst({
      where: { organizationId: storeId, userId, status: 'open' },
      select: { id: true, lastActivityAt: true },
    });
    if (found) {
      const { basketHours } = await settingsFor(tx, storeId);
      if (Date.now() - found.lastActivityAt.getTime() > basketHours * 3_600_000) {
        await tx.clientPurchase.update({
          where: { id: found.id },
          data: { status: 'cancelled', cancelledAt: new Date(), version: { increment: 1 } },
        });
      } else {
        return found;
      }
    }
    if (!create) return null;
    return tx.clientPurchase.create({
      data: { organizationId: storeId, userId },
      select: { id: true, lastActivityAt: true },
    });
  }

  private async recount(tx: Tx, purchaseId: string) {
    const lines = await tx.clientPurchaseLine.findMany({
      where: { purchaseId },
      select: { quantity: true, unitPrice: true },
    });
    const total = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
    const itemCount = lines.reduce((s, l) => s + l.quantity, 0);
    await tx.clientPurchase.update({
      where: { id: purchaseId },
      data: { total, itemCount, lastActivityAt: new Date() },
    });
    return { total, itemCount };
  }

  private async presentBasket(tx: Tx, id: string) {
    const b = await tx.clientPurchase.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        total: true,
        itemCount: true,
        lastActivityAt: true,
      },
    });
    const lines = await tx.clientPurchaseLine.findMany({
      where: { purchaseId: id },
      orderBy: { createdAt: 'asc' },
      select: lineSelect,
    });
    const pics = await this.pictures(
      tx,
      lines.map((l) => l.productId),
    );
    const { transferDiscountBp } = await settingsFor(tx, b.organizationId);
    return {
      id: b.id,
      storeId: b.organizationId,
      total: b.total,
      itemCount: b.itemCount,
      /**
       * Decided 2026-12-18 (owner): percent the store takes off the transfer part at Pay (0 = off).
       * The basket shows the same rounded-down sum the API charges.
       */
      transferDiscount: transferDiscountBp / 100,
      updatedAt: b.lastActivityAt,
      lines: lines.map((l) => ({
        ...l,
        lineTotal: l.quantity * l.unitPrice,
        imageUrl: pics.get(l.productId) ?? null,
      })),
    };
  }

  private async pictures(tx: Tx, ids: string[]) {
    const rows = await tx.product.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, imageUrl: true },
    });
    const out = new Map<string, string>();
    for (const r of rows) if (r.imageUrl) out.set(r.id, await this.storage.signedUrl(r.imageUrl));
    return out;
  }

  /** A purchase as the client sees it (CL-18): works in the client's or the store's context. */
  private async presentPurchase(tx: Tx, id: string) {
    const p = await tx.clientPurchase.findUniqueOrThrow({ where: { id } });
    const refund = await tx.refundRequest.findFirst({
      where: { purchaseId: id },
      orderBy: { createdAt: 'desc' },
    });
    const earned = await tx.pointLedger.aggregate({
      where: { purchaseId: id },
      _sum: { amount: true },
    });
    const [lines, org, pass, settings] = await Promise.all([
      tx.clientPurchaseLine.findMany({
        where: { purchaseId: id },
        orderBy: { createdAt: 'asc' },
        select: lineSelect,
      }),
      tx.organization.findUnique({
        where: { id: p.organizationId },
        select: { id: true, name: true },
      }),
      tx.purchasePass.findFirst({
        where: { purchaseId: id, OR: [{ usedAt: { not: null } }, { cancelledAt: null }] },
        orderBy: { createdAt: 'desc' },
        select: { usedAt: true, expiresAt: true },
      }),
      p.status === 'pending_payment' ? this.bankFor(tx, p.organizationId) : Promise.resolve(null),
    ]);
    return {
      id: p.id,
      receiptNo: receiptNo(p.id),
      store: { id: p.organizationId, name: org?.name ?? '' },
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
      rejectReason: p.rejectReason,
      refundedAt: p.refundedAt,
      refundReason: p.refundReason,
      cancelledAt: p.cancelledAt,
      senderName: p.senderName,
      /** Decided 2026-12-16 (owner): when the client asked the store to check the transfer by hand. */
      manualCheckAt: p.manualCheckAt,
      /** Decided 2026-12-30: taken to pay later, and the last day to pay (Seoul). */
      payLaterAt: p.payLaterAt,
      payBy: p.payBy?.toISOString().slice(0, 10) ?? null,
      /** Decided 2026-12-10 (owner): points this purchase gave (after any refund). */
      points: earned._sum.amount ?? 0,
      // Decided 2026-12-10 (owner): the client's refund request and how it was decided.
      refundRequest: refund
        ? {
            id: refund.id,
            status: refund.status,
            reason: refund.reason,
            refundAccount: refund.refundAccount,
            declineReason: refund.declineReason,
            createdAt: refund.createdAt,
            decidedAt: refund.decidedAt,
          }
        : null,
      // Decided 2026-12-10 (owner): the client sees their own proof as sent.
      proof: p.proofKey
        ? { url: await this.storage.signedUrl(p.proofKey), type: p.proofType ?? 'image/jpeg' }
        : null,
      lines: lines.map((l) => ({ ...l, lineTotal: l.quantity * l.unitPrice })),
      pass: pass ? { usedAt: pass.usedAt, expiresAt: pass.expiresAt } : null,
      bank: settings,
    };
  }

  /** The store's bank account, read in the store's context (a client may be in its own). */
  private async bankFor(tx: Tx, storeId: string) {
    const s = await tx.checkoutSettings.findUnique({ where: { organizationId: storeId } });
    if (s && hasBankAccount(s)) {
      return {
        bankName: s.bankName,
        accountNumber: s.accountNumber,
        accountHolder: s.accountHolder,
        /**
         * Decided 2026-12-16 (owner): the store confirms transfers from its bank SMS, so the name
         * is enough and the screenshot is asked for only if that fails.
         */
        smsConfirms: s.bankSmsEnabled,
      };
    }
    return null;
  }

  private async notifyStaff(tx: Tx, storeId: string, type: string, payload: object) {
    const staff = await tx.membership.findMany({
      where: { organizationId: storeId, status: 'active', removedAt: null },
      select: { userId: true },
    });
    await this.notifications.notify(tx, {
      organizationId: storeId,
      userIds: staff.map((s) => s.userId),
      type,
      payload: payload as Prisma.InputJsonObject,
    });
  }
}

type CouponOrderRow = {
  id: string;
  organizationId: string;
  userId: string;
  value: number;
  price: number;
  status: string;
  sentAt: Date | null;
  couponGroupId: string | null;
  createdAt: Date;
};

export interface ProductCard {
  productId: string;
  name: string;
  imageUrl: string | null;
  pack: string | null;
  price: number | null;
  priceSource: string | null;
  was: number | null;
  priced: boolean;
}

const isPriced = (c: ProductCard | undefined): c is ProductCard => !!c && c.priced;

const emptyBasket = (storeId: string) => ({
  id: null,
  storeId,
  total: 0,
  itemCount: 0,
  updatedAt: null,
  lines: [],
});

/** How many scan keys a basket remembers (decided 2026-12-12). */
const SCAN_KEYS_KEPT = 50;

const noPrice = () =>
  Errors.unprocessable('NO_PRICE', 'This item has no price in the app. Ask staff for it.');

/** Decided 2026-12-10 (owner): transfer proofs: a picture (JPEG, PNG, WebP) or a PDF, 10 MB. */
export const MAX_TRANSFER_PROOF_BYTES = 10 * 1024 * 1024;

/** Checks the uploaded proof by its first bytes (the declared type is ignored). */
/** Decided 2026-12-16 (owner): the store turned on automatic confirmation from its bank SMS. */
async function confirmsBySms(tx: Tx, storeId: string): Promise<boolean> {
  const s = await tx.checkoutSettings.findUnique({
    where: { organizationId: storeId },
    select: { bankSmsEnabled: true },
  });
  return s?.bankSmsEnabled === true;
}

export function checkProof(file: Express.Multer.File | undefined) {
  if (!file?.buffer?.length) {
    throw Errors.validation({
      proof: ['Add a screenshot of the transfer from your bank app.'],
    });
  }
  if (file.size > MAX_TRANSFER_PROOF_BYTES) {
    throw Errors.validation({ proof: ['Use a file of at most 10 MB.'] });
  }
  const ext = sniffProof(file.buffer);
  if (!ext || ext === 'mp4' || ext === 'webm' || ext === 'mov') {
    throw Errors.validation({ proof: ['Use a picture (JPEG, PNG, WebP) or a PDF.'] });
  }
  return { buffer: file.buffer, ext, type: CONTENT_TYPES[ext] };
}

/** How long being found inside lets the client scan there (one shopping trip). */
const HERE_HOURS = 2;

/** Whether the store lets this client scan now: from anywhere, or found inside a moment ago. */
const mayScan = (settings: { scanAnywhere: boolean }, hereAt: Date | null | undefined) =>
  settings.scanAnywhere ||
  Boolean(hereAt && Date.now() - hereAt.getTime() <= HERE_HOURS * 3_600_000);
/** The map lists at most this many stores. */
const MAP_MAX_STORES = 2000;

/** Distance on the ground in metres (haversine). */
function metersBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number | null; longitude: number | null },
): number {
  if (b.latitude == null || b.longitude == null) return Infinity;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.latitude - a.latitude);
  const dLng = r(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Decided 2026-12-15 (owner): a store's map pin, from the location it saved in the store app
 * (Settings → Workplace location). Null when it saved none.
 */
function where(o: { latitude: unknown; longitude: unknown } | undefined): {
  latitude: number | null;
  longitude: number | null;
} {
  if (!o || o.latitude == null || o.longitude == null) return { latitude: null, longitude: null };
  return { latitude: Number(o.latitude), longitude: Number(o.longitude) };
}
