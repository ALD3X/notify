import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { publicUrl, timezone } from '../../config.js';
import { FirebaseSetupService } from '../../firebase-setup.service.js';
import { FirebaseKeys } from '../../firebase/keys.service.js';
import { FirebaseLinks } from '../../firebase/links.service.js';
import type { Provider } from '../../notify/notification.js';
import { parseSender } from '../../sender.js';
import { StyleService } from '../../style.service.js';
import { Access } from '../access.js';
import { MessageStore } from '../messages/store.service.js';
import { notFound } from './not-found.js';

@Injectable()
export class AppDetails {
  constructor(
    private readonly db: Pool,
    private readonly links: FirebaseLinks,
    private readonly keys: FirebaseKeys,
    private readonly firebase: FirebaseSetupService,
    private readonly store: MessageStore,
    private readonly style: StyleService,
  ) {}

  async get(id: string, access: Access) {
    const [style, apps, keys, messages, link, otherProjects] = await Promise.all([
      this.style.get(id),
      this.db.query<{
        devices: number;
        waiting: number;
        pausedAt: Date | null;
        pausedBy: string | null;
        hourlyLimit: number | null;
        hours: { from: string; to: string } | null;
        provider: Provider;
        senders: string[];
        microsoft: boolean;
      }>(
        `SELECT paused_at AS "pausedAt", paused_by AS "pausedBy",
           email_provider AS provider, senders, EXISTS (SELECT FROM microsoft) AS microsoft,
           hourly_limit AS "hourlyLimit",
           CASE WHEN opens_at IS NOT NULL THEN json_build_object(
             'from', to_char(opens_at, 'HH24:MI'), 'to', to_char(closes_at, 'HH24:MI')
           ) END AS hours,
           (SELECT count(*)::int FROM device_tokens WHERE app_id = $1) AS devices,
           (SELECT count(*)::int FROM notifications
            WHERE app_id = $1 AND status = 'queued') AS waiting
         FROM apps WHERE id = $1`,
        [id],
      ),
      this.db.query(
        `SELECT id, name, hint, created_at AS "createdAt", last_used_at AS "lastUsedAt"
         FROM api_keys WHERE app_id = $1 ORDER BY created_at`,
        [id],
      ),
      this.store.list(id),
      this.links.link(id),
      this.links.otherProjects(id, access.apps('write')),
    ]);
    const app = apps.rows[0];
    if (!app) throw notFound(id);

    const sender = parseSender(style.from);
    return {
      id,
      senderName: sender.name ?? '',
      senderEmail: sender.email,
      provider: app.provider,
      senders: app.senders,
      microsoft: app.microsoft,
      style: {
        color: style.color,
        footer: style.footer,
        siteUrl: style.siteUrl,
        replyTo: style.replyTo,
        logo: style.logo !== null,
      },
      firebase: link && { ...link, ...(await this.firebase.status(id, link.project)) },
      otherProjects,
      canSaveFirebaseKey: this.keys.canSave,
      dryRun: process.env.DRY_RUN === 'true',
      canUnsubscribe: publicUrl() !== null,
      devices: app.devices,
      waiting: app.waiting,
      pausedAt: app.pausedAt,
      pausedBy: app.pausedBy,
      hourlyLimit: app.hourlyLimit,
      hours: app.hours,
      keys: keys.rows,
      messages,
      timezone: timezone(),
      rights: access.on(id),
    };
  }
}
