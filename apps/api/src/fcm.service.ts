import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { Pool } from 'pg';
import { diagnose, explain, type FcmError, orTimeout } from './fcm-errors.js';
import { SecretBox } from './secret-box.js';
import { parseServiceAccount, type ServiceAccount } from './service-account.js';

/** Ce que le dashboard montre d'une clé. Sa partie secrète ne ressort jamais. */
export interface FirebaseLink {
  project: string;
  keyId: string | null;
  /** null si la clé vient d'un fichier du serveur. */
  addedBy: string | null;
  addedAt: Date | null;
}

const connect = (account: ServiceAccount): Messaging =>
  getMessaging(initializeApp({ credential: cert(account) }, randomUUID()));

/**
 * Un envoi à blanc : Google contrôle la clé et ses droits, sans rien envoyer.
 * Renvoie false si Google est injoignable.
 */
async function check(account: ServiceAccount): Promise<boolean> {
  const messaging = connect(account);
  try {
    const message = { topic: 'verification', notification: { title: 'Vérification' } };
    await orTimeout(messaging.send(message, true));
    return true;
  } catch (e) {
    if (diagnose(e as FcmError).retry) return false;
    throw explain(e, 'cette clé');
  } finally {
    await deleteApp(messaging.app);
  }
}

/** Une clé Firebase par app : déposée dans le dashboard, sinon <FCM_DIR>/<appId>.json. */
@Injectable()
export class FcmService {
  private readonly box = SecretBox.fromEnv();
  private readonly cache = new Map<string, { key: string; messaging: Messaging }>();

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

  async messaging(appId: string): Promise<Messaging> {
    const account = await this.account(appId);
    // La clé est relue à chaque envoi : une fois remplacée, la nouvelle sert dès
    // le message suivant, sur tous les serveurs et sans redémarrage.
    const cached = this.cache.get(appId);
    if (cached?.key === account.privateKey) return cached.messaging;
    const messaging = connect(account);
    this.cache.set(appId, { key: account.privateKey, messaging });
    return messaging;
  }

  async link(appId: string): Promise<FirebaseLink | null> {
    const { rows } = await this.db.query<FirebaseLink>(
      `SELECT project_id AS project, key_id AS "keyId",
         added_by AS "addedBy", added_at AS "addedAt"
       FROM firebase_keys WHERE app_id = $1`,
      [appId],
    );
    if (rows[0]) return rows[0];
    const file = await this.fromFile(appId);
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
      saved.get(id) ?? (await this.fromFile(id))?.projectId ?? null,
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
    const current = await this.link(appId);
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

  private async fromFile(appId: string): Promise<ServiceAccount | null> {
    if (!/^[\w-]+$/.test(appId)) return null; // jamais hors du dossier des clés
    const file = resolve(process.env.FCM_DIR ?? './secrets', `${appId}.json`);
    try {
      return parseServiceAccount(await readFile(file, 'utf8'));
    } catch {
      return null;
    }
  }
}
