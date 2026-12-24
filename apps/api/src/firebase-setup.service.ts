import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';
import { Pool } from 'pg';
import { diagnose, explain, type FcmError, orTimeout } from './fcm-errors.js';
import { FcmService } from './fcm.service.js';
import { FirebaseProject, type Platform } from './firebase-project.js';
import { parseWebPushKey } from './web-push-key.js';

export interface FirebaseApp {
  platform: Platform;
  identifier: string;
  /** Le contenu du fichier à mettre dans l'app. */
  config: string;
}

/** Une clé absente ou illisible est une erreur à montrer, pas une panne. */
function shown(e: unknown): never {
  throw e instanceof UnrecoverableError ? new BadRequestException(e.message) : e;
}

/** Prépare Firebase pour une app, étape par étape : c'est l'assistant du dashboard. */
@Injectable()
export class FirebaseSetupService {
  constructor(
    private readonly db: Pool,
    private readonly fcm: FcmService,
  ) {}

  /** Ce qui est déjà prêt dans le projet Firebase de l'app. */
  async status(appId: string, project: string) {
    const [apps, keys] = await Promise.all([
      this.db.query<FirebaseApp>(
        `SELECT platform, identifier, config FROM firebase_apps
         WHERE app_id = $1 AND project_id = $2
         ORDER BY platform = 'web' DESC, platform`,
        [appId, project],
      ),
      this.db.query<{ key: string }>(
        'SELECT public_key AS key FROM web_push_keys WHERE project_id = $1',
        [project],
      ),
    ]);
    return { apps: apps.rows, webPushKey: keys.rows[0]?.key ?? null };
  }

  account(appId: string) {
    return this.fcm.account(appId).catch(shown);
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

  /** Ce qu'un navigateur doit connaître pour s'inscrire aux push. Rien de secret. */
  async webPushConfig(appId: string) {
    const link = await this.fcm.link(appId);
    const status = link && (await this.status(appId, link.project));
    const web = status?.apps.find((a) => a.platform === 'web');
    if (!web || !status?.webPushKey) {
      throw new NotFoundException(
        `Les push dans le navigateur ne sont pas configurés pour « ${appId} ». L'assistant du dashboard s'en charge, dans « Accès et réglages ».`,
      );
    }
    return { firebase: JSON.parse(web.config), vapidKey: status.webPushKey };
  }

  /** Un vrai push, même en simulation : il ne va qu'à la personne qui le demande. */
  async test(appId: string, fid: string) {
    const messaging = await this.fcm.messaging(appId).catch(shown);
    const notification = {
      title: "Push d'essai",
      body: `Les push de ${appId} arrivent bien.`,
    };
    for (let attempt = 1; ; attempt++) {
      try {
        await orTimeout(messaging.send({ fid, notification }));
        return;
      } catch (e) {
        // Un navigateur qui vient de s'inscrire peut mettre un instant à être connu.
        if (attempt === 3 || !diagnose(e as FcmError).gone) throw explain(e, 'ce push');
        await sleep(1_500);
      }
    }
  }
}
