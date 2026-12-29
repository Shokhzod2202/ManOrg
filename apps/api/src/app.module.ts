import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AgentsModule } from './agents/agents.module';
import { McpModule } from './mcp/mcp.module';
import { ApplicationsController } from './applications/applications.controller';
import { ApplicationsService } from './applications/applications.service';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { env } from './config/env';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import { NotificationsModule } from './notifications/notifications.module';
import { ActionsModule } from './actions/actions.module';
import { TelegramModule } from './telegram/telegram.module';
import { JobsModule } from './jobs/jobs.module';
import { DevicesModule } from './devices/devices.module';
import { FinanceModule } from './finance/finance.module';
import { BotController } from './bot/bot.controller';
import { BotService } from './bot/bot.service';
import { BotTools } from './bot/tools';
import { MoreBotTools } from './bot/tools-more';
import { MailModule } from './mail/mail.module';
import { createLlmProvider } from './bot/llm/factory';
import { LLM_PROVIDER } from './bot/llm/types';
import { DashboardModule } from './dashboard/dashboard.module';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { OrdersModule } from './orders/orders.module';
import { OutputModule } from './output/output.module';
import { TasksModule } from './tasks/tasks.module';
import { ShiftsModule } from './shifts/shifts.module';
import { StorageModule } from './storage/storage.module';
import { RecipesModule } from './recipes/recipes.module';
import { IngredientsController } from './ingredients/ingredients.controller';
import { IngredientsService } from './ingredients/ingredients.service';
import { SourcesController } from './ingredients/sources.controller';
import { SourcesService } from './ingredients/sources.service';
import { MeController } from './me/me.controller';
import { SettingsController } from './organizations/settings.controller';
import { GeocodeService } from './organizations/geocode';
import { SettingsService } from './organizations/settings.service';
import { AccountDeletionService } from './me/account-deletion.service';
import { MeService } from './me/me.service';
import { HabitsController } from './me/habits.controller';
import { HabitsService } from './me/habits.service';
import { MembersController } from './members/members.controller';
import { InvitesService } from './members/invites.service';
import { MembersService } from './members/members.service';
import { OrganizationsController } from './organizations/organizations.controller';
import { OrgLifecycleController } from './organizations/org-lifecycle.controller';
import { OrgLifecycleService } from './organizations/org-lifecycle.service';
import { OrganizationsService } from './organizations/organizations.service';
import { OrgContextGuard } from './permissions/org-context.guard';
import { PlatformAdminModule } from './platform-admin/platform-admin.module';
import { MarketModule } from './market/market.module';
import { CheckoutModule } from './checkout/checkout.module';
import { AnnouncementsModule } from './announcements/announcements.module';

@Module({
  imports: [
    MailModule,
    // Read at app start (not import), so tests can build apps with different limits.
    ThrottlerModule.forRootAsync({
      useFactory: () => [{ ttl: 60_000, limit: env().AUTH_RATE_LIMIT_PER_MINUTE }],
    }),
    DatabaseModule,
    AuditModule,
    AuthModule,
    AgentsModule,
    McpModule,
    StorageModule,
    RecipesModule,
    PlatformAdminModule,
    MarketModule,
    CheckoutModule,
    AnnouncementsModule,
    ShiftsModule,
    OutputModule,
    NotificationsModule,
    ActionsModule,
    TelegramModule,
    JobsModule,
    DevicesModule,
    FinanceModule,
    TasksModule,
    // Before OrdersModule, so GET /orders/due-next is matched before GET /orders/:id.
    DeliveriesModule,
    OrdersModule,
    DashboardModule,
  ],
  controllers: [
    HealthController,
    MeController,
    HabitsController,
    OrganizationsController,
    OrgLifecycleController,
    ApplicationsController,
    MembersController,
    SettingsController,
    IngredientsController,
    SourcesController,
    ProductsController,
    BotController,
  ],
  providers: [
    BotService,
    BotTools,
    MoreBotTools,
    { provide: LLM_PROVIDER, useFactory: () => createLlmProvider(env()) },
    MeService,
    AccountDeletionService,
    HabitsService,
    OrganizationsService,
    OrgLifecycleService,
    ApplicationsService,
    MembersService,
    InvitesService,
    SettingsService,
    GeocodeService,
    IngredientsService,
    SourcesService,
    ProductsService,
    // Order matters: authenticate first, then resolve the organization and check permissions.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: OrgContextGuard },
  ],
})
export class AppModule {}
