import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ProductOffersService } from './product-offers.service';

/** Decided 2026-12-17 (owner): order an item from the Scan screen, from each supplier selling it. */
@Controller('market')
export class ProductOffersController {
  constructor(private readonly offers: ProductOffersService) {}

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
}
