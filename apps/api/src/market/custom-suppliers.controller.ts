import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import {
  type AddCustomItemInput,
  addCustomItemSchema,
  type CreateCustomSupplierInput,
  createCustomSupplierSchema,
  type MergeCustomSupplierInput,
  mergeCustomSupplierSchema,
  type UpdateCustomItemInput,
  updateCustomItemSchema,
  type UpdateCustomSupplierInput,
  updateCustomSupplierSchema,
} from './custom-suppliers.schemas';
import { CustomSuppliersService } from './custom-suppliers.service';

const uuid = new ParseUUIDPipe();

/**
 * Decided 2026-12-13 (owner): a store's own private suppliers (no Haydar account) and the items
 * it buys from each.
 */
@Controller('market/custom-suppliers')
export class CustomSuppliersController {
  constructor(private readonly suppliers: CustomSuppliersService) {}

  @Get()
  @RequireOrg('market.customSuppliers.manage')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.suppliers.list(user, org);
  }

  @Post()
  @RequireOrg('market.customSuppliers.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createCustomSupplierSchema) body: CreateCustomSupplierInput,
  ) {
    return this.suppliers.create(user, org, body);
  }

  @Get(':id')
  @RequireOrg('market.customSuppliers.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.suppliers.get(user, org, id);
  }

  @Patch(':id')
  @RequireOrg('market.customSuppliers.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomSupplierSchema) body: UpdateCustomSupplierInput,
  ) {
    return this.suppliers.update(user, org, id, version, body);
  }

  @Post(':id/merge')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  merge(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(mergeCustomSupplierSchema) body: MergeCustomSupplierInput,
  ) {
    return this.suppliers.merge(user, org, id, version, body);
  }

  @Post(':id/items')
  @RequireOrg('market.customSuppliers.manage')
  addItem(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(addCustomItemSchema) body: AddCustomItemInput,
  ) {
    return this.suppliers.addItem(user, org, id, body);
  }

  @Patch(':id/items/:itemId')
  @RequireOrg('market.customSuppliers.manage')
  updateItem(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomItemSchema) body: UpdateCustomItemInput,
  ) {
    return this.suppliers.updateItem(user, org, id, itemId, version, body);
  }
}
