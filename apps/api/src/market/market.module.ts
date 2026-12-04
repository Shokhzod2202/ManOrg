import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

/** Store platform (docs/STORE-PLATFORM.md): the store and distributor app's API under /market. */
@Module({
  controllers: [CatalogController],
  providers: [CatalogService],
})
export class MarketModule {}
