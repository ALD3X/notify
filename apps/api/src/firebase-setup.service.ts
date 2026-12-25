import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { diagnose, explain, type FcmError, orTimeout } from './fcm-errors.js';
import { FcmService } from './fcm.service.js';
import { type FirebaseApp, shown } from './firebase/firebase-app.js';
import { FirebaseLinks } from './firebase/links.service.js';

/** Prépare Firebase pour une app, étape par étape : c'est l'assistant du dashboard. */
@Injectable()
export class FirebaseSetupService {
  constructor(
    private readonly db: Pool,
    private readonly fcm: FcmService,
    private readonly links: FirebaseLinks,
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

  /** Ce qu'un navigateur doit connaître pour s'inscrire aux push. Rien de secret. */
  async webPushConfig(appId: string) {
    const link = await this.links.link(appId);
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
