import { AlertsService } from './alerts.service.js';
import { AlertChanges } from './changes.service.js';
import { ChannelsService } from './channels.service.js';
import { AlertDelivery } from './delivery.service.js';
import { AlertDispatcher } from './dispatcher.service.js';
import { AlertPlanner } from './planner.service.js';
import { AlertReader } from './reader.service.js';
import { RefusedCalls } from './refused-calls.interceptor.js';
import { RulesService } from './rules.service.js';
import { SettingsService } from './settings.service.js';
import { AlertCloser } from './watch/closer.service.js';
import { ExpiryChecks } from './watch/expiry.service.js';
import { FailureChecks } from './watch/failures.service.js';
import { MailChecks } from './watch/mail.service.js';
import { RedisCheck } from './watch/redis.service.js';
import { TrackingChecks } from './watch/tracking.service.js';
import { VolumeChecks } from './watch/volume.service.js';
import { WaitingChecks } from './watch/waiting.service.js';
import { AlertWatcher } from './watcher.service.js';
import { WebPushService } from './web-push.service.js';
import { WebPushKeys } from './web-push/keys.service.js';
import { WebPushSender } from './web-push/sender.service.js';

/** Repérer un problème, et prévenir. */
export const alertProviders = [
  AlertChanges,
  AlertCloser,
  AlertDelivery,
  AlertDispatcher,
  AlertPlanner,
  AlertReader,
  AlertWatcher,
  AlertsService,
  ChannelsService,
  ExpiryChecks,
  FailureChecks,
  MailChecks,
  RedisCheck,
  RefusedCalls,
  RulesService,
  SettingsService,
  TrackingChecks,
  VolumeChecks,
  WaitingChecks,
  WebPushKeys,
  WebPushSender,
  WebPushService,
];
