import { Injectable, Logger } from '@nestjs/common';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { notificationText } from '../telegram/telegram.text';

/** Spec section 9: the events that also go to the phone; the rest stay in the in-app inbox. */
export const PUSH_TYPES = new Set([
  // Decided 2026-12-30: a store's membership was given, ends soon, or was ended by the store.
  'client.membership_given',
  'client.membership_ending',
  'client.membership_ended',
  'application.approved',
  'application.rejected',
  'application.created',
  'task.assigned',
  'task.overdue',
  'punch.change_decided',
  'order.placed',
  'order.edited',
  'order.confirmed',
  'stock.count_submitted',
  'stock.count_approved',
  'stock.count_rejected',
  'delivery.completed',
  'delivery.change_requested',
  'ingredient.ordered',
  'ingredient.due',
  // F-001 proposed notifications.
  'payment.submitted',
  'payment.approved',
  'payment.rejected',
  'payment.reversed',
  'payment.logged',
  'payment.confirmed',
  'payment.disputed',
  'settlement.closed',
  // Store platform M3.
  'stock.expiring',
  'stock.expired',
  'stock.low',
  // Decided 2026-12-11 (owner): a delivery could not go into stock by itself.
  'stock.receive_needed',
  // Decided 2026-12-29 (owner, native apps plan): what a client hears about their shopping.
  'client.transfer_approved',
  'client.transfer_rejected',
  'client.coupon_approved',
  'client.coupon_rejected',
  'client.pickup_order',
  'client.item_request',
  'client.refund_decided',
  'client.points_added',
  // Decided 2026-12-30: Pay later, on its last day and once the store settled it.
  'client.pay_later_due',
  'client.pay_later_settled',
  'client.chat_message',
  // Decided 2026-12-30 (owner, native apps plan): everything that waits for a person's answer, and
  // the answers to what they asked. A new HayPay transfer has a client standing at the door.
  'checkout.transfer',
  'checkout.name_mismatch',
  'checkout.coupon_glance',
  'checkout.refund_request',
  'checkout.chat_message',
  'chat.message',
  'order.change_requested',
  'order.change_accepted',
  'order.change_rejected',
  'order.assigned',
  'order.prompt',
  'order.standing_due',
  'delivery.change_approved',
  'delivery.change_rejected',
  'delivery.approx_time_changed',
  'payment.requested',
  'payment.reminder',
  'task.comment',
  // Store platform M5: system announcements and ads (ads only with consent).
  'announcement',
]);
/** HayPay gets what clients hear; every other notice belongs to Haydar Systems. */
const appFor = (type: string) => (type.startsWith('client.') ? 'haypay' : 'systems');
/** What the app needs to open the right screen: ids only, never names or amounts. */
const LINK_KEYS = ['purchaseId', 'couponOrderId', 'refundRequestId'] as const;
const linkData = (payload: unknown) => {
  const p = (payload ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    LINK_KEYS.filter((k) => typeof p[k] === 'string').map((k) => [k, p[k]]),
  );
};
/**
 * Buttons under a message on the phone. The app names them in the person's language and asks once
 * more before money or a person is approved; the server checks the permission as always. A store
 * asking to buy has none: it is approved together with its price tier.
 */
const answerFor = (type: string, payload: unknown): 'approve' | 'reply' | undefined => {
  if (type === 'chat.message' || type === 'checkout.chat_message') return 'reply';
  if (type === 'checkout.transfer' || type === 'payment.submitted') return 'approve';
  if (type === 'application.created')
    return (payload as { kind?: unknown } | null)?.kind === 'employee' ? 'approve' : undefined;
  return undefined;
};
const MAX_ATTEMPTS = 3;
const STALE_MS = 24 * 60 * 60_000;
const BATCH = 50;

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/**
 * Phone push through Expo's push service, which reaches FCM (Android) and APNs (iOS). Each
 * person's notifications are read in their own context. A failed push is tried three times,
 * then left to the in-app inbox; a token the phone no longer has is forgotten.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly config = env();
  private sending = false;

  constructor(private readonly db: DatabaseService) {}

  async sendPending(now = new Date()): Promise<number> {
    if (this.sending) return 0;
    this.sending = true;
    let sent = 0;
    try {
      const devices = await this.db.run({ organizationId: null, userId: null }, (tx) =>
        tx.deviceToken.findMany({
          where: { platform: { in: ['ios', 'android'] } },
          orderBy: { createdAt: 'asc' },
        }),
      );
      const byUser = new Map<string, typeof devices>();
      for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d]);
      for (const [userId, tokens] of byUser) sent += await this.sendFor(userId, tokens, now);
    } finally {
      this.sending = false;
    }
    return sent;
  }

  private async sendFor(
    userId: string,
    all: { id: string; token: string; app: string; createdAt: Date }[],
    now: Date,
  ): Promise<number> {
    const ctx = { organizationId: null, userId };
    const since = new Date(Math.min(...all.map((t) => t.createdAt.getTime())));
    const rows = await this.db.run(ctx, (tx) =>
      tx.notification.findMany({
        where: { userId, sentAt: null, createdAt: { gte: since } },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
        include: { organization: { select: { name: true } } },
      }),
    );
    // Phase 3: each person reads messages in their own language.
    const locale = rows.length
      ? (
          await this.db.run(ctx, (tx) =>
            tx.user.findUnique({ where: { id: userId }, select: { locale: true } }),
          )
        )?.locale
      : null;
    let sent = 0;
    for (const n of rows) {
      const done = () =>
        this.db.run(ctx, (tx) =>
          tx.notification.update({ where: { id: n.id }, data: { sentAt: new Date() } }),
        );
      const tokens = all.filter((t) => t.app === appFor(n.type));
      if (
        !tokens.length ||
        !PUSH_TYPES.has(n.type) ||
        now.getTime() - n.createdAt.getTime() > STALE_MS
      ) {
        await done();
        continue;
      }
      const body = plain(
        notificationText(n.type, n.payload as Record<string, unknown>, null, locale),
      );
      const answer = answerFor(n.type, n.payload);
      const messages = tokens.map((t) => ({
        to: t.token,
        title: n.organization?.name ?? 'Haydar',
        body,
        sound: 'default',
        ...(answer ? { categoryId: answer } : {}),
        data: {
          type: n.type,
          notificationId: n.id,
          organizationId: n.organizationId,
          ...linkData(n.payload),
        },
      }));
      let tickets: ExpoTicket[] | null = null;
      try {
        const res = await fetch(this.config.EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(this.config.EXPO_ACCESS_TOKEN
              ? { Authorization: `Bearer ${this.config.EXPO_ACCESS_TOKEN}` }
              : {}),
          },
          body: JSON.stringify(messages),
        });
        if (res.ok) tickets = ((await res.json()) as { data: ExpoTicket[] }).data;
        else this.logger.warn(`Expo push answered ${res.status}`);
      } catch {
        this.logger.warn('Expo push could not be reached');
      }
      if (!tickets) {
        await this.db.run(ctx, (tx) =>
          tx.notification.update({
            where: { id: n.id },
            data: {
              pushAttempts: { increment: 1 },
              ...(n.pushAttempts + 1 >= MAX_ATTEMPTS ? { sentAt: new Date() } : {}),
            },
          }),
        );
        continue;
      }
      // Tokens the phone gave up (app removed, notifications reset) are forgotten.
      const gone = tickets
        .map((t, i) =>
          t.status === 'error' && t.details?.error === 'DeviceNotRegistered'
            ? tokens[i]?.id
            : undefined,
        )
        .filter((x): x is string => Boolean(x));
      if (gone.length) {
        await this.db.run({ organizationId: null, userId: null }, (tx) =>
          tx.deviceToken.deleteMany({ where: { id: { in: gone } } }),
        );
      }
      await done();
      if (tickets.some((t) => t.status === 'ok')) sent += 1;
    }
    return sent;
  }
}
