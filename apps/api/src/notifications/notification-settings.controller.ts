import { Controller, Get, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { NotificationSettingsService } from './notification-settings.service';

const channels = z.strictObject({ app: z.boolean(), telegram: z.boolean() });
const settingsSchema = z.strictObject({
  version: z.number().int().min(0),
  rules: z.record(
    z
      .string()
      .regex(/^[a-z_]+(\.[a-z_]+)+$/)
      .max(60),
    z.strictObject({
      admin: channels,
      employee: channels,
      people: z.array(z.uuid()).max(50).default([]),
    }),
  ),
});

/** Decided 2026-12-10 (owner): who gets which notification in this organization. */
@Controller('notification-settings')
export class NotificationSettingsController {
  constructor(private readonly settings: NotificationSettingsService) {}

  @Get()
  @RequireOrg('notifications.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.settings.get(user, org);
  }

  @Put()
  @RequireOrg('notifications.manage')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(settingsSchema) body: z.infer<typeof settingsSchema>,
  ) {
    return this.settings.save(user, org, body);
  }
}
