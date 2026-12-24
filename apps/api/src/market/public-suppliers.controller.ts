import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodQuery } from '../common/zod';
import { PublicSuppliersService } from './public-suppliers.service';

const searchSchema = z.strictObject({ q: z.string().trim().min(2).max(80) });

/** Decided 2026-12-22 (owner): find another store's public Manual supplier and add a copy. */
@Controller('market/public-suppliers')
export class PublicSuppliersController {
  constructor(private readonly suppliers: PublicSuppliersService) {}

  @Get()
  @RequireOrg('market.customSuppliers.manage')
  search(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(searchSchema) query: z.infer<typeof searchSchema>,
  ) {
    return this.suppliers.search(user, org, query.q);
  }

  @Post(':id/add')
  @HttpCode(201)
  @RequireOrg('market.customSuppliers.manage')
  add(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.suppliers.add(user, org, id);
  }
}
