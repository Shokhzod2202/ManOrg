import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { TelegramGroupsService } from './telegram-groups.service';

const codeSchema = z.strictObject({
  /** The contractor whose orders the group takes; empty for delivery posts of every contractor. */
  contractorId: z.uuid().nullable().default(null),
});

const updateSchema = z.strictObject({
  version: z.number().int().min(1),
  deliveryEvents: z
    .array(
      z.enum([
        'delivery.completed',
        'delivery.confirmed',
        'delivery.change_requested',
        'delivery.change_approved',
        'delivery.change_rejected',
      ]),
    )
    .max(5),
});

/** Decided 2026-12-03: Telegram groups and topics for contractor orders and delivery posts. */
@Controller()
export class TelegramGroupsController {
  constructor(private readonly groups: TelegramGroupsService) {}

  @Get('telegram-groups')
  @RequireOrg('telegramGroups.manage')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.groups.list(user, org);
  }

  /** A one-time code (one hour) to send as /connect in the group or topic. */
  @Post('telegram-groups/codes')
  @RequireOrg('telegramGroups.manage')
  code(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(codeSchema) body: z.infer<typeof codeSchema>,
  ) {
    return this.groups.createCode(user, org, body.contractorId);
  }

  /** Decided 2026-12-10 (owner): which delivery events this chat gets. */
  @Patch('telegram-groups/:id')
  @RequireOrg('telegramGroups.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(updateSchema) body: z.infer<typeof updateSchema>,
  ) {
    return this.groups.updateLink(user, org, id, body);
  }

  @Delete('telegram-groups/:id')
  @HttpCode(204)
  @RequireOrg('telegramGroups.manage')
  async disconnect(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<void> {
    await this.groups.disconnect(user, org, id);
  }
}
