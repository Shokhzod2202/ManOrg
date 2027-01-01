import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodQuery } from '../common/zod';
import {
  type ComparisonQuery,
  comparisonQuery,
  PriceComparisonService,
} from './price-comparison.service';
import { ProductOffersService } from './product-offers.service';

/** Decided 2026-12-17 (owner): order an item from the Scan screen, from each supplier selling it. */
@Controller('market')
export class ProductOffersController {
  constructor(
    private readonly offers: ProductOffersService,
    private readonly comparison: PriceComparisonService,
  ) {}

  /** Who sells this item, at the store's price; people who place orders only. */
  @Get('products/:id/offers')
  @RequireOrg('orders.place')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.offers.offers(user, org, id);
  }

  /** The same for a barcode only a Manual supplier's list has (issue 209). */
  @Get('barcodes/:code/offers')
  @RequireOrg('orders.place')
  byCode(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('code') code: string,
  ) {
    return this.offers.offersByCode(user, org, code);
  }

  /** Decided 2027-01-01 (owner): the store's own suppliers' prices side by side. Reads only. */
  @Get('price-comparison')
  @RequireOrg('orders.place')
  compare(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(comparisonQuery) query: ComparisonQuery,
  ) {
    return this.comparison.compare(user, org, query);
  }
}
