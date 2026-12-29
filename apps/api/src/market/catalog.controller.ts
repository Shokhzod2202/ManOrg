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
import { MAX_PRODUCT_IMAGE_BYTES } from '../products/products.service';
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
  type BarcodeInput,
  barcodeSchema,
  type BulkUpdateProductsInput,
  bulkUpdateProductsSchema,
  type CreateMarketProductInput,
  createMarketProductSchema,
  type CreateTierInput,
  createTierSchema,
  type DirectoryInput,
  directorySchema,
  type RenameInput,
  renameSchema,
  type ListMarketProductsInput,
  listMarketProductsSchema,
  priceSchema,
  type SaleInput,
  saleSchema,
  sellingSchema,
  searchSchema,
  usualOrderQuery,
  setCustomerTierSchema,
  customerTermsSchema,
  type CustomerTermsInput,
  tierPriceSchema,
  type UpdateMarketProductInput,
  updateMarketProductSchema,
  type UpdateProfileInput,
  updateProfileSchema,
  type UpdateTierInput,
  updateTierSchema,
} from './catalog.schemas';
import { CatalogService } from './catalog.service';
import { type ProductTypeInput, productTypeSchema } from '../products/products.schemas';

/** Store platform M1: catalog, barcodes, tiers, customers, profile and suppliers. */
@Controller('market')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('products')
  @RequireOrg('market.products.read')
  listProducts(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listMarketProductsSchema) query: ListMarketProductsInput,
  ) {
    return this.catalog.listProducts(user, org, query);
  }

  /** Decided 2026-12-08 (owner): categories with their product counts, for the filters. */
  @Get('product-categories')
  @RequireOrg('market.products.read')
  listCategories(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.listCategories(user, org);
  }

  /** Decided 2026-12-08 (owner): a new category; the same name again returns the existing one. */
  @Post('product-categories')
  @RequireOrg('market.products.manage')
  createCategory(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(productTypeSchema) body: ProductTypeInput,
  ) {
    return this.catalog.createCategory(user, org, body.name);
  }

  @Patch('product-categories/:id')
  @RequireOrg('market.products.manage')
  renameCategory(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(productTypeSchema) body: ProductTypeInput,
  ) {
    return this.catalog.renameCategory(user, org, id, body.name);
  }

  @Post('products')
  @RequireOrg('market.products.manage')
  createProduct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createMarketProductSchema) body: CreateMarketProductInput,
  ) {
    return this.catalog.createProduct(user, org, body);
  }

  /** Decided 2026-12-16 (owner): select mode on the Products list changes many at once. */
  @Post('products/bulk-update')
  @HttpCode(200)
  @RequireOrg('market.products.manage')
  bulkUpdateProducts(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(bulkUpdateProductsSchema) body: BulkUpdateProductsInput,
  ) {
    return this.catalog.bulkUpdateProducts(user, org, body);
  }

  @Get('products/:id')
  @RequireOrg('market.products.read')
  getProduct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.catalog.getProduct(user, org, id);
  }

  @Patch('products/:id')
  @RequireOrg('market.products.manage')
  updateProduct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateMarketProductSchema) body: UpdateMarketProductInput,
  ) {
    return this.catalog.updateProduct(user, org, id, version, body);
  }

  @Put('products/:id/anchor-price')
  @RequireOrg('market.products.manage')
  setAnchorPrice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(priceSchema) body: { unitPrice: number },
  ) {
    return this.catalog.setAnchorPrice(user, org, id, body.unitPrice);
  }

  /**
   * Decided 2026-12-08 (owner): an optional picture for a store app product. Same rules as the
   * Bakery app's (JPEG, PNG or WebP up to 5 MB); send the returned imageKey with the product.
   */
  @Post('product-images')
  @HttpCode(201)
  @RequireOrg('market.products.manage')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_PRODUCT_IMAGE_BYTES, files: 1 } }),
  )
  uploadImage(
    @CurrentOrg() org: OrgContext,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.catalog.uploadImage(org, file);
  }

  /** Decided 2026-12-08 (owner): put a product on sale, or change the sale. */
  @Put('products/:id/sale')
  @RequireOrg('market.products.manage')
  setSale(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(saleSchema) body: SaleInput,
  ) {
    return this.catalog.setSale(user, org, id, body);
  }

  /** Ends the sale now. Nothing is deleted: the sale keeps its end time. */
  @Post('products/:id/sale/end')
  @HttpCode(200)
  @RequireOrg('market.products.manage')
  endSale(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.catalog.endSale(user, org, id);
  }

  /** Decided 2026-12-29 (owner): a store stops selling a product, or sells it again. */
  @Put('products/:id/selling')
  @RequireOrg('market.products.manage')
  setSelling(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(sellingSchema) body: { selling: boolean },
  ) {
    return this.catalog.setSelling(user, org, id, body.selling);
  }

  @Get('products/:id/tier-prices')
  @RequireOrg('market.tiers.manage')
  getTierPrices(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.catalog.getTierPrices(user, org, id);
  }

  @Put('products/:id/tier-prices/:tierId')
  @RequireOrg('market.tiers.manage')
  setTierPrice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('tierId', new ParseUUIDPipe()) tierId: string,
    @ZodBody(tierPriceSchema) body: { unitPrice: number | null },
  ) {
    return this.catalog.setTierPrice(user, org, id, tierId, body.unitPrice);
  }

  @Post('products/:id/barcodes')
  @RequireOrg('market.products.manage')
  addBarcode(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(barcodeSchema) body: BarcodeInput,
  ) {
    return this.catalog.addBarcode(user, org, id, body);
  }

  @Delete('products/:id/barcodes/:barcodeId')
  @RequireOrg('market.products.manage')
  removeBarcode(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('barcodeId', new ParseUUIDPipe()) barcodeId: string,
  ) {
    return this.catalog.removeBarcode(user, org, id, barcodeId);
  }

  @Get('barcodes/:code')
  @RequireOrg('market.products.read')
  lookupBarcode(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('code') code: string,
  ) {
    return this.catalog.lookupBarcode(user, org, code.slice(0, 64));
  }

  @Get('price-tiers')
  @RequireOrg('market.tiers.manage')
  listTiers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.listTiers(user, org);
  }

  @Post('price-tiers')
  @RequireOrg('market.tiers.manage')
  createTier(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(createTierSchema) body: CreateTierInput,
  ) {
    return this.catalog.createTier(user, org, body);
  }

  @Patch('price-tiers/:id')
  @RequireOrg('market.tiers.manage')
  updateTier(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @IfMatchVersion() version: number,
    @ZodBody(updateTierSchema) body: UpdateTierInput,
  ) {
    return this.catalog.updateTier(user, org, id, version, body);
  }

  @Get('customers')
  @RequireOrg('market.tiers.manage')
  listCustomers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.listCustomers(user, org);
  }

  @Put('customers/:linkId/tier')
  @RequireOrg('market.tiers.manage')
  setCustomerTier(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
    @ZodBody(setCustomerTierSchema) body: { tierId: string | null },
  ) {
    return this.catalog.setCustomerTier(user, org, linkId, body.tierId);
  }

  /** Decided 2026-12-06: tier, delivery days, cut-off and minimum order for one store. */
  @Put('customers/:linkId/terms')
  @RequireOrg('market.tiers.manage')
  setCustomerTerms(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('linkId', new ParseUUIDPipe()) linkId: string,
    @ZodBody(customerTermsSchema) body: CustomerTermsInput,
  ) {
    return this.catalog.setCustomerTerms(user, org, linkId, body);
  }

  @Get('profile')
  @RequireOrg('market.products.read')
  getProfile(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.getProfile(user, org);
  }

  @Patch('profile')
  @RequireOrg('market.profile.manage')
  updateProfile(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @IfMatchVersion() version: number,
    @ZodBody(updateProfileSchema) body: UpdateProfileInput,
  ) {
    return this.catalog.updateProfile(user, org, version, body);
  }

  /** Decided 2026-12-10 (owner, ORG-2): rename the organization; earlier names are kept. */
  @Put('profile/name')
  @RequireOrg('market.profile.manage')
  rename(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @IfMatchVersion() version: number,
    @ZodBody(renameSchema) body: RenameInput,
  ) {
    return this.catalog.rename(user, org, version, body);
  }

  @Get('profile/name-history')
  @RequireOrg('market.profile.manage')
  nameHistory(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.nameHistory(user, org);
  }

  /** Decided 2026-12-10 (owner): the organization's logo, shown round to partners and clients. */
  @Post('profile/logo')
  @HttpCode(200)
  @RequireOrg('market.profile.manage')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_PRODUCT_IMAGE_BYTES, files: 1 } }),
  )
  setLogo(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.catalog.setLogo(user, org, file);
  }

  @Delete('profile/logo')
  @RequireOrg('market.profile.manage')
  removeLogo(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.removeLogo(user, org);
  }

  @Get('directory')
  directory(@CurrentUser() user: AuthUser, @ZodQuery(directorySchema) query: DirectoryInput) {
    return this.catalog.directory(user, query);
  }

  @Get('suppliers')
  @RequireOrg('market.catalog.browse')
  listSuppliers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.catalog.listSuppliers(user, org);
  }

  @Get('suppliers/:id/catalog')
  @RequireOrg('market.catalog.browse')
  supplierCatalog(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(searchSchema) query: { q: string },
  ) {
    return this.catalog.supplierCatalog(user, org, id, query.q);
  }

  /** Decided 2026-12-10 (owner): what this store usually orders from the supplier (a guess). */
  @Get('suppliers/:id/usual')
  @RequireOrg('market.catalog.browse')
  usualOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(usualOrderQuery) query: { date: string },
  ) {
    return this.catalog.usualOrder(user, org, id, query.date);
  }
}
