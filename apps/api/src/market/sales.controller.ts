import { Controller, Get } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { type SalesReportQuery, salesReportQuery } from './sales.schemas';
import { SalesService } from './sales.service';

/** Decided 2026-12-09 (owner): what a store sold, in money, for its Today page. */
@Controller('market/sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get('report')
  @RequireOrg('market.sales.read')
  report(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(salesReportQuery) q: SalesReportQuery,
  ) {
    return this.sales.report(user, org, q);
  }
}
