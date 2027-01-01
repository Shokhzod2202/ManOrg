import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PosProductsService } from './pos-products.service';
import { JoinLinksController } from './join-links.controller';
import { JoinLinksService } from './join-links.service';
import { CatalogLinksController } from './catalog-links.controller';
import { CatalogLinksService } from './catalog-links.service';
import {
  CustomSupplierOrderLinkController,
  CustomSupplierOrdersController,
} from './custom-supplier-orders.controller';
import { CustomSupplierOrdersService } from './custom-supplier-orders.service';
import { CustomSupplierMoneyController } from './custom-supplier-money.controller';
import { CustomSupplierMoneyService } from './custom-supplier-money.service';
import { CustomSuppliersController } from './custom-suppliers.controller';
import { CustomSupplierCategoriesService } from './custom-supplier-categories.service';
import { CustomSuppliersService } from './custom-suppliers.service';
import { PublicSuppliersController } from './public-suppliers.controller';
import { PublicSuppliersService } from './public-suppliers.service';
import { SupplierLinksController } from './supplier-links.controller';
import { SupplierLinksService } from './supplier-links.service';
import { CustomSupplierDocsController } from './custom-supplier-docs.controller';
import { CustomSupplierDocsService } from './custom-supplier-docs.service';
import {
  SharedListsController,
  SupplierAccessController,
  SupplierBalanceController,
} from './supplier-access.controller';
import { SupplierBalanceService } from './supplier-balance.service';
import { SupplierAccessService } from './supplier-access.service';
import { SupplierRemindersController } from './supplier-reminders.controller';
import { SupplierRemindersService } from './supplier-reminders.service';
import { TaxInvoicesController } from './tax-invoices.controller';
import { TaxInvoicesService } from './tax-invoices.service';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';
import { OrderDraftsController } from './order-drafts.controller';
import { OrderDraftsService } from './order-drafts.service';
import { OrderSuggestionsService } from './order-suggestions.service';
import { PriceComparisonService } from './price-comparison.service';
import { ProductOffersController } from './product-offers.controller';
import { ProductOffersService } from './product-offers.service';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';
import { ShelvesController } from './shelves.controller';
import { ShelvesService } from './shelves.service';
import { DeliveryTrendsController } from './delivery-trends.controller';
import { DeliveryTrendsService } from './delivery-trends.service';
import { SalesController } from './sales.controller';
import { StockHistoryService } from './stock-history.service';
import { StockStatusService } from './stock-status.service';
import { SalesService } from './sales.service';
import { PosImportService } from './pos-import.service';
import { SlowSellersService } from './slow-sellers.service';
import { WorkplaceController } from './workplace.controller';
import { WorkplaceService } from './workplace.service';

/** Store platform (docs/store/DESIGN.md): the store and distributor app's API under /market. */
import { GeocodeService } from '../organizations/geocode';
@Module({
  imports: [FinanceModule],
  controllers: [
    CatalogController,
    PublicSuppliersController,
    InventoryController,
    WorkplaceController,
    JoinLinksController,
    CatalogLinksController,
    // Before the suppliers' own routes: /balances is not a supplier id.
    CustomSupplierMoneyController,
    CustomSuppliersController,
    TaxInvoicesController,
    SupplierRemindersController,
    SupplierAccessController,
    SupplierBalanceController,
    SharedListsController,
    CustomSupplierDocsController,
    SupplierLinksController,
    CustomSupplierOrdersController,
    CustomSupplierOrderLinkController,
    PromotionsController,
    PartnersController,
    OrderDraftsController,
    ProductOffersController,
    SalesController,
    ShelvesController,
    DeliveryTrendsController,
  ],
  providers: [
    CatalogService,
    GeocodeService,
    InventoryService,
    PosProductsService,
    WorkplaceService,
    JoinLinksService,
    CatalogLinksService,
    CustomSuppliersService,
    CustomSupplierCategoriesService,
    CustomSupplierMoneyService,
    TaxInvoicesService,
    SupplierRemindersService,
    SupplierAccessService,
    SupplierBalanceService,
    CustomSupplierDocsService,
    PublicSuppliersService,
    SupplierLinksService,
    CustomSupplierOrdersService,
    PromotionsService,
    PartnersService,
    OrderDraftsService,
    OrderSuggestionsService,
    PriceComparisonService,
    ProductOffersService,
    SalesService,
    SlowSellersService,
    ShelvesService,
    DeliveryTrendsService,
    PosImportService,
    StockHistoryService,
    StockStatusService,
  ],
  exports: [InventoryService, PromotionsService],
})
export class MarketModule {}
