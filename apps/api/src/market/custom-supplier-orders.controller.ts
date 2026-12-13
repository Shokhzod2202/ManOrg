import { Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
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
  type PlaceCustomOrderInput,
  placeCustomOrderSchema,
  type UpdateCustomOrderInput,
  updateCustomOrderSchema,
} from './custom-supplier-orders.schemas';
import { CustomSupplierOrdersService } from './custom-supplier-orders.service';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-13 (owner): orders a store places with its own custom suppliers. */
@Controller('market')
export class CustomSupplierOrdersController {
  constructor(private readonly orders: CustomSupplierOrdersService) {}

  @Get('custom-suppliers/:id/orders')
  @RequireOrg('market.customSuppliers.manage')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.orders.list(user, org, id);
  }

  @Post('custom-suppliers/:id/orders')
  @RequireOrg('market.customSuppliers.manage')
  place(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(placeCustomOrderSchema) body: PlaceCustomOrderInput,
  ) {
    return this.orders.place(user, org, id, body);
  }

  @Get('custom-supplier-orders/:orderId')
  @RequireOrg('market.customSuppliers.manage')
  get(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('orderId', uuid) orderId: string,
  ) {
    return this.orders.get(user, org, orderId);
  }

  @Patch('custom-supplier-orders/:orderId')
  @RequireOrg('market.customSuppliers.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('orderId', uuid) orderId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomOrderSchema) body: UpdateCustomOrderInput,
  ) {
    return this.orders.update(user, org, orderId, version, body);
  }
}
