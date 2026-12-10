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
  type CreateGroupInput,
  createGroupSchema,
  type CreatePromotionInput,
  createPromotionSchema,
  type GroupStoresInput,
  groupStoresSchema,
  type PromotionAddedInput,
  promotionAddedSchema,
  type SetStoreGroupInput,
  setStoreGroupSchema,
  type UpdateGroupInput,
  updateGroupSchema,
  type UpdatePromotionInput,
  updatePromotionSchema,
} from './promotions.schemas';
import { PromotionsService } from './promotions.service';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-10 (owner, PRM-1 to PRM-7): store groups and promotions (seller admins). */
@Controller('market')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get('store-groups')
  @RequireOrg('market.tiers.manage')
  groups(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.promotions.listGroups(user, org);
  }

  @Post('store-groups')
  @RequireOrg('market.tiers.manage')
  createGroup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createGroupSchema) body: CreateGroupInput,
  ) {
    return this.promotions.createGroup(user, org, body);
  }

  /** PRM-7 (AI): a group by name, made when new, with exactly these stores. */
  @Put('store-groups/by-name')
  @RequireOrg('market.tiers.manage')
  setByName(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(setStoreGroupSchema) body: SetStoreGroupInput,
  ) {
    return this.promotions.setStoreGroup(user, org, body);
  }

  @Patch('store-groups/:id')
  @RequireOrg('market.tiers.manage')
  updateGroup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(updateGroupSchema) body: UpdateGroupInput,
  ) {
    return this.promotions.updateGroup(user, org, id, body);
  }

  @Put('store-groups/:id/stores')
  @RequireOrg('market.tiers.manage')
  setStores(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(groupStoresSchema) body: GroupStoresInput,
  ) {
    return this.promotions.setGroupStores(user, org, id, body);
  }

  @Get('promotions')
  @RequireOrg('market.tiers.manage')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.promotions.list(user, org);
  }

  @Post('promotions')
  @RequireOrg('market.tiers.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createPromotionSchema) body: CreatePromotionInput,
  ) {
    return this.promotions.create(user, org, body);
  }

  @Patch('promotions/:id')
  @RequireOrg('market.tiers.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updatePromotionSchema) body: UpdatePromotionInput,
  ) {
    return this.promotions.update(user, org, id, version, body);
  }

  @Post('promotions/:id/end')
  @HttpCode(200)
  @RequireOrg('market.tiers.manage')
  end(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.promotions.end(user, org, id);
  }

  /** PRM-6: the store added a promoted product from the Promoted row. */
  @Post('suppliers/:supplierId/promotions/:id/added')
  @HttpCode(200)
  @RequireOrg('orders.place')
  added(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('supplierId', uuid) supplierId: string,
    @Param('id', uuid) id: string,
    @ZodBody(promotionAddedSchema) body: PromotionAddedInput,
  ) {
    return this.promotions.added(user, org, supplierId, id, body);
  }
}
