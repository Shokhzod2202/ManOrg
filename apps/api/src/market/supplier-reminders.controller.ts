import { Controller, Get, Param, ParseEnumPipe, ParseUUIDPipe, Put } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import {
  type SaveSupplierRemindersInput,
  saveSupplierRemindersSchema,
  type SupplierKind,
} from './supplier-reminders.schemas';
import { SupplierRemindersService } from './supplier-reminders.service';

const uuid = new ParseUUIDPipe();
const kind = new ParseEnumPipe({ manual: 'manual', connected: 'connected' });

/** Decided 2026-12-29 (owner, issue 167): the store's own reminders about one supplier. */
@Controller('market/supplier-reminders')
export class SupplierRemindersController {
  constructor(private readonly reminders: SupplierRemindersService) {}

  @Get(':kind/:supplierId')
  @RequireOrg('market.supplierReminders.manage')
  get(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('kind', kind) k: SupplierKind,
    @Param('supplierId', uuid) supplierId: string,
  ) {
    return this.reminders.get(user, org, k, supplierId);
  }

  @Put(':kind/:supplierId')
  @RequireOrg('market.supplierReminders.manage')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('kind', kind) k: SupplierKind,
    @Param('supplierId', uuid) supplierId: string,
    @ZodBody(saveSupplierRemindersSchema) body: SaveSupplierRemindersInput,
  ) {
    return this.reminders.save(user, org, k, supplierId, body);
  }
}
