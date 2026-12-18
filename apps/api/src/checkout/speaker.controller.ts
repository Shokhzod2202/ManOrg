import { Controller, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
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
  type SpeakerNoticesInput,
  speakerNoticesSchema,
  type SpeakerTransfersQuery,
  speakerTransfersQuerySchema,
} from './speaker.schemas';
import { SpeakerService } from './speaker.service';

/**
 * Decided 2026-12-18 (owner): the transfer speaker, set up in Handheld checkout → Set up.
 * Admins only (`checkout.manage`).
 */
@Controller('checkout/speaker')
export class SpeakerController {
  constructor(private readonly speaker: SpeakerService) {}

  @Get()
  @RequireOrg('checkout.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.speaker.get(user, org);
  }

  @Post('link')
  @HttpCode(200)
  @RequireOrg('checkout.manage')
  makeLink(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.speaker.makeLink(user, org);
  }

  @Post('link/off')
  @HttpCode(200)
  @RequireOrg('checkout.manage')
  linkOff(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.speaker.linkOff(user, org);
  }

  @Put('notices')
  @RequireOrg('checkout.manage')
  saveNotices(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(speakerNoticesSchema) body: SpeakerNoticesInput,
  ) {
    return this.speaker.saveNotices(user, org, body);
  }
}

/**
 * The speaker page itself: no account, the link is the only key, rate-limited per address. The
 * page asks for new transfers every few seconds, so the limit allows one call a second.
 */
@Controller('public/speaker')
export class SpeakerLinkController {
  constructor(private readonly speaker: SpeakerService) {}

  @Get(':token')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  page(@Param('token') token: string) {
    return this.speaker.page(token);
  }

  @Get(':token/transfers')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  transfers(
    @Param('token') token: string,
    @ZodQuery(speakerTransfersQuerySchema) query: SpeakerTransfersQuery,
  ) {
    return this.speaker.transfers(token, query.after);
  }

  @Put(':token/notices')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  saveNotices(
    @Param('token') token: string,
    @ZodBody(speakerNoticesSchema) body: SpeakerNoticesInput,
  ) {
    return this.speaker.saveNoticesByLink(token, body);
  }
}
