import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type CreateDocumentInput,
  createDocumentSchema,
  type DecideChangeInput,
  decideChangeSchema,
  detailChangeSchema,
  type BusinessDetails,
  messagesQuerySchema,
  type SendMessageInput,
  sendMessageSchema,
  starSchema,
} from './partners.schemas';
import { MAX_CHAT_IMAGE_BYTES, MAX_DOCUMENT_BYTES, PartnersService } from './partners.service';

const uuid = new ParseUUIDPipe();

/**
 * Decided 2026-12-08 (owner): a store's page for each supplier (and a supplier's page for each
 * store): starred products, chat, shared documents and business-detail change requests.
 */
@Controller('market')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Put('suppliers/:id/catalog/:productId/star')
  @RequireOrg('market.catalog.browse')
  star(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('productId', uuid) productId: string,
    @ZodBody(starSchema) body: { starred: boolean },
  ) {
    return this.partners.star(user, org, id, productId, body.starred);
  }

  @Get('chats')
  @RequireOrg('market.chat')
  chats(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.partners.chats(user, org);
  }

  @Post('chat-images')
  @HttpCode(201)
  @RequireOrg('market.chat')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_CHAT_IMAGE_BYTES, files: 1 } }),
  )
  chatImage(@CurrentOrg() org: OrgContext, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.partners.uploadChatImage(org, file);
  }

  @Get('partners/:id/messages')
  @RequireOrg('market.chat')
  messages(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodQuery(messagesQuerySchema) query: { before?: string },
  ) {
    return this.partners.messages(user, org, id, query.before);
  }

  @Post('partners/:id/messages')
  @HttpCode(201)
  @RequireOrg('market.chat')
  send(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(sendMessageSchema) body: SendMessageInput,
  ) {
    return this.partners.send(user, org, id, body);
  }

  @Post('partners/:id/messages/read')
  @HttpCode(200)
  @RequireOrg('market.chat')
  read(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.partners.read(user, org, id);
  }

  @Get('partners/:id/shared')
  @RequireOrg('market.documents.read')
  shared(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.partners.shared(user, org, id);
  }

  @Post('partners/:id/detail-changes')
  @HttpCode(201)
  @RequireOrg('market.profile.manage')
  requestChange(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(detailChangeSchema) body: { details: BusinessDetails },
  ) {
    return this.partners.requestChange(user, org, id, body.details);
  }

  @Post('detail-changes/:id/decide')
  @HttpCode(200)
  @RequireOrg('market.details.decide')
  decide(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(decideChangeSchema) body: DecideChangeInput,
  ) {
    return this.partners.decideChange(user, org, id, body);
  }

  @Get('documents')
  @RequireOrg('market.documents.manage')
  myDocuments(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.partners.myDocuments(user, org);
  }

  @Post('document-files')
  @HttpCode(201)
  @RequireOrg('market.documents.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  documentFile(
    @CurrentOrg() org: OrgContext,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.partners.uploadDocumentFile(org, file);
  }

  @Post('documents')
  @HttpCode(201)
  @RequireOrg('market.documents.manage')
  addDocument(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createDocumentSchema) body: CreateDocumentInput,
  ) {
    return this.partners.addDocument(user, org, body);
  }

  @Post('documents/:id/remove')
  @HttpCode(200)
  @RequireOrg('market.documents.manage')
  removeDocument(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.partners.removeDocument(user, org, id);
  }
}
