import {
  Controller,
  Delete,
  Get,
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
import { MAX_PRODUCT_IMAGE_BYTES } from '../products/products.service';
import { CustomSupplierCategoriesService } from './custom-supplier-categories.service';
import {
  type AddCustomItemInput,
  addCustomItemSchema,
  type CreateCustomCategoryInput,
  createCustomCategorySchema,
  type CreateCustomSupplierInput,
  createCustomSupplierSchema,
  type ImportCustomItemsInput,
  importCustomItemsSchema,
  type MergeCustomSupplierInput,
  mergeCustomSupplierSchema,
  type MoveCustomItemsInput,
  moveCustomItemsSchema,
  type UpdateCustomCategoryInput,
  updateCustomCategorySchema,
  type UpdateCustomItemInput,
  updateCustomItemSchema,
  type UpdateCustomSupplierInput,
  updateCustomSupplierSchema,
} from './custom-suppliers.schemas';
import { usualOrderQuery } from './catalog.schemas';
import { starSchema } from './partners.schemas';
import { CustomSuppliersService } from './custom-suppliers.service';

const uuid = new ParseUUIDPipe();

/**
 * Decided 2026-12-13 (owner): a store's own private suppliers (no Haydar account) and the items
 * it buys from each.
 */
@Controller('market/custom-suppliers')
export class CustomSuppliersController {
  constructor(
    private readonly suppliers: CustomSuppliersService,
    private readonly categories: CustomSupplierCategoriesService,
  ) {}

  @Get()
  @RequireOrg('market.customSuppliers.manage')
  list(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.suppliers.list(user, org);
  }

  @Post()
  @RequireOrg('market.customSuppliers.manage')
  create(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createCustomSupplierSchema) body: CreateCustomSupplierInput,
  ) {
    return this.suppliers.create(user, org, body);
  }

  @Get(':id')
  @RequireOrg('market.customSuppliers.manage')
  get(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Param('id', uuid) id: string) {
    return this.suppliers.get(user, org, id);
  }

  @Patch(':id')
  @RequireOrg('market.customSuppliers.manage')
  update(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomSupplierSchema) body: UpdateCustomSupplierInput,
  ) {
    return this.suppliers.update(user, org, id, version, body);
  }

  /** Decided 2026-12-26 (owner): the logo the store gives this supplier. */
  @Post(':id/logo')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_PRODUCT_IMAGE_BYTES, files: 1 } }),
  )
  setLogo(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.suppliers.setLogo(user, org, id, file);
  }

  @Delete(':id/logo')
  @RequireOrg('market.customSuppliers.manage')
  removeLogo(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.suppliers.removeLogo(user, org, id);
  }

  @Post(':id/merge')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  merge(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(mergeCustomSupplierSchema) body: MergeCustomSupplierInput,
  ) {
    return this.suppliers.merge(user, org, id, version, body);
  }

  /** Decided 2026-12-29 (owner, issue 166): the supplier's own categories. */
  @Post(':id/categories')
  @RequireOrg('market.customSuppliers.manage')
  addCategory(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(createCustomCategorySchema) body: CreateCustomCategoryInput,
  ) {
    return this.categories.create(user, org, id, body);
  }

  @Patch(':id/categories/:categoryId')
  @RequireOrg('market.customSuppliers.manage')
  updateCategory(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('categoryId', uuid) categoryId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomCategorySchema) body: UpdateCustomCategoryInput,
  ) {
    return this.categories.update(user, org, id, categoryId, version, body);
  }

  @Put(':id/item-categories')
  @RequireOrg('market.customSuppliers.manage')
  moveItems(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(moveCustomItemsSchema) body: MoveCustomItemsInput,
  ) {
    return this.categories.moveItems(user, org, id, body);
  }

  @Post(':id/items')
  @RequireOrg('market.customSuppliers.manage')
  addItem(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(addCustomItemSchema) body: AddCustomItemInput,
  ) {
    return this.suppliers.addItem(user, org, id, body);
  }

  /** Decided 2026-12-30 (owner, issue 209): a supplier's price list; it never makes a product. */
  @Post(':id/items/import')
  @HttpCode(200)
  @RequireOrg('market.customSuppliers.manage')
  importItems(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(importCustomItemsSchema) body: ImportCustomItemsInput,
  ) {
    return this.suppliers.importItems(user, org, id, body);
  }

  /** Decided 2026-12-29 (owner, issue 167): what the store usually orders here (a guess). */
  @Get(':id/usual')
  @RequireOrg('market.customSuppliers.manage')
  usual(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodQuery(usualOrderQuery) query: { date: string },
  ) {
    return this.suppliers.usual(user, org, id, query.date);
  }

  @Put(':id/items/:itemId/star')
  @RequireOrg('market.customSuppliers.manage')
  star(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
    @ZodBody(starSchema) body: { starred: boolean },
  ) {
    return this.suppliers.star(user, org, id, itemId, body.starred);
  }

  @Patch(':id/items/:itemId')
  @RequireOrg('market.customSuppliers.manage')
  updateItem(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @Param('itemId', uuid) itemId: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateCustomItemSchema) body: UpdateCustomItemInput,
  ) {
    return this.suppliers.updateItem(user, org, id, itemId, version, body);
  }
}
