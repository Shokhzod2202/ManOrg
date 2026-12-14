import { Controller, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  Public,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type CatalogLinkSettings,
  catalogLinkSettingsSchema,
  type CatalogOrderInput,
  catalogOrderSchema,
  type PublicCatalogQuery,
  publicCatalogQuery,
} from './catalog-links.schemas';
import { CatalogLinksService } from './catalog-links.service';

/** Decided 2026-12-10 (owner, CAT-1 to CAT-10): a distributor's public catalog link. */
@Controller()
export class CatalogLinksController {
  constructor(private readonly links: CatalogLinksService) {}

  @Get('market/catalog-link')
  @RequireOrg('market.tiers.manage')
  current(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.current(user, org);
  }

  @Post('market/catalog-link')
  @RequireOrg('market.tiers.manage')
  create(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.create(user, org);
  }

  @Patch('market/catalog-link')
  @RequireOrg('market.tiers.manage')
  settings(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(catalogLinkSettingsSchema) body: CatalogLinkSettings,
  ) {
    return this.links.settings(user, org, body);
  }

  /** Keeps the working link, or makes one when there is none (the AI's "on"). */
  @Post('market/catalog-link/on')
  @HttpCode(200)
  @RequireOrg('market.tiers.manage')
  on(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.on(user, org);
  }

  /** Turns the link off; nothing is deleted (a POST, so the AI can do it without delete tools). */
  @Post('market/catalog-link/off')
  @HttpCode(200)
  @RequireOrg('market.tiers.manage')
  off(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.revoke(user, org);
  }

  /** CAT-2, CAT-8: the public page. No account; rate-limited per network address. */
  @Get('public/catalog/:token')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  page(@Param('token') token: string, @ZodQuery(publicCatalogQuery) query: PublicCatalogQuery) {
    return this.links.publicCatalog(token, query);
  }

  /**
   * Decided 2026-12-14 (owner): the short summary the link card is built from. No account, not a
   * view, and a wrong or turned-off link is 404 so the page can show a generic card.
   */
  @Get('public/catalog/:token/card')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  card(@Param('token') token: string) {
    return this.links.card(token);
  }

  /** CAT-5, CAT-6: a store admin orders from the link (X-Organization-Id is the store). */
  @Post('market/catalog/:token/order')
  @HttpCode(200)
  @RequireOrg('orders.place')
  order(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('token') token: string,
    @ZodBody(catalogOrderSchema) body: CatalogOrderInput,
  ) {
    return this.links.order(user, org, token, body);
  }
}
