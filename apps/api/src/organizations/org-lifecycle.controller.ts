import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../common/request-context';
import { ZodBody } from '../common/zod';
import { OrgLifecycleService } from './org-lifecycle.service';

const passwordSchema = z.object({ password: z.string().min(1).max(200) }).strict();

/**
 * Decided 2026-12-11 (owner): every person's organizations, and leaving, deleting (owner, with the
 * password) and restoring (owner, within 30 days). No organization header: these act on the
 * organization in the path, for the signed-in person's own membership.
 */
@Controller()
export class OrgLifecycleController {
  constructor(private readonly lifecycle: OrgLifecycleService) {}

  @Get('me/organizations')
  mine(@CurrentUser() user: AuthUser) {
    return this.lifecycle.mine(user);
  }

  @Post('organizations/:id/leave')
  @HttpCode(200)
  leave(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.lifecycle.leave(user, id);
  }

  @Post('organizations/:id/delete')
  @HttpCode(200)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(passwordSchema) body: z.infer<typeof passwordSchema>,
  ) {
    return this.lifecycle.delete(user, id, body.password);
  }

  @Post('organizations/:id/restore')
  @HttpCode(200)
  restore(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.lifecycle.restore(user, id);
  }
}
