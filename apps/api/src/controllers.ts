import { AccountsController } from './admin/accounts.controller.js';
import { AdminController } from './admin/admin.controller.js';
import { AlertChannelsController } from './admin/alert-channels.controller.js';
import { AlertingController } from './admin/alerting.controller.js';
import { AlertsController } from './admin/alerts.controller.js';
import { AppsController } from './admin/apps.controller.js';
import { CopyController } from './admin/copy.controller.js';
import { FirebaseController } from './admin/firebase.controller.js';
import { KeysController } from './admin/keys.controller.js';
import { LoginController } from './admin/login.controller.js';
import { MessagesController } from './admin/messages.controller.js';
import { MicrosoftController } from './admin/microsoft.controller.js';
import { RolesController } from './admin/roles.controller.js';
import { SendingController } from './admin/sending.controller.js';
import { SsoController } from './admin/sso.controller.js';
import { VersionsController } from './admin/versions.controller.js';
import { ReportController } from './alerts/report.controller.js';
import { HealthController } from './health.controller.js';
import { InboxController } from './inbox.controller.js';
import { NotifyController } from './notify.controller.js';
import { PreferencesController } from './preferences.controller.js';
import { PublicPreferencesController } from './public-preferences.controller.js';
import { SendGridWebhookController } from './sendgrid-webhook.controller.js';

/** Toutes les routes. Leur ordre compte : la première qui convient répond. */
export const controllers = [
  NotifyController,
  InboxController,
  PreferencesController,
  PublicPreferencesController,
  ReportController,
  LoginController,
  AdminController,
  AccountsController,
  RolesController,
  AppsController,
  KeysController,
  MessagesController,
  VersionsController,
  CopyController,
  SendingController,
  FirebaseController,
  MicrosoftController,
  SsoController,
  AlertsController,
  AlertingController,
  AlertChannelsController,
  SendGridWebhookController,
  HealthController,
];
