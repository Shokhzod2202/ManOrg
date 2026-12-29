import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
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
  confirmBalanceSchema,
  decideAccessSchema,
  linkSharedItemSchema,
  offerAccessSchema,
  type ProposeBalanceInput,
  proposeBalanceSchema,
  type UpdateSharedItemInput,
  updateSharedItemSchema,
} from './supplier-access.schemas';
import { SupplierAccessService } from './supplier-access.service';
import { SupplierBalanceService } from './supplier-balance.service';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-29 (owner, issue 167): the store's side of giving the real supplier access. */
@Controller('market/custom-suppliers/:id/access')
export class SupplierAccessController {
  constructor(private readonly access: SupplierAccessService) {}

  @Get()
  @RequireOrg('market.customSuppliers.manage')
  current(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.access.current(user, org, id);
  }

  @Post()
  @RequireOrg('market.supplierAccess.give')
  offer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(offerAccessSchema) body: { organizationId: string },
  ) {
    return this.access.offer(user, org, id, body.organizationId);
  }

  @Post('end')
  @HttpCode(200)
  @RequireOrg('market.supplierAccess.give')
  end(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.access.endByStore(user, org, id);
  }
}

/** What is owed, confirmed by both sides: the store's side. Money, so admins only. */
@Controller('market/custom-suppliers/:id/balance')
export class SupplierBalanceController {
  constructor(private readonly balance: SupplierBalanceService) {}

  @Get()
  @RequireOrg('market.supplierAccess.give')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.balance.forStore(user, org, id);
  }

  @Post()
  @RequireOrg('market.supplierAccess.give')
  propose(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(proposeBalanceSchema) body: ProposeBalanceInput,
  ) {
    return this.balance.proposeByStore(user, org, id, body);
  }

  @Post('confirm')
  @HttpCode(200)
  @RequireOrg('market.supplierAccess.give')
  confirm(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(confirmBalanceSchema) body: { id: string },
  ) {
    return this.balance.confirmByStore(user, org, id, body.id);
  }
}

/** The supplier's side: the lists stores shared with it. */
@Controller('market/shared-lists')
export class SharedListsController {
  constructor(
    private readonly access: SupplierAccessService,
    private readonly balance: SupplierBalanceService,
  ) {}

  @Get(':id/balance')
  @RequireOrg('market.sharedLists.manage')
  getBalance(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.balance.forSupplier(user, org, id);
  }

  @Post(':id/balance')
  @RequireOrg('market.sharedLists.manage')
  proposeBalance(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(proposeBalanceSchema) body: ProposeBalanceInput,
  ) {
    return this.balance.proposeBySupplier(user, org, id, body);
  }

  @Post(':id/balance/confirm')
  @HttpCode(200)
  @RequireOrg('market.sharedLists.manage')
  confirmBalance(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(confirmBalanceSchema) body: { id: string },
  ) {
    return this.balance.confirmBySupplier(user, org, id, body.id);
  }

  @Get()
  @RequireOrg('market.sharedLists.manage')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.access.list(user, org);
  }

  @Get(':id')
  @RequireOrg('market.sharedLists.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.access.get(user, org, id);
  }

  @Post(':id/decide')
  @HttpCode(200)
  @RequireOrg('market.sharedLists.manage')
  decide(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(decideAccessSchema) body: { accept: boolean },
  ) {
    return this.access.decide(user, org, id, body.accept);
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequireOrg('market.sharedLists.manage')
  end(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.access.endBySupplier(user, org, id);
  }

  @Patch(':id/items/:itemId')
  @RequireOrg('market.sharedLists.manage')
  updateItem(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateSharedItemSchema) body: UpdateSharedItemInput,
  ) {
    return this.access.updateItem(user, org, id, itemId, version, body);
  }

  @Put(':id/items/:itemId/product')
  @RequireOrg('market.sharedLists.manage')
  link(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
    @ZodBody(linkSharedItemSchema) body: { productId: string | null },
  ) {
    return this.access.linkItem(user, org, id, itemId, body.productId);
  }

  @Post(':id/items/:itemId/product')
  @RequireOrg('market.sharedLists.manage')
  addAsNew(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
  ) {
    return this.access.addAsNew(user, org, id, itemId);
  }
}
