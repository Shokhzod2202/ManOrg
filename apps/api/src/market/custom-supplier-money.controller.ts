import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
import {
  type LogSupplierPaymentInput,
  logSupplierPaymentSchema,
  type StartMoneyInput,
  startMoneySchema,
  type SupplierMoneyQuery,
  supplierMoneyQuery,
  type UpdateSupplierPaymentInput,
  updateSupplierPaymentSchema,
} from './custom-supplier-money.schemas';
import { CustomSupplierMoneyService, MAX_RECEIPT_BYTES } from './custom-supplier-money.service';

const uuid = new ParseUUIDPipe();
const receipt = () =>
  UseInterceptors(FileInterceptor('proof', { limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }));

/** Decided 2026-12-29 (owner, issue 167): payments to Manual suppliers and what is owed them. */
@Controller('market/custom-suppliers')
export class CustomSupplierMoneyController {
  constructor(private readonly money: CustomSupplierMoneyService) {}

  @Get('balances')
  @RequireOrg('market.customSuppliers.money')
  balances(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.money.balances(user, org);
  }

  @Get(':id/finance')
  @RequireOrg('market.customSuppliers.money')
  finance(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodQuery(supplierMoneyQuery) q: SupplierMoneyQuery,
  ) {
    return this.money.finance(user, org, id, q);
  }

  @Put(':id/finance/start')
  @RequireOrg('market.customSuppliers.money')
  start(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(startMoneySchema) body: StartMoneyInput,
  ) {
    return this.money.start(user, org, id, version, body);
  }

  @Post(':id/payments')
  @RequireOrg('market.customSuppliers.money')
  @receipt()
  log(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @ZodBody(logSupplierPaymentSchema) body: LogSupplierPaymentInput,
    @UploadedFile() proof: Express.Multer.File | undefined,
  ) {
    return this.money.log(user, org, id, body, proof, key);
  }

  @Patch(':id/payments/:paymentId')
  @RequireOrg('market.customSuppliers.money')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('paymentId', uuid) paymentId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateSupplierPaymentSchema) body: UpdateSupplierPaymentInput,
  ) {
    return this.money.update(user, org, id, paymentId, version, body);
  }

  @Post(':id/payments/:paymentId/proof')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.money')
  @receipt()
  setProof(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('paymentId', uuid) paymentId: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
  ) {
    return this.money.setProof(user, org, id, paymentId, proof);
  }

  @Post(':id/payments/:paymentId/remove')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.money')
  remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('paymentId', uuid) paymentId: string,
    @IfMatchVersion() version: number,
  ) {
    return this.money.setRemoved(user, org, id, paymentId, version, true);
  }

  @Post(':id/payments/:paymentId/restore')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.money')
  restore(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('paymentId', uuid) paymentId: string,
    @IfMatchVersion() version: number,
  ) {
    return this.money.setRemoved(user, org, id, paymentId, version, false);
  }
}
