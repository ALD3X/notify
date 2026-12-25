import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { FirebaseProject, type Platform } from '../firebase-project.js';
import { parseWebPushKey } from '../web-push-key.js';
import { type FirebaseApp, shown } from './firebase-app.js';
import { FirebaseKeys } from './keys.service.js';

/** Enregistre l'app dans Firebase, pour chaque type d'appareil. */
@Injectable()
export class FirebaseRegistration {
  constructor(
    private readonly db: Pool,
    private readonly keys: FirebaseKeys,
  ) {}

  account(appId: string) {
    return this.keys.account(appId).catch(shown);
  }

  /**
   * Enregistre l'app dans Firebase pour chaque type d'appareil voulu, et oublie les
   * autres. Peut être relancé : ce qui existe déjà dans Firebase est repris.
   */
  async register(appId: string, wanted: Partial<Record<Platform, string>>) {
    const account = await this.account(appId);
    const project = new FirebaseProject(account);
    const apps: FirebaseApp[] = [];
    // L'une après l'autre, pour ne pas modifier le projet à plusieurs en même temps.
    for (const [platform, identifier] of Object.entries(wanted) as [Platform, string][]) {
      const config = await project.register(platform, appId, identifier);
      apps.push({ platform, identifier, config });
    }

    await this.db.query(
      `WITH forgotten AS (
         DELETE FROM firebase_apps WHERE app_id = $1 AND platform <> ALL($3)
       )
       INSERT INTO firebase_apps (app_id, project_id, platform, identifier, config)
       SELECT $1, $2, * FROM unnest($3::text[], $4::text[], $5::text[])
       ON CONFLICT (app_id, platform) DO UPDATE SET
         project_id = EXCLUDED.project_id, identifier = EXCLUDED.identifier,
         config = EXCLUDED.config`,
      [
        appId,
        account.projectId,
        apps.map((a) => a.platform),
        apps.map((a) => a.identifier),
        apps.map((a) => a.config),
      ],
    );
  }

  async saveWebPushKey(appId: string, text: string) {
    const key = parseWebPushKey(text);
    const { projectId } = await this.account(appId);
    await this.db.query(
      `INSERT INTO web_push_keys (project_id, public_key) VALUES ($1, $2)
       ON CONFLICT (project_id) DO UPDATE SET public_key = EXCLUDED.public_key`,
      [projectId, key],
    );
  }
}
