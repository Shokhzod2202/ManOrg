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
import { PaymentRequestsService } from './payment-requests.service';

const settingsSchema = z.strictObject({
  contractorId: z.uuid().nullable(),
  version: z.number().int().min(0),
  custom: z.boolean().default(true),
  afterDelivery: z.boolean(),
  reminder: z.enum(['off', 'weekly', 'days_after']),
  weekday: z.number().int().min(0).max(6),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'),
  days: z.number().int().min(1).max(60),
});
const remindSchema = z.strictObject({ contractorId: z.uuid() });

/** Decided 2026-12-10 (owner): a distributor asks stores for payment and reminds them. */
@Controller('payment-requests')
export class PaymentRequestsController {
  constructor(private readonly requests: PaymentRequestsService) {}

  @Get('settings')
  @RequireOrg('payments.review')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.requests.get(user, org);
  }

  @Put('settings')
  @RequireOrg('payments.review')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(settingsSchema) body: z.infer<typeof settingsSchema>,
  ) {
    return this.requests.save(user, org, body);
  }

  @Post('remind')
  @HttpCode(200)
  @RequireOrg('payments.review')
  remind(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(remindSchema) body: z.infer<typeof remindSchema>,
  ) {
    return this.requests.remindNow(user, org, body.contractorId);
  }
}
