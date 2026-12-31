import { Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { StoreCreditService } from './store-credit.service';

const creditSchema = z.strictObject({
  /** Whole won; null takes the limit off. */
  limit: z.number().int().min(0).max(1_000_000_000).nullable(),
  block: z.boolean(),
});

/** Decided 2026-12-30: a distributor's credit limit per store. */
@Controller('market')
export class StoreCreditController {
  constructor(private readonly credit: StoreCreditService) {}

  @Get('customers/:linkId/credit')
  @RequireOrg('market.tiers.manage')
  forCustomer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
  ) {
    return this.credit.forCustomer(user, org, linkId);
  }

  @Get('customers/:linkId/credit/suggestion')
  @RequireOrg('market.tiers.manage')
  suggestion(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
  ) {
    return this.credit.suggestion(user, org, linkId);
  }

  @Put('customers/:linkId/credit')
  @RequireOrg('market.tiers.manage')
  setForCustomer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
    @ZodBody(creditSchema) body: z.infer<typeof creditSchema>,
  ) {
    return this.credit.setForCustomer(user, org, linkId, body);
  }

  @Get('suppliers/:id/credit')
  @RequireOrg('finance.view')
  forSupplier(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.credit.forSupplier(user, org, id);
  }
}
