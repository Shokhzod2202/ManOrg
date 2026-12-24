import { SupplierChatsController } from './supplier-chats.controller';
import { Module } from '@nestjs/common';
import { CatalogPostsController } from './catalog-posts.controller';
import { CatalogPostsService } from './catalog-posts.service';
import { TelegramGroupsController } from './telegram-groups.controller';
import { TelegramGroupsService } from './telegram-groups.service';
import { TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  controllers: [
    TelegramController,
    CatalogPostsController,
    TelegramGroupsController,
    SupplierChatsController,
  ],
  providers: [TelegramService, TelegramGroupsService, CatalogPostsService],
  exports: [TelegramService, TelegramGroupsService, CatalogPostsService],
})
export class TelegramModule {}
