import { BullModule } from '@nestjs/bullmq';
import { Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool, type PoolConfig } from 'pg';
import { AccountsController } from './admin/accounts.controller.js';
import { AccountsService } from './admin/accounts.service.js';
import { AdminController } from './admin/admin.controller.js';
import { AlertingController, AlertsController } from './admin/alerts.controller.js';
import { AppsController } from './admin/apps.controller.js';
import { AppsService } from './admin/apps.service.js';
import { AuthService } from './admin/auth.service.js';
import { CopyController } from './admin/copy.controller.js';
import { CopyService } from './admin/copy.service.js';
import { FirebaseController } from './admin/firebase.controller.js';
import { HistoryService } from './admin/history.service.js';
import { LogService } from './admin/log.service.js';
import { LoginController } from './admin/login.controller.js';
import { MessagesController } from './admin/messages.controller.js';
import { MessagesService } from './admin/messages.service.js';
import { MicrosoftController } from './admin/microsoft.controller.js';
import { SendingController } from './admin/sending.controller.js';
import { SendingService } from './admin/sending.service.js';
import { SessionGuard } from './admin/session.js';
import { TwoFactorController } from './admin/two-factor.controller.js';
import { TwoFactorService } from './admin/two-factor.service.js';
import { SsoController } from './admin/sso.controller.js';
import { SsoService } from './admin/sso.service.js';
import { StatsService } from './admin/stats.service.js';
import { AlertsService } from './alerts/alerts.service.js';
import { ChannelsService } from './alerts/channels.service.js';
import { AlertDispatcher } from './alerts/dispatcher.service.js';
import { RefusedCalls } from './alerts/refused-calls.interceptor.js';
import { ReportController } from './alerts/report.controller.js';
import { RulesService } from './alerts/rules.service.js';
import { SettingsService } from './alerts/settings.service.js';
import { AlertWatcher } from './alerts/watcher.service.js';
import { WebPushService } from './alerts/web-push.service.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { EmailProcessor } from './email.processor.js';
import { FcmService } from './fcm.service.js';
import { FirebaseSetupService } from './firebase-setup.service.js';
import { HealthController } from './health.controller.js';
import { InboxController } from './inbox.controller.js';
import { InboxProcessor } from './inbox.processor.js';
import { InboxService } from './inbox.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { MetricsService } from './metrics.service.js';
import { MicrosoftService } from './microsoft.service.js';
import { NotifyController } from './notify.controller.js';
import { NotifyService } from './notify.service.js';
import {
  PreferencesController,
  PublicPreferencesController,
} from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';
import { PushProcessor } from './push.processor.js';
import { SendGridWebhookController } from './sendgrid-webhook.controller.js';
import { closeBackup } from './smtp.js';
import { STATS_DB } from './stats-db.js';
import { StyleService } from './style.service.js';
import { TrackingService } from './tracking.service.js';

const defaultJobOptions = {
  // 5 s, 10 s, 20 s... soit environ 40 minutes d'essais si SendGrid ou Firebase tombe
  attempts: 10,
  backoff: { type: 'exponential', delay: 5_000 },
  // Postgres garde l'historique. Un message n'est dans Redis que s'il reste à envoyer.
  removeOnComplete: true,
  removeOnFail: true,
};

function createPool(config?: PoolConfig) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ...config });
  // Sans écouteur, une coupure de Postgres arrêterait le processus.
  pool.on('error', (e) => new Logger('postgres').error(e.message));
  return pool;
}

@Module({
  imports: [
    BullModule.forRoot({ connection: { url: process.env.REDIS_URL } }),
    BullModule.registerQueue(
      { name: 'email', defaultJobOptions },
      { name: 'push', defaultJobOptions },
      { name: 'inbox', defaultJobOptions },
    ),
  ],
  controllers: [
    NotifyController,
    InboxController,
    PreferencesController,
    PublicPreferencesController,
    ReportController,
    LoginController,
    AdminController,
    AccountsController,
    AppsController,
    MessagesController,
    CopyController,
    SendingController,
    FirebaseController,
    MicrosoftController,
    SsoController,
    TwoFactorController,
    AlertsController,
    AlertingController,
    SendGridWebhookController,
    HealthController,
  ],
  providers: [
    { provide: Pool, useFactory: () => createPool() },
    {
      provide: STATS_DB,
      useFactory: () => createPool({ max: 4, statement_timeout: 15_000 }),
    },
    ApiKeyGuard,
    AuthService,
    TwoFactorService,
    SsoService,
    SessionGuard,
    AccountsService,
    HistoryService,
    StatsService,
    LogService,
    TrackingService,
    AppsService,
    MessagesService,
    CopyService,
    StyleService,
    SendingService,
    FcmService,
    FirebaseSetupService,
    MetricsService,
    MicrosoftService,
    NotifyService,
    InboxService,
    PreferencesService,
    MaintenanceService,
    AlertsService,
    AlertDispatcher,
    AlertWatcher,
    RefusedCalls,
    ChannelsService,
    RulesService,
    SettingsService,
    WebPushService,
    EmailProcessor,
    PushProcessor,
    InboxProcessor,
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(
    private readonly db: Pool,
    @Inject(STATS_DB) private readonly statsDb: Pool,
  ) {}

  // Dernière étape de l'arrêt : les jobs en cours sont déjà terminés.
  async onApplicationShutdown() {
    closeBackup();
    await Promise.all([this.db.end(), this.statsDb.end()]);
  }
}
