import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { NotificationsService } from './notifications.service';

const listQuery = z.object({ unread: z.enum(['true', 'false']).default('false') });

/** The caller's own inbox, across organizations. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @ZodQuery(listQuery) query: z.infer<typeof listQuery>) {
    return this.notifications.list(user, query.unread === 'true');
  }

  /** Decided 2026-11-30: one tap marks the whole inbox read. */
  @Post('read-all')
  @HttpCode(200)
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user);
  }

  @Post(':id/read')
  @HttpCode(204)
  async markRead(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.notifications.markRead(user, id);
  }

  /** Decided 2026-11-30: a read notice can be marked unread again. */
  @Post(':id/unread')
  @HttpCode(204)
  async markUnread(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.notifications.markUnread(user, id);
  }
}
