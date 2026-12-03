import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TelegramAuthService } from './telegram-auth.service';
import { TelegramGroupsController } from './telegram-groups.controller';
import { TelegramGroupsService } from './telegram-groups.service';
import { TelegramAuthController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  imports: [AuthModule],
  controllers: [TelegramController, TelegramAuthController, TelegramGroupsController],
  providers: [TelegramService, TelegramAuthService, TelegramGroupsService],
  exports: [TelegramService, TelegramGroupsService],
})
export class TelegramModule {}