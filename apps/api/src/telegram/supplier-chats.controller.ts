import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { CHAT_LOCALES, TelegramGroupsService } from './telegram-groups.service';

/** `locale`: the language of the chat's messages; without it, the admin's own language. */
const codeSchema = z.strictObject({ locale: z.enum(CHAT_LOCALES).optional() }).default({});
const updateSchema = z.strictObject({
  version: z.number().int().min(1),
  locale: z.enum(CHAT_LOCALES),
});

/**
 * Decided 2026-12-22 (owner): a store connects a Telegram group or topic it shares with one of its
 * Manual suppliers, and its orders for that supplier are posted there by the store bot.
 */
@Controller('market/custom-suppliers/:id/telegram')
export class SupplierChatsController {
  constructor(private readonly groups: TelegramGroupsService) {}

  @Get()
  @RequireOrg('market.customSuppliers.manage')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.groups.supplierChats(user, org, id);
  }

  @Post('codes')
  @RequireOrg('market.customSuppliers.manage')
  code(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(codeSchema) body: z.infer<typeof codeSchema>,
  ) {
    return this.groups.createSupplierCode(user, org, id, body.locale ?? null);
  }

  /** Decided 2026-12-26 (owner): the language of this chat's messages. */
  @Patch(':linkId')
  @RequireOrg('market.customSuppliers.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
    @ZodBody(updateSchema) body: z.infer<typeof updateSchema>,
  ) {
    return this.groups.updateSupplierChat(user, org, id, linkId, body);
  }

  @Post(':linkId/disconnect')
  @HttpCode(204)
  @RequireOrg('market.customSuppliers.manage')
  async disconnect(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
  ): Promise<void> {
    await this.groups.disconnectSupplierChat(user, org, id, linkId);
  }
}
