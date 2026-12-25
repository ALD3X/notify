import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { Pool } from 'pg';
import { SecretBox } from '../secret-box.js';
import { parseServiceAccount, type ServiceAccount } from '../service-account.js';

/** La clé d'une app : celle du dashboard, sinon celle du fichier. */
@Injectable()
export class FirebaseKeys {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  /** Sans ENCRYPTION_KEY, le dashboard ne peut pas garder de clé. */
  get canSave() {
    return this.box !== null;
  }

  /** La clé déposée dans le dashboard, sinon celle du serveur. */
  async account(appId: string): Promise<ServiceAccount> {
    const account = (await this.saved(appId)) ?? (await this.fromFile(appId));
    if (!account) throw new UnrecoverableError('Aucune clé Firebase valide pour cette app');
    return account;
  }

  private async saved(appId: string): Promise<ServiceAccount | null> {
    const { rows } = await this.db.query<Omit<ServiceAccount, 'privateKey'> & { sealed: Buffer }>(
      `SELECT project_id AS "projectId", client_email AS "clientEmail",
         key_id AS "keyId", private_key AS sealed
       FROM firebase_keys WHERE app_id = $1`,
      [appId],
    );
    if (!rows[0]) return null;
    const { sealed, ...account } = rows[0];
    try {
      return { ...account, privateKey: this.box!.open(sealed, appId) };
    } catch {
      throw new UnrecoverableError(
        'Clé Firebase illisible : ENCRYPTION_KEY manque ou a changé. Déposez la clé de nouveau.',
      );
    }
  }

  async fromFile(appId: string): Promise<ServiceAccount | null> {
    if (!/^[\w-]+$/.test(appId)) return null; // jamais hors du dossier des clés
    const file = resolve(process.env.FCM_DIR ?? './secrets', `${appId}.json`);
    try {
      return parseServiceAccount(await readFile(file, 'utf8'));
    } catch {
      return null;
    }
  }
}
