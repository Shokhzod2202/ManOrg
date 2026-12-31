import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MembershipService } from '../checkout/membership.service';
import { ModuleRef } from '@nestjs/core';
import { BotService } from '../bot/bot.service';
import { PushService } from '../devices/push.service';
import { ShiftsService } from '../shifts/shifts.service';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { env } from '../config/env';
import { InventoryService } from '../market/inventory.service';
import { SupplierRemindersService } from '../market/supplier-reminders.service';
import { HabitsService } from '../me/habits.service';
import { AnnouncementsService } from '../announcements/announcements.service';
import { IngredientOrdersService } from '../tasks/ingredient-orders.service';
import { RecurringTasksService } from '../tasks/recurring-tasks.service';
import { TasksService } from '../tasks/tasks.service';
import { OrderAutomationService } from '../orders/order-automation.service';
import { PaymentRequestsService } from '../finance/payment-requests.service';
import { CatalogPostsService } from '../telegram/catalog-posts.service';
import { TelegramGroupsService } from '../telegram/telegram-groups.service';
import { TelegramService } from '../telegram/telegram.service';
import { PayLaterService } from '../checkout/pay-later.service';
import { OrderSuggestionsService } from '../market/order-suggestions.service';
import { UnregisteredScansService } from '../checkout/unregistered-scans.service';

/** Repeating work, by job name: what it does and how often. */
const SCHEDULE = {
  /** Decided 2026-12-30: one notice before a client's membership ends. */
  'membership-reminders': 15 * 60_000,
  /** ING-7: remind responsible employees on an ingredient's ordering day. */
  'ingredient-reminders': 5 * 60_000,
  /** Telegram alongside the app (decided 2026-11-13). */
  'telegram-send': 10_000,
  /** Spec section 10: bot conversations and tool calls are kept 90 days. */
  'bot-retention': 24 * 60 * 60_000,
  /** Spec section 9: punch differences flagged red, to the admins. */
  'punch-flags': 15 * 60_000,
  /** Spec section 9: phone push, retried three times. */
  'push-send': 15_000,
  /** Phase 3: repeating tasks make each due day's task. */
  'recurring-tasks': 15 * 60_000,
  /** Decided 2026-11-30: tasks not done by their day are told to the admins. */
  'task-overdue': 15 * 60_000,
  /** Store platform M3: per-lot expiry alerts, and one daily near-expiry count per organization. */
  'stock-expiry': 60 * 60_000,
  /** Decided 2026-12-30: a store is told when items start to run out. */
  'stock-low': 60 * 60_000,
  /** Store platform M5: announcements with push or Telegram go out when they start. */
  'announcements-send': 5 * 60_000,
  /** Decided 2026-12-10 (owner): distributors' scheduled catalog posts to Telegram. */
  'catalog-posts': 5 * 60_000,
  'payment-reminders': 5 * 60_000,
  'order-automation': 5 * 60_000,
  /** Decided 2026-12-29 (issue 167): a store's own reminders about a supplier. */
  'supplier-reminders': 5 * 60_000,
  /** Decided 2026-12-30: one reminder on the last day of a Pay later purchase. */
  'pay-later-reminders': 15 * 60_000,
  /** SDD-6 (decided 2026-12-10): learned data deleted more than 30 days ago is removed. */
  'habits-purge': 24 * 60 * 60_000,
  /** Decided 2026-12-12 (owner): photos of unregistered barcodes are kept for a limited time. */
  'unregistered-scans-retention': 24 * 60 * 60_000,
} as const;
export type JobName = keyof typeof SCHEDULE;

function connection(url: string): ConnectionOptions {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
    ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
    // Required by BullMQ workers: blocking commands must not time out.
    maxRetriesPerRequest: null,
  };
}

/**
 * Scheduled jobs on Redis with BullMQ (spec section 6). Job schedulers are stored in Redis, so
 * however many API instances run with JOBS_ENABLED=true, each run happens once.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly config = env();
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly ingredients: IngredientOrdersService,
    private readonly telegram: TelegramService,
    private readonly moduleRef: ModuleRef,
    private readonly push: PushService,
  ) {}

  /** What one job run does; also called directly by tests. */
  async run(name: JobName): Promise<number> {
    if (name === 'membership-reminders')
      return this.moduleRef.get(MembershipService, { strict: false }).runDue();
    if (name === 'ingredient-reminders') return this.ingredients.sendDueReminders();
    if (name === 'push-send') return this.push.sendPending();
    if (name === 'recurring-tasks')
      return this.moduleRef.get(RecurringTasksService, { strict: false }).generate();
    if (name === 'punch-flags')
      return this.moduleRef.get(ShiftsService, { strict: false }).notifyFlags();
    if (name === 'task-overdue')
      return this.moduleRef.get(TasksService, { strict: false }).notifyOverdue();
    if (name === 'announcements-send')
      return this.moduleRef.get(AnnouncementsService, { strict: false }).sendDue();
    if (name === 'stock-expiry')
      return this.moduleRef.get(InventoryService, { strict: false }).sendExpiryAlerts();
    if (name === 'stock-low')
      return this.moduleRef.get(OrderSuggestionsService, { strict: false }).sendLowStock();
    if (name === 'unregistered-scans-retention')
      return this.moduleRef.get(UnregisteredScansService, { strict: false }).removeOld();
    if (name === 'habits-purge')
      return this.moduleRef.get(HabitsService, { strict: false }).purge();
    if (name === 'order-automation')
      return this.moduleRef
        .get(OrderAutomationService, { strict: false })
        .runDue()
        .then((r) => r.prompts + r.standing);
    if (name === 'supplier-reminders')
      return this.moduleRef.get(SupplierRemindersService, { strict: false }).runDue();
    if (name === 'pay-later-reminders')
      return this.moduleRef.get(PayLaterService, { strict: false }).runDue();
    if (name === 'payment-reminders')
      return this.moduleRef.get(PaymentRequestsService, { strict: false }).runDue();
    if (name === 'catalog-posts')
      return this.moduleRef.get(CatalogPostsService, { strict: false }).runDue();
    if (name === 'bot-retention')
      return this.moduleRef.get(BotService, { strict: false }).removeOld();
    // Decided 2026-12-03: delivery posts to connected groups go out with the private messages.
    const posts = await this.moduleRef.get(TelegramGroupsService, { strict: false }).sendPosts();
    return (await this.telegram.sendPending()) + posts;
  }

  async onModuleInit(): Promise<void> {
    if (this.config.JOBS_ENABLED !== 'true') return;
    const conn = connection(this.config.REDIS_URL);
    this.queue = new Queue(this.config.JOBS_QUEUE, { connection: conn });
    for (const [name, every] of Object.entries(SCHEDULE) as [JobName, number][]) {
      if (name === 'telegram-send' && !this.telegram.configured) {
        await this.queue.removeJobScheduler(name);
        continue;
      }
      await this.queue.upsertJobScheduler(
        name,
        { every },
        {
          name,
          opts: { removeOnComplete: 100, removeOnFail: 500 },
        },
      );
    }
    this.worker = new Worker(this.config.JOBS_QUEUE, (job) => this.run(job.name as JobName), {
      connection: conn,
      concurrency: 1,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`Job ${job?.name ?? '?'} failed: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }

  /** For tests and the health check: the schedulers stored in Redis. */
  async schedulers() {
    return (await this.queue?.getJobSchedulers()) ?? [];
  }
}
