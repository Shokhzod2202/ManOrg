import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IfMatchVersion } from '../common/if-match';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import { MAX_RECEIPT_BYTES } from './custom-supplier-money.service';
import {
  type AddTaxInvoiceInput,
  addTaxInvoiceSchema,
  type TaxInvoicesQuery,
  taxInvoicesQuery,
  type UpdateTaxInvoiceInput,
  updateTaxInvoiceSchema,
} from './tax-invoices.schemas';
import { TaxInvoicesService } from './tax-invoices.service';

const uuid = new ParseUUIDPipe();
const attached = () =>
  UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }));

/** Decided 2026-12-29 (owner, issue 167): suppliers' tax invoices next to what was paid. */
@Controller('market/tax-invoices')
export class TaxInvoicesController {
  constructor(private readonly invoices: TaxInvoicesService) {}

  @Get()
  @RequireOrg('market.taxInvoices.manage')
  compare(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(taxInvoicesQuery) q: TaxInvoicesQuery,
  ) {
    return this.invoices.compare(user, org, q);
  }

  @Post()
  @RequireOrg('market.taxInvoices.manage')
  @attached()
  add(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(addTaxInvoiceSchema) body: AddTaxInvoiceInput,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.invoices.add(user, org, body, file);
  }

  @Patch(':id')
  @RequireOrg('market.taxInvoices.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateTaxInvoiceSchema) body: UpdateTaxInvoiceInput,
  ) {
    return this.invoices.update(user, org, id, version, body);
  }

  @Post(':id/file')
  @HttpCode(200)
  @RequireOrg('market.taxInvoices.manage')
  @attached()
  setFile(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.invoices.setFile(user, org, id, file);
  }

  @Post(':id/remove')
  @HttpCode(200)
  @RequireOrg('market.taxInvoices.manage')
  remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
  ) {
    return this.invoices.setRemoved(user, org, id, version, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequireOrg('market.taxInvoices.manage')
  restore(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
  ) {
    return this.invoices.setRemoved(user, org, id, version, false);
  }
}
