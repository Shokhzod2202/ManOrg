import { Controller, Get, Put } from '@nestjs/common';
import { type z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { placeOnShelfSchema, ShelvesService, shelvesSettingSchema } from './shelves.service';

/** Decided 2026-12-30: shelf locations, for shops that turn them on. */
@Controller('market/shelves')
export class ShelvesController {
  constructor(private readonly shelves: ShelvesService) {}

  @Get()
  @RequireOrg('market.stock.read')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.shelves.list(user, org);
  }

  @Put()
  @RequireOrg('market.stock.settings')
  turn(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(shelvesSettingSchema) body: z.infer<typeof shelvesSettingSchema>,
  ) {
    return this.shelves.turn(user, org, body.on);
  }

  @Put('products')
  @RequireOrg('market.stock.move')
  place(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(placeOnShelfSchema) body: z.infer<typeof placeOnShelfSchema>,
  ) {
    return this.shelves.place(user, org, body);
  }
}
