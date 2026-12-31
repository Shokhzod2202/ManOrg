import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { PosImportService } from './pos-import.service';
import {
  type PosCheckInput,
  posCheckSchema,
  type RedateSalesInput,
  redateSalesSchema,
  type SaleEntriesQuery,
  saleEntriesQuery,
  type SalesBreakdownQuery,
  salesBreakdownQuery,
  type SalesReportQuery,
  salesReportQuery,
} from './sales.schemas';
import { SalesService } from './sales.service';
import { SlowSellersService } from './slow-sellers.service';

/** Decided 2026-12-09 (owner): what a store sold, in money, for its Today page. */
@Controller('market/sales')
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly slow: SlowSellersService,
    private readonly pos: PosImportService,
  ) {}

  @Get('report')
  @RequireOrg('market.sales.read')
  report(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(salesReportQuery) q: SalesReportQuery,
  ) {
    return this.sales.report(user, org, q);
  }

  /** Decided 2026-12-10 (owner): sales by hour, day, month or product over a range. */
  @Get('breakdown')
  @RequireOrg('market.sales.read')
  breakdown(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(salesBreakdownQuery) q: SalesBreakdownQuery,
  ) {
    return this.sales.breakdown(user, org, q);
  }

  /** Decided 2026-12-30: what stands on the shelf and hardly sells, with the money in it. */
  @Get('slow')
  @RequireOrg('market.sales.read')
  slowSellers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.slow.list(user, org);
  }

  /** What was recorded on a day, one entry per stock-out or import (to find misdated sales). */
  @Get('entries')
  @RequireOrg('market.sales.read')
  entries(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(saleEntriesQuery) q: SaleEntriesQuery,
  ) {
    return this.sales.entries(user, org, q);
  }

  /** Decided 2026-12-30: looks at a kiosk's sales file before it is recorded; changes nothing. */
  @Post('pos-check')
  @HttpCode(200)
  @RequireOrg('market.stock.adjust')
  posCheck(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(posCheckSchema) body: PosCheckInput,
  ) {
    return this.pos.check(user, org, body);
  }

  /** Moves sales to the time they really happened; admins only, audited. */
  @Post('redate')
  @HttpCode(200)
  @RequireOrg('market.stock.adjust')
  redate(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(redateSalesSchema) body: RedateSalesInput,
  ) {
    return this.sales.redate(user, org, body);
  }
}
