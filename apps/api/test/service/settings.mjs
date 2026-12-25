import { randomBytes } from 'node:crypto';
import { sendgrid, webhookKeys } from './sendgrid.mjs';
import { secrets } from './state.mjs';

/** Ce que les tests appellent directement : son fichier et sa classe. */
export const SERVICES = {
  maintenance: ['maintenance.service', 'MaintenanceService'],
  rekeying: ['rekey.service', 'RekeyService'],
  queues: ['notify/queue.service', 'QueueService'],
  requeues: ['notify/requeue.service', 'RequeueService'],
  statuses: ['notify/status.service', 'StatusService'],
  turns: ['microsoft/turns.service', 'MailboxTurns'],
  secrets: ['admin/sso/links.service', 'SsoLinks'],
  metrics: ['metrics.service', 'MetricsService'],
  dispatcher: ['alerts/dispatcher.service', 'AlertDispatcher'],
  delivery: ['alerts/delivery.service', 'AlertDelivery'],
  watcher: ['alerts/watcher.service', 'AlertWatcher'],
  mailChecks: ['alerts/watch/mail.service', 'MailChecks'],
  trackingChecks: ['alerts/watch/tracking.service', 'TrackingChecks'],
};

/** Les réglages du service testé, quels que soient ceux du .env. */
export const settings = (database, redis) => ({
  DATABASE_URL: database,
  REDIS_URL: redis,
  FCM_DIR: secrets,
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  DRY_RUN: 'false',
  TIMEZONE: 'Europe/Paris',
  CONTENT_RETENTION_DAYS: '30',
  SENDGRID_API_KEY: 'test',
  PUBLIC_URL: 'https://notif.exemple.fr/',
  SENDGRID_WEBHOOK_KEY: webhookKeys.publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('base64'),
  SENDGRID_API_URL: `http://127.0.0.1:${sendgrid.address().port}`,
});
