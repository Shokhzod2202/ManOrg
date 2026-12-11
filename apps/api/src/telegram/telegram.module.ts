import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogPostsController } from './catalog-posts.controller';
import { CatalogPostsService } from './catalog-posts.service';
import { TelegramAuthService } from './telegram-auth.service';
import { TelegramGroupsController } from './telegram-groups.controller';
import { TelegramGroupsService } from './telegram-groups.service';
import { TelegramAuthController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  imports: [AuthModule],
  controllers: [TelegramController, TelegramAuthController, CatalogPostsController, TelegramGroupsController],
  providers: [TelegramService, TelegramAuthService, TelegramGroupsService, CatalogPostsService],
  exports: [TelegramService, TelegramGroupsService, CatalogPostsService],
})
export class TelegramModule {}
