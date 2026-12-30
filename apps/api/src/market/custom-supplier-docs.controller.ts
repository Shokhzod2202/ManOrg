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
import { ZodBody } from '../common/zod';
import {
  type AddSupplierDocumentInput,
  addSupplierDocumentSchema,
  type SupplierDetailsInput,
  supplierDetailsSchema,
} from './custom-supplier-docs.schemas';
import { CustomSupplierDocsService } from './custom-supplier-docs.service';
import { MAX_DOCUMENT_BYTES } from './partners.service';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-29 (owner, issue 167): the Documents tab of a Manual supplier. */
@Controller('market/custom-suppliers/:id')
export class CustomSupplierDocsController {
  constructor(private readonly docs: CustomSupplierDocsService) {}

  @Get('documents')
  @RequireOrg('market.customSuppliers.manage')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.docs.list(user, org, id);
  }

  @Patch('details')
  @RequireOrg('market.customSuppliers.manage')
  details(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(supplierDetailsSchema) body: SupplierDetailsInput,
  ) {
    return this.docs.setDetails(user, org, id, version, body);
  }

  @Post('documents')
  @RequireOrg('market.customSuppliers.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  add(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(addSupplierDocumentSchema) body: AddSupplierDocumentInput,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.docs.add(user, org, id, body, file);
  }

  @Post('documents/:documentId/remove')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  remove(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('documentId', uuid) documentId: string,
  ) {
    return this.docs.remove(user, org, id, documentId);
  }
}
