import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { IfMatchVersion } from '../common/if-match';
import { RequestKey } from '../common/once';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { type z } from 'zod';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type AdjustInput,
  adjustSchema,
  type CountInput,
  countSchema,
  type CountsQuery,
  countsQuerySchema,
  type ExpiringQuery,
  expiringQuerySchema,
  locationSchema,
  type LotExpiryInput,
  lotExpirySchema,
  type MovementsQuery,
  movementsQuerySchema,
  type ReceiveDeliveryInput,
  receiveDeliverySchema,
  type TakeOutDeliveryInput,
  takeOutDeliverySchema,
  type ReceiveInput,
  receiveSchema,
  reviewCountSchema,
  type StockOutInput,
  stockOutSchema,
  type StockQuery,
  stockQuerySchema,
  stockSettingsSchema,
  type StockSettingsInput,
  type SupplierAutoStockInInput,
  supplierAutoStockInSchema,
  updateLocationSchema,
  type PosProductsInput,
  posProductsSchema,
  unregisteredQuerySchema,
} from './inventory.schemas';
import { InventoryService } from './inventory.service';
import { PosProductsService } from './pos-products.service';
import {
  type StockHistoryQuery,
  stockHistoryQuery,
  type StockStatusQuery,
  stockStatusQuery,
} from './sales.schemas';
import { StockHistoryService } from './stock-history.service';
import { StockStatusService } from './stock-status.service';

/** Store platform M3: inventory for stores and distributors. */
@Controller('market/stock')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly pos: PosProductsService,
    private readonly stockStatus: StockStatusService,
    private readonly stockHistory: StockHistoryService,
  ) {}

  /** Decided 2026-12-10 (owner): what the stock is worth, what is running out, what to order. */
  @Get('status')
  @RequireOrg('market.stock.read')
  status(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(stockStatusQuery) q: StockStatusQuery,
  ) {
    return this.stockStatus.status(user, org, q);
  }

  /** Owner, 2027-01-01 (Stock Statistics): what was in stock, came in and went out, by day. */
  @Get('history')
  @RequireOrg('market.stock.read')
  history(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(stockHistoryQuery) q: StockHistoryQuery,
  ) {
    return this.stockHistory.history(user, org, q);
  }

  @Get()
  @RequireOrg('market.stock.read')
  stock(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(stockQuerySchema) q: StockQuery,
  ) {
    return this.inventory.stock(user, org, q);
  }

  @Get('locations')
  @RequireOrg('market.stock.read')
  locations(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.inventory.locations(user, org);
  }

  @Post('locations')
  @RequireOrg('market.stock.settings')
  createLocation(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(locationSchema) body: { name: string },
  ) {
    return this.inventory.createLocation(user, org, body.name);
  }

  @Patch('locations/:id')
  @RequireOrg('market.stock.settings')
  updateLocation(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateLocationSchema) body: { name?: string; archived?: boolean },
  ) {
    return this.inventory.updateLocation(user, org, id, version, body);
  }

  @Post('receive')
  @HttpCode(200)
  @RequireOrg('market.stock.move')
  receive(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(receiveSchema) body: ReceiveInput,
    @RequestKey() key: string | undefined,
  ) {
    return this.inventory.receive(user, org, body, key);
  }

  /** Decided 2026-12-09 (owner): how each delivered product matches this store's items. */
  @Get('receive-delivery/:deliveryId')
  @RequireOrg('market.stock.move')
  previewDelivery(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('deliveryId', new ParseUUIDPipe()) deliveryId: string,
  ) {
    return this.inventory.previewDelivery(user, org, deliveryId);
  }

  @Post('receive-delivery/:deliveryId')
  @HttpCode(200)
  @RequireOrg('market.stock.move')
  receiveDelivery(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('deliveryId', new ParseUUIDPipe()) deliveryId: string,
    @ZodBody(receiveDeliverySchema) body: ReceiveDeliveryInput,
  ) {
    return this.inventory.receiveDelivery(user, org, deliveryId, body);
  }

  /** Decided 2026-12-10 (owner): take a delivery's items out again after asking to correct it. */
  @Post('receive-delivery/:deliveryId/take-out')
  @HttpCode(200)
  @RequireOrg('market.stock.move')
  takeOutDelivery(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('deliveryId', new ParseUUIDPipe()) deliveryId: string,
    @ZodBody(takeOutDeliverySchema) body: TakeOutDeliveryInput,
  ) {
    return this.inventory.takeOutDelivery(user, org, deliveryId, body);
  }

  @Post('out')
  @HttpCode(200)
  @RequireOrg('market.stock.move')
  stockOut(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(stockOutSchema) body: StockOutInput,
    @RequestKey() key: string | undefined,
  ) {
    return this.inventory.stockOut(user, org, body, key);
  }

  @Post('adjust')
  @HttpCode(200)
  @RequireOrg('market.stock.adjust')
  adjust(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(adjustSchema) body: AdjustInput,
  ) {
    return this.inventory.adjust(user, org, body);
  }

  @Post('count')
  @HttpCode(200)
  @RequireOrg('market.stock.move')
  count(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(countSchema) body: CountInput,
    @RequestKey() key: string | undefined,
  ) {
    return this.inventory.count(user, org, body, key);
  }

  @Get('counts')
  @RequireOrg('market.stock.read')
  counts(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(countsQuerySchema) q: CountsQuery,
  ) {
    return this.inventory.counts(user, org, q);
  }

  @Post('counts/:id/review')
  @HttpCode(200)
  @RequireOrg('market.stock.adjust')
  reviewCount(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(reviewCountSchema) body: z.infer<typeof reviewCountSchema>,
  ) {
    return this.inventory.reviewCount(user, org, id, body);
  }

  @Get('movements')
  @RequireOrg('market.stock.read')
  movements(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(movementsQuerySchema) q: MovementsQuery,
  ) {
    return this.inventory.movements(user, org, q);
  }

  @Get('expiring')
  @RequireOrg('market.stock.read')
  expiring(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(expiringQuerySchema) q: ExpiringQuery,
  ) {
    return this.inventory.expiring(user, org, q);
  }

  /** Decided 2026-12-19 (owner): fix a batch's mistaken expiry date; audited. */
  @Put('lots/:id/expiry')
  @RequireOrg('market.stock.move')
  setLotExpiry(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(lotExpirySchema) body: LotExpiryInput,
  ) {
    return this.inventory.setLotExpiry(user, org, id, body);
  }

  @Get('settings')
  @RequireOrg('market.stock.read')
  settings(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.inventory.settings(user, org);
  }

  @Put('settings')
  @RequireOrg('market.stock.settings')
  updateSettings(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(stockSettingsSchema) body: StockSettingsInput,
  ) {
    return this.inventory.updateSettings(user, org, body);
  }

  /** Decided 2026-12-30 (owner, issue 209): the POS sync says which products the POS has. */
  @Put('pos-products')
  @RequireOrg('market.products.manage')
  reportPosProducts(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(posProductsSchema) body: PosProductsInput,
  ) {
    return this.pos.report(user, org, body);
  }

  /** What came from suppliers and is not registered in the POS (issue 209). */
  @Get('unregistered')
  @RequireOrg('market.stock.read')
  unregistered(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(unregisteredQuerySchema) query: { days: number },
  ) {
    return this.pos.unregistered(user, org, query.days);
  }

  /** Decided 2026-12-13 (owner, #53): Auto Stock In for one supplier; store admins only. */
  @Put('suppliers/:supplierId/auto-stock-in')
  @RequireOrg('market.stock.settings')
  setSupplierAutoStockIn(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('supplierId', new ParseUUIDPipe()) supplierId: string,
    @ZodBody(supplierAutoStockInSchema) body: SupplierAutoStockInInput,
  ) {
    return this.inventory.setSupplierAutoStockIn(user, org, supplierId, body.on);
  }
}
