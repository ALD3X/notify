import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { SecretBox } from '../secret-box.js';
import type { ServiceAccount } from '../service-account.js';
import { check } from './check.js';
import { FirebaseLinks } from './links.service.js';

@Injectable()
export class FirebaseKeyChanges {
  private readonly box = SecretBox.fromEnv();

  constructor(
    private readonly db: Pool,
    private readonly links: FirebaseLinks,
  ) {}

  /** Vérifie la clé auprès de Google, puis la garde chiffrée. */
  async save(
    appId: string,
    account: ServiceAccount,
    addedBy: string,
    replaceProject: boolean,
  ) {
    if (!this.box) {
      throw new BadRequestException(
        "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.",
      );
    }
    if (!replaceProject) await this.confirmProject(appId, account.projectId);
    const verified = await check(account);

    const { rowCount } = await this.db.query(
      `INSERT INTO firebase_keys
         (app_id, project_id, client_email, key_id, private_key, added_by)
       SELECT id, $2, $3, $4, $5, $6 FROM apps WHERE id = $1
       ON CONFLICT (app_id) DO UPDATE SET
         project_id = EXCLUDED.project_id, client_email = EXCLUDED.client_email,
         key_id = EXCLUDED.key_id, private_key = EXCLUDED.private_key,
         added_by = EXCLUDED.added_by, added_at = now()`,
      [
        appId,
        account.projectId,
        account.clientEmail,
        account.keyId,
        this.box.seal(account.privateKey, appId),
        addedBy,
      ],
    );
    if (!rowCount) throw new NotFoundException(`L'app « ${appId} » n'existe pas.`);
    return { verified };
  }

  /** Renvoie le projet dont la clé vient d'être retirée, s'il y en avait une. */
  async remove(appId: string): Promise<string | undefined> {
    const { rows } = await this.db.query<{ project: string }>(
      'DELETE FROM firebase_keys WHERE app_id = $1 RETURNING project_id AS project',
      [appId],
    );
    return rows[0]?.project;
  }

  /** Un appareil n'est joignable que par le projet Firebase où il s'est inscrit. */
  private async confirmProject(appId: string, project: string) {
    const current = await this.links.link(appId);
    if (!current || current.project === project) return;
    const { rows } = await this.db.query<{ devices: number }>(
      'SELECT count(*)::int AS devices FROM device_tokens WHERE app_id = $1',
      [appId],
    );
    const { devices } = rows[0];
    if (!devices) return;
    throw new ConflictException(
      `Cette clé vient du projet « ${project} », pas de « ${current.project} ». ` +
        (devices === 1
          ? "L'appareil déjà enregistré ne recevra plus de push."
          : `Les ${devices} appareils déjà enregistrés ne recevront plus de push.`),
    );
  }
}
