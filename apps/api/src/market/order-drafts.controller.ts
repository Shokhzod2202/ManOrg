import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type CloseDraftInput,
  closeDraftSchema,
  type SaveDraftInput,
  saveDraftSchema,
  suggestedQuery,
} from './order-drafts.schemas';
import { OrderDraftsService } from './order-drafts.service';
import { OrderSuggestionsService } from './order-suggestions.service';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-08 (owner): the truck, orders saved to finish later (one per supplier). */
@Controller('market/order-drafts')
export class OrderDraftsController {
  constructor(
    private readonly drafts: OrderDraftsService,
    private readonly suggestions: OrderSuggestionsService,
  ) {}

  /** Only the caller's own saved orders, so any member may read (an empty list for most). */
  @Get()
  @RequireOrg()
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.drafts.list(user, org);
  }

  /** Decided 2026-12-30: what to order next, by supplier, from what is running out. Reads only. */
  @Get('suggested')
  @RequireOrg('orders.place')
  suggested(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(suggestedQuery) query: { cover: number },
  ) {
    return this.suggestions.suggested(user, org, query.cover);
  }

  /** Saves the order for this supplier; no lines closes it. */
  @Put(':supplierId')
  @RequireOrg('orders.place')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('supplierId', uuid) supplierId: string,
    @ZodBody(saveDraftSchema) body: SaveDraftInput,
  ) {
    return this.drafts.save(user, org, supplierId, body);
  }

  @Post(':id/discard')
  @HttpCode(200)
  @RequireOrg('orders.place')
  discard(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(closeDraftSchema) body: CloseDraftInput,
  ) {
    return this.drafts.discard(user, org, id, body);
  }
}
