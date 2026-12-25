import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { generateKey } from '../api-key.js';
import { publicUrl, timezone } from '../config.js';
import { FcmService } from '../fcm.service.js';
import { FirebaseSetupService } from '../firebase-setup.service.js';
import type { Provider } from '../notify.service.js';
import { allows, formatSender, parseSender } from '../sender.js';
import { StyleService } from '../style.service.js';
import type { Access } from './access.js';
import { MessagesService } from './messages.service.js';

const notFound = (id: string) =>
  new NotFoundException(`L'app « ${id} » n'existe pas.`);

@Injectable()
export class AppsService {
  constructor(
    private readonly db: Pool,
    private readonly fcm: FcmService,
    private readonly firebase: FirebaseSetupService,
    private readonly messages: MessagesService,
    private readonly style: StyleService,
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
      this.messages.list(id),
      this.fcm.link(id),
      this.fcm.otherProjects(id, access.apps('write')),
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
      canSaveFirebaseKey: this.fcm.canSave,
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

  /** provider : absent, il ne change pas. */
  async updateSender(id: string, name: string, email: string, provider?: Provider) {
    const { rows } = await this.db.query<{ provider: Provider; senders: string[] }>(
      'SELECT email_provider AS provider, senders FROM apps WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw notFound(id);
    const by = provider ?? rows[0].provider;
    if (by === 'microsoft' && !allows(rows[0].senders, email.toLowerCase())) {
      throw new BadRequestException(
        `Cette app ne peut pas écrire depuis ${email} par Microsoft 365 : un administrateur doit d'abord lui ouvrir cette adresse.`,
      );
    }
    await this.db.query('UPDATE apps SET email_from = $2, email_provider = $3 WHERE id = $1', [
      id,
      formatSender(name, email),
      by,
    ]);
  }

  /**
   * Les adresses depuis lesquelles l'app peut écrire par Microsoft 365. Chaque envoi les relit :
   * une adresse retirée ne sert plus, même pour les emails qui attendent.
   */
  async saveSenders(id: string, input: string[]): Promise<string[]> {
    const senders = [...new Set(input.map((sender) => sender.toLowerCase()))];
    const style = await this.style.get(id);
    const own = parseSender(style.from).email;
    const { rowCount } = await this.db.query(
      `UPDATE apps SET senders = $2
       WHERE id = $1 AND (email_provider <> 'microsoft' OR $3)`,
      [id, senders, allows(senders, own.toLowerCase())],
    );
    if (!rowCount) {
      throw new ConflictException(
        `Cette app envoie ses emails depuis ${own} par Microsoft 365. Changez d'abord son expéditeur.`,
      );
    }
    return senders;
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
