import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  type RawBodyRequest,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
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
  type BankSmsHistoryQuery,
  bankSmsHistoryQuerySchema,
  bankSmsSettingsSchema,
  type BankSmsSettingsInput,
} from './bank-sms.schemas';
import { BankSmsService } from './bank-sms.service';

/**
 * Decided 2026-12-11: the store turns on bank-transfer auto-confirm, and the owner's phone posts
 * deposit messages to the public webhook. The webhook checks the secret itself; it is not a
 * signed-in route.
 */
@Controller()
export class BankSmsController {
  constructor(private readonly bankSms: BankSmsService) {}

  @Get('checkout/bank-sms')
  @RequireOrg('checkout.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.bankSms.get(user, org);
  }

  @Put('checkout/bank-sms')
  @RequireOrg('checkout.manage')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(bankSmsSettingsSchema) body: BankSmsSettingsInput,
  ) {
    return this.bankSms.save(user, org, body);
  }

  /** Decided 2026-12-13 (owner, issue #51): More → Transfer History, one Seoul day of deposits. */
  @Get('checkout/bank-sms/history')
  @RequireOrg('checkout.manage')
  history(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(bankSmsHistoryQuerySchema) q: BankSmsHistoryQuery,
  ) {
    return this.bankSms.history(user, org, q);
  }

  @Post('checkout/bank-sms/regenerate')
  @RequireOrg('checkout.manage')
  regenerate(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.bankSms.regenerate(user, org);
  }

  /** Deposit SMS or a bank-app notification, forwarded as text or JSON. */
  @Public()
  @Post('bank-sms/:organizationId')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  ingest(
    @Param('organizationId', new ParseUUIDPipe()) organizationId: string,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const body = req.body;
    const raw =
      req.rawBody ??
      (Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : ''));
    const queryToken = req.query.token;
    return this.bankSms.ingest({
      organizationId,
      raw,
      contentType: req.header('content-type') ?? '',
      authorization: req.header('authorization'),
      tokenHeader: req.header('x-bank-sms-token'),
      signature: req.header('x-bank-sms-signature'),
      queryToken: typeof queryToken === 'string' ? queryToken : undefined,
      ip: req.ip ?? 'unknown',
    });
  }
}
