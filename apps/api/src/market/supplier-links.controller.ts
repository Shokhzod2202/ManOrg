import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { type DisconnectSupplierInput, disconnectSupplierSchema } from './supplier-links.schemas';
import { SupplierLinksService } from './supplier-links.service';

/** Decided 2026-12-22 (owner): a store admin disconnects a supplier; old records stay. */
@Controller('market/suppliers')
export class SupplierLinksController {
  constructor(private readonly links: SupplierLinksService) {}

  @Get('disconnected')
  @RequireOrg('market.customSuppliers.manage')
  disconnected(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.disconnected(user, org);
  }

  @Post(':id/disconnect')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  disconnect(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(disconnectSupplierSchema) body: DisconnectSupplierInput,
  ) {
    return this.links.disconnect(user, org, id, body);
  }
}
