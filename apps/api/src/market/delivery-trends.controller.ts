import { Controller, Get } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodQuery } from '../common/zod';
import {
  type DeliveryTrendsQuery,
  deliveryTrendsQuery,
  DeliveryTrendsService,
} from './delivery-trends.service';

/** Decided 2026-12-30: what a seller delivered by store and by product, against the days before. */
@Controller('market/delivery-trends')
export class DeliveryTrendsController {
  constructor(private readonly trends: DeliveryTrendsService) {}

  @Get()
  @RequireOrg('market.sales.read')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(deliveryTrendsQuery) q: DeliveryTrendsQuery,
  ) {
    return this.trends.trends(user, org, q);
  }
}
