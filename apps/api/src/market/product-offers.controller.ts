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
@Controller('market/products')
export class ProductOffersController {
  constructor(private readonly offers: ProductOffersService) {}

  /** Who sells this item, at the store's price; people who place orders only. */
  @Get(':id/offers')
  @RequireOrg('orders.place')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.offers.offers(user, org, id);
  }
}
