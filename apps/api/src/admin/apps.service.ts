import { ConflictException, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { generateKey } from '../api-key.js';
import { formatSender } from '../sender.js';
import type { Access } from './access.js';
import { notFound } from './apps/not-found.js';

@Injectable()
export class AppsService {
  constructor(private readonly db: Pool) {}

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
