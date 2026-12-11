import { Controller, Delete, Get, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../common/request-context';
import { ZodBody } from '../common/zod';
import { TelegramAuthService } from './telegram-auth.service';
import { type TelegramLoginInput, telegramLoginSchema } from './telegram.schemas';
import { TelegramService } from './telegram.service';

/** Telegram's update, reduced to what the bot reads; other fields are dropped. */
const from = z.object({
  id: z.number().int().optional(),
  username: z.string().max(64).optional(),
  first_name: z.string().max(256).optional(),
  language_code: z.string().max(16).optional(),
});
const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      message_id: z.number().int().optional(),
      text: z.string().max(4096).optional(),
      caption: z.string().max(1024).optional(),
      message_thread_id: z.number().int().optional(),
      is_topic_message: z.boolean().optional(),
      chat: z.object({
        id: z.number().int(),
        type: z.string(),
        title: z.string().max(256).optional(),
      }),
      from: from.optional(),
    })
    .optional(),
  // Decided 2026-12-10 (owner): a post in a channel where the store bot is an admin.
  channel_post: z
    .object({
      message_id: z.number().int(),
      text: z.string().max(4096).optional(),
      caption: z.string().max(1024).optional(),
      chat: z.object({
        id: z.number().int(),
        type: z.string(),
        title: z.string().max(256).optional(),
      }),
    })
    .optional(),
  // Decided 2026-12-03: Confirm and Cancel under an order typed in a group.
  callback_query: z
    .object({
      id: z.string().max(64),
      data: z.string().max(64).optional(),
      from: z.object({ id: z.number().int() }),
      message: z
        .object({ message_id: z.number().int(), chat: z.object({ id: z.number().int() }) })
        .optional(),
    })
    .optional(),
});

@Controller()
export class TelegramController {
  constructor(private readonly telegram: TelegramService) {}

  /** Whether this account receives notifications in Telegram. */
  @Get('me/telegram')
  status(@CurrentUser() user: AuthUser) {
    return this.telegram.status(user);
  }

  /** A one-time link that opens the bot and connects this account (valid 15 minutes). */
  @Post('me/telegram/link')
  link(@CurrentUser() user: AuthUser) {
    return this.telegram.createLink(user);
  }

  @Delete('me/telegram')
  @HttpCode(204)
  async disconnect(@CurrentUser() user: AuthUser): Promise<void> {
    await this.telegram.disconnect(user);
  }

  /**
   * Decided 2026-12-10 (Shokhzod): the store bot (@Haydar_store_bot) for store, distributor and
   * client notices. The same three calls as the bakery bot's; a person can be on both.
   */
  @Get('me/telegram/store')
  storeStatus(@CurrentUser() user: AuthUser) {
    return this.telegram.status(user, 'store');
  }

  @Post('me/telegram/store/link')
  storeLink(@CurrentUser() user: AuthUser) {
    return this.telegram.createLink(user, 'store');
  }

  @Delete('me/telegram/store')
  @HttpCode(204)
  async storeDisconnect(@CurrentUser() user: AuthUser): Promise<void> {
    await this.telegram.disconnect(user, 'store');
  }

  /**
   * Updates pushed by Telegram. Checked against the secret header, never a user token; the body
   * is Telegram's own format; only the fields above are read.
   */
  @Public()
  @Post('telegram/webhook')
  @HttpCode(200)
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @ZodBody(updateSchema) update: z.infer<typeof updateSchema>,
  ): Promise<{ ok: true }> {
    this.telegram.verifyWebhook(secret);
    await this.telegram.handleUpdate(update);
    return { ok: true };
  }

  /** Updates pushed to the store bot: its own secret; only private messages are read. */
  @Public()
  @Post('telegram/store-webhook')
  @HttpCode(200)
  async storeWebhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @ZodBody(updateSchema) update: z.infer<typeof updateSchema>,
  ): Promise<{ ok: true }> {
    this.telegram.verifyWebhook(secret, 'store');
    await this.telegram.handleUpdate(
      { update_id: update.update_id, message: update.message, channel_post: update.channel_post },
      'store',
    );
    return { ok: true };
  }
}

/**
 * Mini App Telegram routes. Sign-in is public and rate-limited; linking requires a signed-in
 * session and uses the same rate limit.
 */
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class TelegramAuthController {
  constructor(private readonly telegramAuth: TelegramAuthService) {}

  @Public()
  @Post('telegram')
  @HttpCode(200)
  login(@ZodBody(telegramLoginSchema) body: TelegramLoginInput) {
    return this.telegramAuth.login(body.initData);
  }

  @Post('telegram/link')
  @HttpCode(200)
  link(@CurrentUser() user: AuthUser, @ZodBody(telegramLoginSchema) body: TelegramLoginInput) {
    return this.telegramAuth.link(user, body.initData);
  }
}
