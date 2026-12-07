import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  Public,
  RequireOrg,
} from '../common/request-context';
import { JoinLinksService } from './join-links.service';

/** Decided 2026-12-07 (owner): a seller's join link; stores ask to buy through it in one tap. */
@Controller()
export class JoinLinksController {
  constructor(private readonly links: JoinLinksService) {}

  @Get('market/join-link')
  @RequireOrg('market.tiers.manage')
  current(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.current(user, org);
  }

  @Post('market/join-link')
  @RequireOrg('market.tiers.manage')
  create(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.links.create(user, org);
  }

  @Delete('market/join-link')
  @HttpCode(204)
  @RequireOrg('market.tiers.manage')
  async revoke(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    await this.links.revoke(user, org);
  }

  /** What the link shows before connecting: no account needed. */
  @Get('public/store-join/:sellerId/:token')
  @Public()
  preview(@Param('sellerId') sellerId: string, @Param('token') token: string) {
    return this.links.preview(sellerId, token);
  }

  /** The store's admin asks to buy for the store (X-Organization-Id); the seller accepts. */
  @Post('market/join/:sellerId/:token')
  @RequireOrg('market.catalog.browse')
  connect(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('sellerId') sellerId: string,
    @Param('token') token: string,
  ) {
    return this.links.connect(user, org, sellerId, token);
  }
}
