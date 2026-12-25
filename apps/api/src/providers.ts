import { ApiKeyGuard } from './api-key.guard.js';
import { EmailProcessor } from './email.processor.js';
import { EmailSender } from './email.sender.js';
import { FcmService } from './fcm.service.js';
import { FirebaseSetupService } from './firebase-setup.service.js';
import { FirebaseKeyChanges } from './firebase/key-changes.service.js';
import { FirebaseKeys } from './firebase/keys.service.js';
import { FirebaseLinks } from './firebase/links.service.js';
import { FirebaseRegistration } from './firebase/registration.service.js';
import { InboxProcessor } from './inbox.processor.js';
import { InboxService } from './inbox.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { MetricsService } from './metrics.service.js';
import { MicrosoftService } from './microsoft.service.js';
import { MicrosoftRegistration } from './microsoft/registration.service.js';
import { MailboxTurns } from './microsoft/turns.service.js';
import { NotifyService } from './notify.service.js';
import { DevicesService } from './notify/devices.service.js';
import { EventsService } from './notify/events.service.js';
import { GatherService } from './notify/gather.service.js';
import { LimitService } from './notify/limit.service.js';
import { PendingService } from './notify/pending.service.js';
import { MessagePlans } from './notify/plans.service.js';
import { QueueService } from './notify/queue.service.js';
import { RequeueService } from './notify/requeue.service.js';
import { StatusService } from './notify/status.service.js';
import { MessageWriter } from './notify/writer.service.js';
import { PreferencesService } from './preferences.service.js';
import { PushProcessor } from './push.processor.js';
import { RekeyService } from './rekey.service.js';
import { StyleService } from './style.service.js';
import { TrackingService } from './tracking.service.js';

/** Recevoir les demandes des apps, et envoyer. */
export const sendingProviders = [
  ApiKeyGuard,
  DevicesService,
  EmailProcessor,
  EmailSender,
  EventsService,
  FcmService,
  FirebaseKeyChanges,
  FirebaseKeys,
  FirebaseLinks,
  FirebaseRegistration,
  FirebaseSetupService,
  GatherService,
  InboxProcessor,
  InboxService,
  LimitService,
  MailboxTurns,
  MaintenanceService,
  MessagePlans,
  MessageWriter,
  MetricsService,
  MicrosoftRegistration,
  MicrosoftService,
  NotifyService,
  PendingService,
  PreferencesService,
  PushProcessor,
  QueueService,
  RekeyService,
  RequeueService,
  StatusService,
  StyleService,
  TrackingService,
];
