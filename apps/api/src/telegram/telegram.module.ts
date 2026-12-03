import { Module } from '@nestjs/common';
import { TelegramGroupsController } from './telegram-groups.controller';
import { TelegramGroupsService } from './telegram-groups.service';
import { TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  controllers: [TelegramController, TelegramGroupsController],
  providers: [TelegramService, TelegramGroupsService],
  exports: [TelegramService, TelegramGroupsService],
})
export class TelegramModule {}
