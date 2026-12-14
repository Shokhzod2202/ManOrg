import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  Public,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import {
  type CorrectCustomOrderInput,
  correctCustomOrderSchema,
  type PlaceCustomOrderInput,
  placeCustomOrderSchema,
  type ReceiveCustomOrderInput,
  receiveCustomOrderSchema,
  type SupplierOrderInput,
  supplierOrderSchema,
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

  /** The store corrects a Manual supplier's invoice itself; no request to the supplier. */
  @Patch('custom-supplier-orders/:orderId/invoice')
  @RequireOrg('market.customSuppliers.manage')
  correct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('orderId', uuid) orderId: string,
    @IfMatchVersion() version: number,
    @ZodBody(correctCustomOrderSchema) body: CorrectCustomOrderInput,
  ) {
    return this.orders.correct(user, org, orderId, version, body);
  }

  /** The supplier's no-sign-in link for an order, made now if the order has none yet. */
  @Post('custom-supplier-orders/:orderId/share')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  share(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('orderId', uuid) orderId: string,
  ) {
    return this.orders.share(user, org, orderId);
  }

  /** Takes an order into stock when the goods arrive, with cost when priced. */
  @Post('custom-supplier-orders/:orderId/receive')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  receive(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('orderId', uuid) orderId: string,
    @IfMatchVersion() version: number,
    @ZodBody(receiveCustomOrderSchema) body: ReceiveCustomOrderInput,
  ) {
    return this.orders.receive(user, org, orderId, version, body);
  }
}

/**
 * Decided 2026-12-13 (owner): the order link a store sends its own supplier. No account; the
 * token is the only key, and requests are rate-limited per network address.
 */
@Controller('public/custom-orders')
export class CustomSupplierOrderLinkController {
  constructor(private readonly orders: CustomSupplierOrdersService) {}

  @Get(':token')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  view(@Param('token') token: string) {
    return this.orders.publicOrder(token);
  }

  @Patch(':token')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  change(
    @Param('token') token: string,
    @IfMatchVersion() version: number,
    @ZodBody(supplierOrderSchema) body: SupplierOrderInput,
  ) {
    return this.orders.supplierUpdate(token, version, body);
  }
}
