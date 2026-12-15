import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { type Response } from 'express';
import { z } from 'zod';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { OrderProcessingService } from './order-processing.service';

const handlingSchema = z
  .strictObject({
    version: z.number().int().min(1),
    expectedTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.')
      .nullable()
      .optional(),
    driverId: z.uuid().nullable().optional(),
    loaderId: z.uuid().nullable().optional(),
  })
  .refine(
    (v) => v.expectedTime !== undefined || v.driverId !== undefined || v.loaderId !== undefined,
    'Send expectedTime, driverId or loaderId.',
  );
const langQuery = z.object({ lang: z.enum(['en', 'ko', 'uz', 'ru']).default('en') });

/** Decided 2026-12-10 (owner): a distributor processes each order on its own page. */
@Controller('orders/:id')
export class OrderProcessingController {
  constructor(private readonly processing: OrderProcessingService) {}

  @Post('process')
  @HttpCode(200)
  @RequireOrg('orders.edit')
  process(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.processing.process(user, org, id);
  }

  @Patch('handling')
  @RequireOrg('orders.edit')
  handling(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(handlingSchema) body: z.infer<typeof handlingSchema>,
  ) {
    return this.processing.setHandling(user, org, id, body);
  }

  @Get('pick-list')
  @RequireOrg('orders.edit')
  pickList(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.processing.pickList(user, org, id);
  }

  @Get('invoice.pdf')
  @RequireOrg('orders.edit')
  async invoice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(langQuery) q: z.infer<typeof langQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { fileName, pdf } = await this.processing.invoicePdf(user, org, id, q.lang);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(pdf);
  }
}
