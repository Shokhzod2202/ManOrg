import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { JoinLinksController } from './join-links.controller';
import { JoinLinksService } from './join-links.service';
import { OrderDraftsController } from './order-drafts.controller';
import { OrderDraftsService } from './order-drafts.service';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';
import { SalesController } from './sales.controller';
import { StockStatusService } from './stock-status.service';
import { SalesService } from './sales.service';
import { WorkplaceController } from './workplace.controller';
import { WorkplaceService } from './workplace.service';

/** Store platform (docs/store/DESIGN.md): the store and distributor app's API under /market. */
@Module({
  controllers: [
    CatalogController,
    InventoryController,
    WorkplaceController,
    JoinLinksController,
    PartnersController,
    OrderDraftsController,
    SalesController,
  ],
  providers: [
    CatalogService,
    InventoryService,
    WorkplaceService,
    JoinLinksService,
    PartnersService,
    OrderDraftsService,
    SalesService,
    StockStatusService,
  ],
  exports: [InventoryService],
})
export class MarketModule {}
