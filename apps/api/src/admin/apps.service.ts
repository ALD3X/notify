import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { generateKey } from '../api-key.js';
import { timezone } from '../config.js';
import { FcmService } from '../fcm.service.js';
import { FirebaseSetupService } from '../firebase-setup.service.js';
import type { Channel } from '../notify.service.js';
import { formatSender, parseSender } from '../sender.js';
import type { Access } from './access.js';

export type Content = { title: string; body: string };

export interface Message {
  event: string;
  email: Content | null;
  push: Content | null;
}

const notFound = (id: string) =>
  new NotFoundException(`L'app « ${id} » n'existe pas.`);

@Injectable()
export class AppsService {
  constructor(
    private readonly db: Pool,
    private readonly fcm: FcmService,
    private readonly firebase: FirebaseSetupService,
  ) {}

  /** Les apps que la personne peut lire, et ce qu'elle peut y faire. */
  async list(access: Access) {
    const { rows } = await this.db.query<{ id: string; paused: boolean }>(
      `SELECT id, paused_at IS NOT NULL AS paused FROM apps
       WHERE $1::text[] IS NULL OR id = ANY($1) ORDER BY id`,
      [access.apps('read')],
    );
    return rows.map((app) => ({ ...app, rights: access.on(app.id) }));
  }

  /** Crée l'app et sa première clé. La clé n'est lisible qu'ici : seul son hash est gardé. */
  async create(id: string, senderName: string, senderEmail: string) {
    const { key, hint, hash } = generateKey();
    const { rowCount } = await this.db.query(
      `WITH app AS (
         INSERT INTO apps (id, email_from) VALUES ($1, $2)
         ON CONFLICT (id) DO NOTHING RETURNING id
       )
       INSERT INTO api_keys (app_id, name, hint, key_hash)
       SELECT id, 'Première clé', $3, $4 FROM app`,
      [id, formatSender(senderName, senderEmail), hint, hash],
    );
    if (!rowCount) throw new ConflictException(`L'app « ${id} » existe déjà.`);
    return { key };
  }

  async get(id: string, access: Access) {
    const [apps, keys, templates, link, otherProjects] = await Promise.all([
      this.db.query<{
        email_from: string;
        devices: number;
        waiting: number;
        pausedAt: Date | null;
        pausedBy: string | null;
        hourlyLimit: number | null;
      }>(
        `SELECT email_from, paused_at AS "pausedAt", paused_by AS "pausedBy",
           hourly_limit AS "hourlyLimit",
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
      this.db.query<Content & { event: string; channel: Channel }>(
        'SELECT event, channel, title, body FROM templates WHERE app_id = $1 ORDER BY event',
        [id],
      ),
      this.fcm.link(id),
      this.fcm.otherProjects(id, access.apps('write')),
    ]);
    const app = apps.rows[0];
    if (!app) throw notFound(id);

    const messages: Message[] = [];
    for (const { event, channel, title, body } of templates.rows) {
      let message = messages.find((m) => m.event === event);
      if (!message) {
        message = { event, email: null, push: null };
        messages.push(message);
      }
      message[channel] = { title, body };
    }

    const sender = parseSender(app.email_from);
    return {
      id,
      senderName: sender.name ?? '',
      senderEmail: sender.email,
      firebase: link && { ...link, ...(await this.firebase.status(id, link.project)) },
      otherProjects,
      canSaveFirebaseKey: this.fcm.canSave,
      dryRun: process.env.DRY_RUN === 'true',
      devices: app.devices,
      waiting: app.waiting,
      pausedAt: app.pausedAt,
      pausedBy: app.pausedBy,
      hourlyLimit: app.hourlyLimit,
      keys: keys.rows,
      messages,
      timezone: timezone(),
      rights: access.on(id),
    };
  }

  async updateSender(id: string, senderName: string, senderEmail: string) {
    const { rowCount } = await this.db.query(
      'UPDATE apps SET email_from = $2 WHERE id = $1',
      [id, formatSender(senderName, senderEmail)],
    );
    if (!rowCount) throw notFound(id);
  }

  /** Efface aussi ses clés, ses messages, ses appareils et son historique. */
  async remove(id: string) {
    const { rowCount } = await this.db.query('DELETE FROM apps WHERE id = $1', [id]);
    if (!rowCount) throw notFound(id);
  }

  async addKey(id: string, name: string) {
    const { key, hint, hash } = generateKey();
    const { rowCount } = await this.db.query(
      `INSERT INTO api_keys (app_id, name, hint, key_hash)
       SELECT id, $2, $3, $4 FROM apps WHERE id = $1`,
      [id, name.trim(), hint, hash],
    );
    if (!rowCount) throw notFound(id);
    return { key };
  }

  /**
   * L'effet est immédiat : le prochain appel avec cette clé reçoit une erreur 401.
   * Renvoie son nom, si elle existait encore.
   */
  async revokeKey(id: string, keyId: string): Promise<string | undefined> {
    const { rows } = await this.db.query<{ name: string }>(
      'DELETE FROM api_keys WHERE app_id = $1 AND id = $2 RETURNING name',
      [id, keyId],
    );
    return rows[0]?.name;
  }
}
