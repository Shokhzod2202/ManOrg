import { Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type CreateExpenseInput,
  createExpenseSchema,
  type CreateManualInput,
  createManualSchema,
  type ListExpensesInput,
  listExpensesSchema,
  type ListManualsInput,
  listManualsSchema,
  type UpdateExpenseInput,
  updateExpenseSchema,
  type UpdateManualInput,
  updateManualSchema,
} from './workplace.schemas';
import { WorkplaceService } from './workplace.service';

/** Store platform M4: operation manuals and expenses. */
@Controller('market')
export class WorkplaceController {
  constructor(private readonly workplace: WorkplaceService) {}

  @Get('manuals')
  @RequireOrg('market.manuals.read')
  listManuals(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listManualsSchema) q: ListManualsInput,
  ) {
    return this.workplace.listManuals(user, org, q);
  }

  @Post('manuals')
  @RequireOrg('market.manuals.manage')
  createManual(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createManualSchema) body: CreateManualInput,
  ) {
    return this.workplace.createManual(user, org, body);
  }

  @Get('manuals/:id')
  @RequireOrg('market.manuals.read')
  getManual(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.workplace.getManual(user, org, id);
  }

  @Patch('manuals/:id')
  @RequireOrg('market.manuals.manage')
  updateManual(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateManualSchema) body: UpdateManualInput,
  ) {
    return this.workplace.updateManual(user, org, id, version, body);
  }

  @Get('expenses')
  @RequireOrg('market.expenses.manage')
  listExpenses(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listExpensesSchema) q: ListExpensesInput,
  ) {
    return this.workplace.listExpenses(user, org, q);
  }

  @Post('expenses')
  @RequireOrg('market.expenses.manage')
  createExpense(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createExpenseSchema) body: CreateExpenseInput,
  ) {
    return this.workplace.createExpense(user, org, body);
  }

  @Patch('expenses/:id')
  @RequireOrg('market.expenses.manage')
  updateExpense(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateExpenseSchema) body: UpdateExpenseInput,
  ) {
    return this.workplace.updateExpense(user, org, id, version, body);
  }

  @Get('subscription')
  @RequireOrg('market.subscription.read')
  subscription(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.workplace.subscription(user, org);
  }
}
