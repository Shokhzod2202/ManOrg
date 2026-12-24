import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { TelegramGroupsService } from './telegram-groups.service';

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
  ) {
    return this.groups.createSupplierCode(user, org, id);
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
