import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { FirebaseKeys } from './keys.service.js';

/** Ce que le dashboard montre d'une clé. Sa partie secrète ne ressort jamais. */
export interface FirebaseLink {
  project: string;
  keyId: string | null;
  /** null si la clé vient d'un fichier du serveur. */
  addedBy: string | null;
  addedAt: Date | null;
}

@Injectable()
export class FirebaseLinks {
  constructor(
    private readonly db: Pool,
    private readonly keys: FirebaseKeys,
  ) {}

  async link(appId: string): Promise<FirebaseLink | null> {
    const { rows } = await this.db.query<FirebaseLink>(
      `SELECT project_id AS project, key_id AS "keyId",
         added_by AS "addedBy", added_at AS "addedAt"
       FROM firebase_keys WHERE app_id = $1`,
      [appId],
    );
    if (rows[0]) return rows[0];
    const file = await this.keys.fromFile(appId);
    return file && { project: file.projectId, keyId: file.keyId, addedBy: null, addedAt: null };
  }

  /** Le projet Firebase de chaque app, ou null si elle n'a pas de clé. */
  async projects(appIds: string[]): Promise<Map<string, string | null>> {
    const { rows } = await this.db.query<{ id: string; project: string }>(
      'SELECT app_id AS id, project_id AS project FROM firebase_keys',
    );
    const saved = new Map(rows.map(({ id, project }) => [id, project]));
    const projects = appIds.map(async (id): Promise<[string, string | null]> => [
      id,
      saved.get(id) ?? (await this.keys.fromFile(id))?.projectId ?? null,
    ]);
    return new Map(await Promise.all(projects));
  }

  /**
   * Les projets des autres apps, à partager plutôt que d'en créer un de plus.
   * among : celles que la personne peut modifier, ou null pour toutes.
   */
  async otherProjects(appId: string, among: string[] | null) {
    const { rows } = await this.db.query<{ project: string; apps: string[] }>(
      `SELECT project_id AS project, array_agg(app_id ORDER BY app_id) AS apps
       FROM firebase_keys
       WHERE app_id <> $1 AND ($2::text[] IS NULL OR app_id = ANY($2))
       GROUP BY project_id ORDER BY project_id`,
      [appId, among],
    );
    return rows;
  }
}
