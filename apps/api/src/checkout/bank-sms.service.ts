import { HttpStatus, Injectable } from '@nestjs/common';
import { actorFor, AuditService, type AuditActor } from '../audit/audit.service';
import { AppError, Errors } from '../common/errors';
import { pageArgs, toPage } from '../common/pagination';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { approveCouponOrder } from '../client/coupon-approve';
import { markPaid, notifyClient, pointsEarned, receiptNo } from './core';
import {
  bankSmsKey,
  decryptSecret,
  encryptSecret,
  newWebhookSecret,
  sameHex,
  sha256,
  signBody,
} from './bank-sms.crypto';
import {
  decideMatch,
  isMatchKind,
  isNameLevel,
  type MatchDecision,
  type MatchKind,
  type NameLevel,
  type TransferCandidate,
} from './bank-sms.match';
import { type Bank, isBank, parseBankMessage, suggestBank } from './bank-sms.parse';
import {
  type BankSmsHistoryQuery,
  bankSmsJsonSchema,
  type BankSmsSettingsInput,
  textFromJson,
} from './bank-sms.schemas';

/** The same stand-in the scheduled jobs use when no person is the actor. */
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const SYSTEM: AuditActor = { type: 'user', id: SYSTEM_USER };
const MAX_BODY = 8000;
const LOG_LIMIT = 30;
const TZ = 'Asia/Seoul';
const startOfSeoulDay = (day: string) => zonedToUtc(day, '00:00', TZ);

export interface IngestInput {
  organizationId: string;
  raw: Buffer;
  contentType: string;
  authorization?: string;
  tokenHeader?: string;
  signature?: string;
  queryToken?: string;
  ip: string;
}

export interface IngestResult {
  ok: true;
  duplicate: boolean;
  result: 'approved' | 'ambiguous' | 'unmatched' | 'unparsed' | 'disabled';
  amount: number | null;
  depositor: string | null;
  purchaseId: string | null;
  couponOrderId: string | null;
  matchKind: MatchKind | null;
  matchLevel: NameLevel | null;
  matchScore: number | null;
  amountDiffers: boolean;
}

/**
 * Decided 2026-12-11: deposit SMS forwarded from the store owner's phone. The secret is stored
 * hashed (to check a token) and encrypted (to check an HMAC and to show the link again). It is
 * never written to a log or an audit row.
 */
@Injectable()
export class BankSmsService {
  private readonly key: Buffer;
  private readonly origin: string;
  private readonly perMinute: number;
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {
    const config = env();
    this.perMinute = config.BANK_SMS_PER_MINUTE;
    this.key = bankSmsKey(config.BANK_SMS_ENCRYPTION_KEY ?? config.JWT_ACCESS_SECRET);
    const site = config.STORE_APP_URL.replace(/\/$/, '').replace(/\/store$/, '');
    this.origin = site || config.PUBLIC_API_URL.replace(/\/$/, '');
  }

  get(user: AuthUser, org: OrgContext) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => ({
      settings: await this.present(tx, org.organizationId),
    }));
  }

  save(user: AuthUser, org: OrgContext, input: BankSmsSettingsInput) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.checkoutSettings.findUnique({
        where: { organizationId: org.organizationId },
      });
      if (input.enabled && !before?.bankSmsSecretHash) {
        throw Errors.unprocessable(
          'NO_WEBHOOK',
          'Generate the webhook link first, then turn auto-confirm on.',
        );
      }
      const data = {
        bankSmsBank: input.bank,
        bankSmsEnabled: input.enabled,
        bankSmsNameLevel: input.nameLevel ?? before?.bankSmsNameLevel ?? 'normal',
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
        action: 'checkout_settings.bank_sms',
        entity: 'checkout_settings',
        entityId: row.id,
        before: before
          ? {
              bank: before.bankSmsBank,
              enabled: before.bankSmsEnabled,
              nameLevel: before.bankSmsNameLevel,
            }
          : null,
        after: {
          bank: row.bankSmsBank,
          enabled: row.bankSmsEnabled,
          nameLevel: row.bankSmsNameLevel,
        },
      });
      return { settings: await this.present(tx, org.organizationId) };
    });
  }

  regenerate(user: AuthUser, org: OrgContext) {
    this.assertStore(org);
    const secret = newWebhookSecret();
    const bankSmsSecretHash = sha256(secret);
    const bankSmsSecretEnc = encryptSecret(secret, this.key);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.checkoutSettings.findUnique({
        where: { organizationId: org.organizationId },
      });
      const row = before
        ? await tx.checkoutSettings.update({
            where: { id: before.id },
            data: { bankSmsSecretHash, bankSmsSecretEnc, version: { increment: 1 } },
          })
        : await tx.checkoutSettings.create({
            data: { organizationId: org.organizationId, bankSmsSecretHash, bankSmsSecretEnc },
          });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'checkout_settings.bank_sms_secret',
        entity: 'checkout_settings',
        entityId: row.id,
        before: { hadSecret: !!before?.bankSmsSecretHash },
        after: { hadSecret: true },
      });
      return { settings: await this.present(tx, org.organizationId) };
    });
  }

  /**
   * Decided 2026-12-13 (owner, issue #51): More → Transfer History. Every real deposit that
   * arrived on one Seoul day (00:00 to 24:00), newest first, matched or not. "Not a deposit"
   * (`unparsed`) and anything without an amount is left out of the list, the count and the total.
   * The summary always covers the whole day, whatever page is asked for. Read-only.
   */
  history(user: AuthUser, org: OrgContext, q: BankSmsHistoryQuery) {
    this.assertStore(org);
    const date = q.date ?? localDate(TZ, new Date());
    const where = {
      organizationId: org.organizationId,
      createdAt: { gte: startOfSeoulDay(date), lt: startOfSeoulDay(addDays(date, 1)) },
      result: { not: 'unparsed' },
      amount: { not: null },
    };
    const page = { limit: q.limit, cursor: q.cursor };
    return this.db.run(dbContext(user, org), async (tx) => {
      // One query at a time: a transaction holds one connection.
      const groups = await tx.bankSmsMessage.groupBy({
        by: ['result'],
        where,
        _count: { _all: true },
        _sum: { amount: true },
      });
      const rows = await tx.bankSmsMessage.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          createdAt: true,
          amount: true,
          depositor: true,
          result: true,
          matchKind: true,
          matchLevel: true,
          matchScore: true,
          amountDiffers: true,
          purchaseId: true,
          couponOrderId: true,
          linkedBy: true,
        },
        ...pageArgs(page),
      });
      const shown = rows.slice(0, q.limit);
      const purchaseIds = shown.flatMap((m) => (m.purchaseId ? [m.purchaseId] : []));
      const couponIds = shown.flatMap((m) => (m.couponOrderId ? [m.couponOrderId] : []));
      const purchases = purchaseIds.length
        ? await tx.clientPurchase.findMany({
            where: { id: { in: purchaseIds }, organizationId: org.organizationId },
            select: { id: true, userId: true },
          })
        : [];
      const coupons = couponIds.length
        ? await tx.couponOrder.findMany({
            where: { id: { in: couponIds }, organizationId: org.organizationId },
            select: { id: true, userId: true },
          })
        : [];
      const buyer = new Map([...purchases, ...coupons].map((r) => [r.id, r.userId]));
      const people = buyer.size
        ? await tx.user.findMany({
            where: { id: { in: [...new Set(buyer.values())] } },
            select: { id: true, name: true },
          })
        : [];
      const names = new Map(people.map((p) => [p.id, p.name]));
      const tally = (result: string) => groups.find((g) => g.result === result)?._count._all ?? 0;
      const listed = toPage(rows, page, (m) => {
        const matchedId = m.purchaseId ?? m.couponOrderId;
        const userId = matchedId ? buyer.get(matchedId) : undefined;
        return {
          id: m.id,
          receivedAt: m.createdAt,
          amount: m.amount ?? 0,
          depositor: m.depositor,
          result: m.result,
          matchKind: m.linkedBy ? 'by_hand' : isMatchKind(m.matchKind) ? m.matchKind : null,
          matchLevel: m.matchLevel && isNameLevel(m.matchLevel) ? m.matchLevel : null,
          matchScore: m.matchScore,
          amountDiffers: m.amountDiffers,
          matched: matchedId
            ? {
                kind: m.purchaseId ? ('purchase' as const) : ('coupon' as const),
                id: matchedId,
                receiptNo: receiptNo(matchedId),
                clientName: (userId && names.get(userId)) || null,
              }
            : null,
        };
      });
      return {
        date,
        summary: {
          count: groups.reduce((n, g) => n + g._count._all, 0),
          totalAmount: groups.reduce((n, g) => n + (g._sum.amount ?? 0), 0),
          matched: tally('approved'),
          noMatch: tally('unmatched'),
          needsPerson: tally('ambiguous'),
          autoConfirmOff: tally('disabled'),
        },
        ...listed,
      };
    });
  }

  /**
   * A phone POSTs one deposit message. Authenticated by the secret token or an HMAC of the raw
   * body. The same message twice is a no-op. Rate-limited per address and per store.
   */
  async ingest(input: IngestInput): Promise<IngestResult> {
    if (!this.allow(`ip:${input.ip || 'unknown'}`) || !this.allow(`org:${input.organizationId}`)) {
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many bank messages. Try again in a minute.',
      );
    }
    if (input.raw.length > MAX_BODY) {
      throw Errors.validation({ body: ['This message is too long.'] });
    }
    const rawText = input.raw.toString('utf8');
    const text = this.extractText(rawText, input.contentType);
    const messageHash = sha256(text.replace(/\r\n/g, '\n').trim());
    try {
      return await this.db.run({ organizationId: input.organizationId, userId: null }, (tx) =>
        this.accept(tx, input, text, rawText, messageHash),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.duplicateOf(input.organizationId, messageHash);
      }
      throw error;
    }
  }

  private async accept(
    tx: Tx,
    input: IngestInput,
    text: string,
    rawText: string,
    messageHash: string,
  ): Promise<IngestResult> {
    const settings = await tx.checkoutSettings.findUnique({
      where: { organizationId: input.organizationId },
    });
    if (!settings?.bankSmsSecretHash) throw Errors.notFound('Webhook');
    if (!this.authorized(settings, input)) throw Errors.unauthenticated('Wrong webhook secret.');
    const prior = await tx.bankSmsMessage.findUnique({
      where: { organizationId_messageHash: { organizationId: input.organizationId, messageHash } },
    });
    if (prior) return this.toResult(prior, true);
    const bank: Bank =
      settings.bankSmsBank && isBank(settings.bankSmsBank) ? settings.bankSmsBank : 'other';
    const parsed = parseBankMessage(bank, text);
    if (!settings.bankSmsEnabled) {
      const row = await this.store(tx, input.organizationId, {
        messageHash,
        rawText,
        bank,
        amount: parsed?.amount ?? null,
        depositor: parsed?.depositor ?? null,
        result: 'disabled',
        purchaseId: null,
        couponOrderId: null,
      });
      return this.toResult(row, false);
    }
    const level: NameLevel = isNameLevel(settings.bankSmsNameLevel)
      ? settings.bankSmsNameLevel
      : 'normal';
    const windowMs = settings.bankSmsWindowHours * 3_600_000;
    const decision = decideMatch({
      amount: parsed?.amount ?? null,
      depositor: parsed?.depositor ?? null,
      now: new Date(),
      at: new Date(),
      windowMs,
      level,
      candidates: parsed ? await this.candidates(tx, input.organizationId) : [],
    });
    let purchaseId: string | null = null;
    let couponOrderId: string | null = null;
    let result = decision.result;
    if (decision.result === 'approved' && decision.match && decision.matchKind) {
      const approved = await this.approve(
        tx,
        decision.match,
        parsed?.depositor ?? '',
        parsed?.amount ?? 0,
        decision,
      );
      if (approved) {
        if (decision.match.kind === 'purchase') purchaseId = decision.match.id;
        else couponOrderId = decision.match.id;
      } else {
        result = 'unmatched';
      }
    } else if (decision.flag.length) {
      await this.flag(tx, decision.flag);
    }
    const approved = result === 'approved';
    const row = await this.store(tx, input.organizationId, {
      messageHash,
      rawText,
      bank,
      amount: parsed?.amount ?? null,
      depositor: parsed?.depositor ?? null,
      result,
      purchaseId,
      couponOrderId,
      matchKind: approved ? decision.matchKind : null,
      matchLevel: approved ? decision.level : null,
      matchScore: approved ? decision.matchScore : null,
      amountDiffers: approved ? decision.amountDiffers : false,
    });
    // A deposit that arrived earlier, and failed to parse then, gets another look.
    await this.matchOpen(tx, input.organizationId, new Date(0), row.id);
    return this.toResult(row, false);
  }

  /**
   * When a buyer marks a transfer sent, or when another message arrives, try stored deposits
   * that have not approved anything yet. An SMS from before the order existed is left alone,
   * and nothing older than the window is read. Each message can approve one order: the claim
   * and the payment are the same transaction, and a lost race rolls the claim back.
   */
  async matchOpen(
    tx: Tx,
    organizationId: string,
    notBefore: Date,
    exceptId?: string,
  ): Promise<void> {
    const settings = await tx.checkoutSettings.findUnique({ where: { organizationId } });
    if (!settings?.bankSmsEnabled) return;
    const level: NameLevel = isNameLevel(settings.bankSmsNameLevel)
      ? settings.bankSmsNameLevel
      : 'normal';
    const windowMs = settings.bankSmsWindowHours * 3_600_000;
    const since = new Date(Math.max(notBefore.getTime(), Date.now() - windowMs));
    const bank: Bank =
      settings.bankSmsBank && isBank(settings.bankSmsBank) ? settings.bankSmsBank : 'other';
    await this.reparse(tx, organizationId, bank, since);
    const open = await tx.bankSmsMessage.findMany({
      where: {
        organizationId,
        // ambiguous stays open: the buyer may mark the real transfer sent a moment later.
        result: { in: ['unmatched', 'unparsed', 'ambiguous'] },
        purchaseId: null,
        couponOrderId: null,
        createdAt: { gte: since },
        amount: { not: null },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    for (const message of open) {
      if (message.amount == null || !message.depositor?.trim()) continue;
      const decision = decideMatch({
        amount: message.amount,
        depositor: message.depositor,
        now: new Date(),
        at: message.createdAt,
        windowMs,
        level,
        candidates: await this.candidates(tx, organizationId),
      });
      if (decision.result === 'approved' && decision.match && decision.matchKind) {
        const claimed = await tx.bankSmsMessage.updateMany({
          where: {
            id: message.id,
            result: { in: ['unmatched', 'unparsed', 'ambiguous'] },
            purchaseId: null,
            couponOrderId: null,
          },
          data: {
            result: 'approved',
            purchaseId: decision.match.kind === 'purchase' ? decision.match.id : null,
            couponOrderId: decision.match.kind === 'coupon' ? decision.match.id : null,
            matchKind: decision.matchKind,
            matchLevel: decision.level,
            matchScore: decision.matchScore,
            amountDiffers: decision.amountDiffers,
          },
        });
        if (claimed.count !== 1) continue;
        const ok = await this.approve(
          tx,
          decision.match,
          message.depositor,
          message.amount,
          decision,
        );
        if (!ok) {
          await tx.bankSmsMessage.update({
            where: { id: message.id },
            data: {
              result: 'unmatched',
              purchaseId: null,
              couponOrderId: null,
              matchKind: null,
              matchLevel: null,
              matchScore: null,
              amountDiffers: false,
            },
          });
        }
      } else if (decision.flag.length) {
        await this.flag(tx, decision.flag);
      }
    }
  }

  /** Stored rows that never parsed are read again with the current parser. */
  private async reparse(tx: Tx, organizationId: string, bank: Bank, since: Date): Promise<void> {
    const rows = await tx.bankSmsMessage.findMany({
      where: {
        organizationId,
        result: { in: ['unmatched', 'unparsed', 'ambiguous'] },
        purchaseId: null,
        couponOrderId: null,
        createdAt: { gte: since },
        OR: [{ result: 'unparsed' }, { amount: null }, { depositor: null }],
      },
    });
    for (const row of rows) {
      const parsed = parseBankMessage(bank, row.rawBody);
      if (!parsed) continue;
      await tx.bankSmsMessage.update({
        where: { id: row.id },
        data: {
          amount: parsed.amount,
          depositor: parsed.depositor,
          result: 'unmatched',
        },
      });
    }
  }

  private authorized(
    settings: { bankSmsSecretHash: string | null; bankSmsSecretEnc: string | null },
    input: IngestInput,
  ): boolean {
    const token = this.presentedToken(input);
    const tokenOk =
      !!token && !!settings.bankSmsSecretHash && sameHex(sha256(token), settings.bankSmsSecretHash);
    const given = this.signatureHex(input.signature);
    let hmacOk = false;
    if (given && settings.bankSmsSecretEnc) {
      const secret = decryptSecret(settings.bankSmsSecretEnc, this.key);
      if (secret) hmacOk = sameHex(signBody(secret, input.raw), given);
    }
    return tokenOk || hmacOk;
  }

  private presentedToken(input: IngestInput): string | null {
    const header = input.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    return header || input.tokenHeader || input.queryToken || null;
  }

  private signatureHex(header: string | undefined): string | null {
    if (!header) return null;
    const value = header.trim().replace(/^sha256=/i, '');
    return /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : null;
  }

  private extractText(raw: string, contentType: string): string {
    const body = raw.replace(/^\uFEFF/, '');
    const json = contentType.toLowerCase().includes('json') || body.trimStart().startsWith('{');
    if (!json) {
      if (!body.trim()) throw Errors.validation({ body: ['Send the bank message.'] });
      return body;
    }
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      throw Errors.validation({ body: ['This JSON could not be read.'] });
    }
    const parsed = bankSmsJsonSchema.safeParse(value);
    if (!parsed.success) {
      throw Errors.validation({ body: ['Send the bank message as text.'] });
    }
    const text = textFromJson(parsed.data);
    if (!text?.trim()) {
      throw Errors.validation({
        body: ['Put the bank message in text, body, message, content, sms, msg or notification.'],
      });
    }
    return text;
  }

  private async candidates(tx: Tx, organizationId: string): Promise<TransferCandidate[]> {
    // One query at a time: this runs inside an interactive transaction.
    const purchases = await tx.clientPurchase.findMany({
      where: {
        organizationId,
        status: 'pending_payment',
        sentAt: { not: null },
        transferAmount: { gt: 0 },
      },
      select: { id: true, userId: true, transferAmount: true, senderName: true, sentAt: true },
    });
    const coupons = await tx.couponOrder.findMany({
      where: { organizationId, status: 'pending_payment', sentAt: { not: null } },
      select: { id: true, userId: true, price: true, senderName: true, sentAt: true },
    });
    const clients = [...new Set([...purchases, ...coupons].map((r) => r.userId))];
    const remembered = clients.length
      ? await tx.clientBankName.findMany({
          where: { organizationId, userId: { in: clients }, forgottenAt: null },
          select: { userId: true, normalized: true },
        })
      : [];
    const knownNames = (userId: string) =>
      remembered.filter((r) => r.userId === userId).map((r) => r.normalized);
    return [
      ...purchases.flatMap((p) =>
        p.sentAt
          ? [
              {
                kind: 'purchase' as const,
                id: p.id,
                amount: p.transferAmount,
                senderName: p.senderName,
                sentAt: p.sentAt,
                knownNames: knownNames(p.userId),
              },
            ]
          : [],
      ),
      ...coupons.flatMap((o) =>
        o.sentAt
          ? [
              {
                kind: 'coupon' as const,
                id: o.id,
                amount: o.price,
                senderName: o.senderName,
                sentAt: o.sentAt,
                knownNames: knownNames(o.userId),
              },
            ]
          : [],
      ),
    ];
  }

  /** The same approval a person does in Transfers, including the client's store-bot notice. */
  private async approve(
    tx: Tx,
    match: TransferCandidate,
    depositor: string,
    smsAmount: number,
    decision: MatchDecision,
  ): Promise<boolean> {
    const matchKind = decision.matchKind;
    const level = decision.level;
    if (!matchKind) return false;
    const mark = {
      ...(matchKind === 'name_mismatch' ? { smsNameMismatch: true } : {}),
      ...(decision.amountDiffers ? { smsAmountDiffers: true, smsDepositAmount: smsAmount } : {}),
    };
    const tell = matchKind === 'name_mismatch' || decision.amountDiffers;
    if (match.kind === 'purchase') {
      const p = await tx.clientPurchase.findFirst({
        where: { id: match.id, status: 'pending_payment', sentAt: { not: null } },
      });
      if (!p) return false;
      try {
        await markPaid(tx, p, SYSTEM_USER, { autoApproved: true });
      } catch (error) {
        if (error instanceof AppError && error.code === 'ALREADY_DECIDED') return false;
        throw error;
      }
      if (tell) {
        await tx.clientPurchase.update({ where: { id: p.id }, data: mark });
      }
      await notifyClient(tx, p.organizationId, p.userId, 'client.transfer_approved', {
        purchaseId: p.id,
        amount: p.transferAmount,
        points: await pointsEarned(tx, p.id),
      });
      if (tell) {
        await this.tellStore(tx, p.organizationId, {
          purchaseId: p.id,
          amount: p.transferAmount,
          paid: smsAmount,
          sender: p.senderName ?? '',
          depositor,
          amountDiffers: decision.amountDiffers,
        });
      }
      await this.audit.record(tx, {
        organizationId: p.organizationId,
        actor: SYSTEM,
        action: 'client_purchase.sms_auto_approve',
        entity: 'client_purchase',
        entityId: p.id,
        before: {
          status: 'pending_payment',
          senderName: p.senderName,
          transferAmount: p.transferAmount,
        },
        after: {
          status: 'paid',
          autoApproved: true,
          amount: p.transferAmount,
          depositor,
          matchKind,
          level,
          ...(decision.knownName ? { knownName: true } : {}),
          matchScore: decision.matchScore,
          amountDiffers: decision.amountDiffers,
          smsAmount,
        },
      });
      return true;
    }
    const o = await tx.couponOrder.findFirst({
      where: { id: match.id, status: 'pending_payment', sentAt: { not: null } },
    });
    if (!o) return false;
    try {
      await approveCouponOrder(tx, o, SYSTEM_USER, null, true);
    } catch (error) {
      if (error instanceof AppError && error.code === 'ALREADY_DECIDED') return false;
      throw error;
    }
    if (tell) {
      await tx.couponOrder.update({ where: { id: o.id }, data: mark });
    }
    await notifyClient(tx, o.organizationId, o.userId, 'client.coupon_approved', {
      couponOrderId: o.id,
      value: o.value,
    });
    // Decided 2026-12-24 (owner, checkout plan PR 4): a coupon confirmed by a bank SMS that was
    // not a clean match tells the admins (in the app, and on Telegram where their rule says so)
    // to glance at it in Payments → Coupons. Coupons carry money, so employees are not told.
    const unusual = [
      ...(matchKind === 'name_mismatch' ? ['name'] : []),
      ...(matchKind === 'partial' ? ['partial_name'] : []),
      ...(decision.amountDiffers ? ['amount'] : []),
    ];
    if (unusual.length) {
      await this.notifications.notify(tx, {
        organizationId: o.organizationId,
        userIds: await this.notifications.admins(tx, o.organizationId),
        type: 'checkout.coupon_glance',
        payload: {
          couponOrderId: o.id,
          amount: o.price,
          value: o.value,
          paid: smsAmount,
          sender: o.senderName ?? '',
          depositor,
          reasons: unusual,
          amountDiffers: decision.amountDiffers,
        },
      });
    }
    await this.audit.record(tx, {
      organizationId: o.organizationId,
      actor: SYSTEM,
      action: 'coupon_order.sms_auto_approve',
      entity: 'coupon_order',
      entityId: o.id,
      before: { status: 'pending_payment', senderName: o.senderName, price: o.price },
      after: {
        status: 'approved',
        autoApproved: true,
        amount: o.price,
        depositor,
        matchKind,
        level,
        ...(decision.knownName ? { knownName: true } : {}),
        matchScore: decision.matchScore,
        amountDiffers: decision.amountDiffers,
        smsAmount,
      },
    });
    return true;
  }

  /** Staff hear, on the store bot, when Low approves a deposit that is not the exact total. */
  private async tellStore(
    tx: Tx,
    organizationId: string,
    payload: {
      amount: number;
      sender: string;
      depositor: string;
      paid?: number;
      amountDiffers?: boolean;
    } & ({ purchaseId: string } | { couponOrderId: string }),
  ): Promise<void> {
    const staff = await tx.membership.findMany({
      where: { organizationId, status: 'active', removedAt: null },
      select: { userId: true },
    });
    await this.notifications.notify(tx, {
      organizationId,
      userIds: staff.map((s) => s.userId),
      type: 'checkout.name_mismatch',
      payload,
    });
  }

  private async flag(tx: Tx, rows: TransferCandidate[]): Promise<void> {
    const now = new Date();
    const purchases = rows.filter((r) => r.kind === 'purchase').map((r) => r.id);
    const coupons = rows.filter((r) => r.kind === 'coupon').map((r) => r.id);
    if (purchases.length) {
      await tx.clientPurchase.updateMany({
        where: { id: { in: purchases }, status: 'pending_payment', smsReceivedAt: null },
        data: { smsReceivedAt: now },
      });
    }
    if (coupons.length) {
      await tx.couponOrder.updateMany({
        where: { id: { in: coupons }, status: 'pending_payment', smsReceivedAt: null },
        data: { smsReceivedAt: now },
      });
    }
  }

  private store(
    tx: Tx,
    organizationId: string,
    row: {
      messageHash: string;
      rawText: string;
      bank: Bank;
      amount: number | null;
      depositor: string | null;
      result: IngestResult['result'];
      purchaseId: string | null;
      couponOrderId: string | null;
      matchKind?: MatchKind | null;
      matchLevel?: NameLevel | null;
      matchScore?: number | null;
      amountDiffers?: boolean;
    },
  ) {
    return tx.bankSmsMessage.create({
      data: {
        organizationId,
        messageHash: row.messageHash,
        rawBody: row.rawText,
        bank: row.bank,
        amount: row.amount,
        depositor: row.depositor,
        result: row.result,
        purchaseId: row.purchaseId,
        couponOrderId: row.couponOrderId,
        matchKind: row.matchKind ?? null,
        matchLevel: row.matchLevel ?? null,
        matchScore: row.matchScore ?? null,
        amountDiffers: row.amountDiffers ?? false,
      },
    });
  }

  private async duplicateOf(organizationId: string, messageHash: string): Promise<IngestResult> {
    const row = await this.db.run({ organizationId, userId: null }, (tx) =>
      tx.bankSmsMessage.findUnique({
        where: { organizationId_messageHash: { organizationId, messageHash } },
      }),
    );
    if (!row) throw Errors.conflict('DUPLICATE', 'This message was already received.');
    return this.toResult(row, true);
  }

  private toResult(
    row: {
      result: string;
      amount: number | null;
      depositor: string | null;
      purchaseId: string | null;
      couponOrderId: string | null;
      matchKind?: string | null;
      matchLevel?: string | null;
      matchScore?: number | null;
      amountDiffers?: boolean;
    },
    duplicate: boolean,
  ): IngestResult {
    const result = row.result;
    return {
      ok: true,
      duplicate,
      result:
        result === 'approved' ||
        result === 'ambiguous' ||
        result === 'unmatched' ||
        result === 'unparsed' ||
        result === 'disabled'
          ? result
          : 'unparsed',
      amount: row.amount,
      depositor: row.depositor,
      purchaseId: row.purchaseId,
      couponOrderId: row.couponOrderId,
      matchKind: isMatchKind(row.matchKind) ? row.matchKind : null,
      matchLevel: row.matchLevel && isNameLevel(row.matchLevel) ? row.matchLevel : null,
      matchScore: row.matchScore ?? null,
      amountDiffers: row.amountDiffers ?? false,
    };
  }

  private async present(tx: Tx, organizationId: string) {
    const row = await tx.checkoutSettings.findUnique({ where: { organizationId } });
    const secret = row?.bankSmsSecretEnc ? decryptSecret(row.bankSmsSecretEnc, this.key) : null;
    const messages = await tx.bankSmsMessage.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: LOG_LIMIT,
    });
    return {
      bank: row?.bankSmsBank && isBank(row.bankSmsBank) ? row.bankSmsBank : null,
      suggestedBank: suggestBank(row?.bankName ?? ''),
      enabled: row?.bankSmsEnabled ?? false,
      nameLevel:
        row?.bankSmsNameLevel && isNameLevel(row.bankSmsNameLevel)
          ? row.bankSmsNameLevel
          : 'normal',
      windowHours: row?.bankSmsWindowHours ?? 48,
      configured: !!row?.bankSmsSecretHash,
      webhookUrl: secret ? this.webhookUrl(organizationId, secret) : null,
      secret,
      messages: messages.map((m) => ({
        id: m.id,
        receivedAt: m.createdAt,
        amount: m.amount,
        depositor: m.depositor,
        result: m.result,
        matchKind: m.linkedBy ? 'by_hand' : isMatchKind(m.matchKind) ? m.matchKind : null,
        matchLevel: m.matchLevel && isNameLevel(m.matchLevel) ? m.matchLevel : null,
        matchScore: m.matchScore,
        amountDiffers: m.amountDiffers,
        purchaseId: m.purchaseId,
        couponOrderId: m.couponOrderId,
        kind: m.purchaseId ? 'purchase' : m.couponOrderId ? 'coupon' : null,
        receiptNo: m.purchaseId
          ? receiptNo(m.purchaseId)
          : m.couponOrderId
            ? receiptNo(m.couponOrderId)
            : null,
      })),
    };
  }

  private webhookUrl(organizationId: string, secret: string): string {
    return `${this.origin}/api/v1/bank-sms/${organizationId}?token=${encodeURIComponent(secret)}`;
  }

  private allow(key: string): boolean {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= this.perMinute) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  private assertStore(org: OrgContext) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
  }
}
