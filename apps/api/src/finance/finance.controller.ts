import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type Response } from 'express';
import { type z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  approvePaymentSchema,
  editLoggedPaymentSchema,
  invoiceQuery,
  logPaymentSchema,
  pairQuery,
  paymentsQuery,
  rangeQuery,
  reallocateSchema,
  rejectPaymentSchema,
  reverseSchema,
  scheduleSchema,
  submitPaymentSchema,
  summaryQuery,
} from './finance.schemas';
import { FinanceService, MAX_PROOF_BYTES } from './finance.service';

/** F-001: money for the bakery admin (all contractors) and the contractor admin (its own). */
@Controller()
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('finance/summary')
  @RequireOrg('finance.view')
  summary(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(summaryQuery) q: z.infer<typeof summaryQuery>,
  ) {
    return this.finance.summary(user, org, q);
  }

  /** Decided 2026-12-26: a store's manager reads invoices, without what was paid. */
  @Get('finance/deliveries')
  @RequireOrg('invoices.read')
  deliveries(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(rangeQuery) q: z.infer<typeof rangeQuery>,
  ) {
    return this.finance.deliveries(user, org, q);
  }

  /** Decided 2026-12-08: one delivery's invoice as an A4 PDF download. */
  @Get('finance/deliveries/:id/invoice.pdf')
  @RequireOrg('invoices.read')
  async invoicePdf(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ZodQuery(invoiceQuery) q: z.infer<typeof invoiceQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { fileName, pdf } = await this.finance.invoicePdf(user, org, id, q);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(pdf);
  }

  @Get('finance/history')
  @RequireOrg('finance.view')
  history(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(rangeQuery) q: z.infer<typeof rangeQuery>,
  ) {
    return this.finance.history(user, org, q);
  }

  @Post('payments')
  @RequireOrg('payments.submit')
  @UseInterceptors(FileInterceptor('proof', { limits: { fileSize: MAX_PROOF_BYTES + 1 } }))
  submit(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(submitPaymentSchema) body: z.infer<typeof submitPaymentSchema>,
    @UploadedFile() proof: Express.Multer.File | undefined,
  ) {
    return this.finance.submit(user, org, body, proof);
  }

  @Get('payments')
  @RequireOrg('payments.view')
  payments(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(paymentsQuery) q: z.infer<typeof paymentsQuery>,
  ) {
    return this.finance.listPayments(user, org, q);
  }

  @Post('payments/:id/cancel')
  @HttpCode(200)
  @RequireOrg('payments.submit')
  cancel(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.finance.cancel(user, org, id);
  }

  @Post('payments/:id/approve')
  @HttpCode(200)
  @RequireOrg('payments.review')
  approve(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(approvePaymentSchema) body: z.infer<typeof approvePaymentSchema>,
  ) {
    return this.finance.approve(user, org, id, body);
  }

  @Post('payments/:id/reject')
  @HttpCode(200)
  @RequireOrg('payments.review')
  reject(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(rejectPaymentSchema) body: z.infer<typeof rejectPaymentSchema>,
  ) {
    return this.finance.reject(user, org, id, body.reason);
  }

  @Put('payments/:id/allocations')
  @RequireOrg('payments.review')
  reallocate(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(reallocateSchema) body: z.infer<typeof reallocateSchema>,
  ) {
    return this.finance.reallocate(user, org, id, body);
  }

  @Post('payments/:id/reverse')
  @HttpCode(200)
  @RequireOrg('payments.review')
  reverse(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(reverseSchema) body: z.infer<typeof reverseSchema>,
  ) {
    return this.finance.reverse(user, org, id, body.reason);
  }

  /** PAY-9: the bakery admin logs a payment it received; the contractor admin confirms it. */
  @Post('payments/logged')
  @RequireOrg('payments.log')
  log(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(logPaymentSchema) body: z.infer<typeof logPaymentSchema>,
  ) {
    return this.finance.logPayment(user, org, body);
  }

  /** PAY-10: edit while pending or disputed; it goes (back) to the contractor for confirmation. */
  @Put('payments/:id/logged')
  @RequireOrg('payments.log')
  editLogged(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(editLoggedPaymentSchema) body: z.infer<typeof editLoggedPaymentSchema>,
  ) {
    return this.finance.editLogged(user, org, id, body);
  }

  @Post('payments/:id/withdraw')
  @HttpCode(200)
  @RequireOrg('payments.log')
  withdrawLogged(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.finance.withdrawLogged(user, org, id);
  }

  /** PAY-11: the contractor admin confirms; only then does it change the balance. */
  @Post('payments/:id/confirm')
  @HttpCode(200)
  @RequireOrg('payments.confirm')
  confirm(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.finance.confirm(user, org, id);
  }

  /** PAY-12: the contractor admin says what is wrong with it. */
  @Post('payments/:id/dispute')
  @HttpCode(200)
  @RequireOrg('payments.confirm')
  dispute(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(rejectPaymentSchema) body: z.infer<typeof rejectPaymentSchema>,
  ) {
    return this.finance.dispute(user, org, id, body.reason);
  }

  @Get('settlement-schedules')
  @RequireOrg('settlement.view')
  schedule(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(pairQuery) q: z.infer<typeof pairQuery>,
  ) {
    return this.finance.schedule(user, org, q);
  }

  @Put('contractors/:id/settlement-schedule')
  @RequireOrg('settlement.edit')
  setSchedule(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(scheduleSchema) body: z.infer<typeof scheduleSchema>,
  ) {
    return this.finance.setSchedule(user, org, id, body);
  }

  @Get('settlement-reports/:periodId')
  @RequireOrg('settlement.view')
  report(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('periodId', new ParseUUIDPipe()) id: string,
  ) {
    return this.finance.report(user, org, id);
  }

  @Post('settlement-reports/:periodId/close')
  @HttpCode(200)
  @RequireOrg('settlement.close')
  close(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('periodId', new ParseUUIDPipe()) id: string,
  ) {
    return this.finance.close(user, org, id);
  }
}
