import { Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { CatalogPostsService } from './catalog-posts.service';

const scheduleSchema = z.strictObject({
  version: z.number().int().min(0),
  enabled: z.boolean(),
  linkIds: z.array(z.uuid()).max(20),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'),
});
const postSchema = z.strictObject({
  linkIds: z.array(z.uuid()).min(1).max(20).nullable().default(null),
});

/** Decided 2026-12-10 (owner): the catalog posted to Telegram groups and channels. */
@Controller('telegram-groups/catalog-schedule')
export class CatalogPostsController {
  constructor(private readonly posts: CatalogPostsService) {}

  @Get()
  @RequireOrg('telegramGroups.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.posts.get(user, org);
  }

  @Put()
  @RequireOrg('telegramGroups.manage')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(scheduleSchema) body: z.infer<typeof scheduleSchema>,
  ) {
    return this.posts.save(user, org, body);
  }

  @Post('post-now')
  @HttpCode(200)
  @RequireOrg('telegramGroups.manage')
  postNow(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(postSchema) body: z.infer<typeof postSchema>,
  ) {
    return this.posts.postNow(user, org, body.linkIds);
  }
}
