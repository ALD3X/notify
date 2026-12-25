import { Injectable, Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { AuthService } from './auth.service.js';
import { SsoClient } from './sso/client.service.js';
import { depart, reason } from './sso/oidc.js';
import { SsoPeople } from './sso/people.service.js';
import { type Flow, SESSION_DAYS } from './sso/sso.js';

/** La connexion avec le compte de l'entreprise (OpenID Connect), réglée dans le dashboard. */
@Injectable()
export class SsoService {
  private readonly log = new Logger('sso');

  constructor(
    private readonly db: Pool,
    private readonly auth: AuthService,
    private readonly alerts: AlertsService,
    private readonly client: SsoClient,
    private readonly people: SsoPeople,
  ) {
    // Surtout OIDC_ONLY : sans ce message, une mise à jour rouvrirait les mots de passe en silence.
    if (process.env.OIDC_ISSUER || process.env.OIDC_ONLY === 'true') {
      this.log.warn(
        "Les variables OIDC_ ne servent plus : réglez la connexion d'entreprise dans le dashboard, « Administration », « Connexion ».",
      );
    }
  }

  /** Ce que propose la page de connexion. sso : le nom du fournisseur. */
  async options(): Promise<{ sso: string | null; passwords: boolean }> {
    const { rows } = await this.db.query<{ name: string; required: boolean }>(
      "SELECT name, required FROM sso WHERE state = 'live'",
    );
    return { sso: rows[0]?.name ?? null, passwords: !rows[0]?.required };
  }

  // --- Connexion ---

  /** L'adresse où envoyer la personne, et ce que son navigateur doit garder d'ici son retour. */
  async start(redirectUri: string): Promise<{ url: string; flow: Flow }> {
    return depart(await this.client.connect(), redirectUri);
  }

  /** callback : l'adresse complète à laquelle le fournisseur l'a renvoyée. */
  async finish(callback: string, flow: Flow) {
    // Un secret peut expirer. Plus personne n'entre alors avec ce compte.
    const claims = await this.client.exchange(await this.client.connect(), callback, flow, (e) =>
      this.client.broken(`Le fournisseur refuse le secret client, expiré ou remplacé : ${reason(e)}`),
    );
    await this.alerts.fixed(null, ['sso'], null);
    return this.auth.openSession(await this.people.identify(claims), SESSION_DAYS);
  }
}
