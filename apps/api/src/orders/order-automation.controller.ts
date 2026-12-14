import { Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody } from '../common/zod';
import { MAX_DAYS_BEFORE, MAX_REMINDERS, OrderAutomationService } from './order-automation.service';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.');
const reminderSchema = z.strictObject({
  daysBefore: z.number().int().min(0).max(MAX_DAYS_BEFORE).nullable(),
  time,
});
/** Decided 2026-12-14 (owner): `reminders`; older screens still send one `time`. */
const promptSchema = z
  .strictObject({
    version: z.number().int().min(0),
    enabled: z.boolean(),
    time: time.optional(),
    reminders: z.array(reminderSchema).max(MAX_REMINDERS).optional(),
  })
  .refine((b) => b.time !== undefined || b.reminders !== undefined, {
    message: 'Send reminders.',
    path: ['reminders'],
  });
const autoConfirmSchema = z.strictObject({
  autoConfirm: z.boolean(),
  autoConfirmMax: z.number().int().min(0).max(1_000_000_000).nullable(),
});
const standingSchema = z.strictObject({
  version: z.number().int().min(0),
  enabled: z.boolean(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(100_000),
      }),
    )
    .max(300),
});

/** Decided 2026-12-10 (owner): order prompts, auto-confirm and standing orders. */
@Controller()
export class OrderAutomationController {
  constructor(private readonly automation: OrderAutomationService) {}

  @Get('order-automation')
  @RequireOrg('orders.edit')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.automation.get(user, org);
  }

  @Put('order-automation/prompt')
  @RequireOrg('orders.edit')
  savePrompt(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(promptSchema) body: z.infer<typeof promptSchema>,
  ) {
    return this.automation.savePrompt(user, org, body);
  }

  @Put('order-automation/stores/:id')
  @RequireOrg('orders.edit')
  setAutoConfirm(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(autoConfirmSchema) body: z.infer<typeof autoConfirmSchema>,
  ) {
    return this.automation.setAutoConfirm(user, org, id, body);
  }

  @Get('standing-orders')
  @RequireOrg('orders.place')
  listStanding(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.automation.listStanding(user, org);
  }

  @Put('standing-orders/:supplierId')
  @RequireOrg('orders.place')
  saveStanding(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('supplierId', new ParseUUIDPipe()) supplierId: string,
    @ZodBody(standingSchema) body: z.infer<typeof standingSchema>,
  ) {
    return this.automation.saveStanding(user, org, supplierId, body);
  }
}
