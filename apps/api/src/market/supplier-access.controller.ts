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
  decideAccessSchema,
  offerAccessSchema,
  type UpdateSharedItemInput,
  updateSharedItemSchema,
} from './supplier-access.schemas';
import { SupplierAccessService } from './supplier-access.service';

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

/** The supplier's side: the lists stores shared with it. */
@Controller('market/shared-lists')
export class SharedListsController {
  constructor(private readonly access: SupplierAccessService) {}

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
}
